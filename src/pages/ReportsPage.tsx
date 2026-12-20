import { useCallback, useEffect, useState } from 'react';
import { Download, FileSpreadsheet, Printer } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { exportReportCsv, exportReportPdf, exportReportXlsx } from '../lib/export.ts';
import { formatDateShort, formatNumber, formatRupiah, todayYMD } from '../lib/format.ts';
import { triggerPrintWithBodyClass } from '../lib/print.ts';
import type { BusinessSettings, ReportData } from '../types/index.ts';

interface ReportsPageProps {
  settings: BusinessSettings;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const PRESETS = [
  { key: 'today', label: 'Hari Ini' },
  { key: 'yesterday', label: 'Kemarin' },
  { key: 'week', label: 'Minggu Ini' },
  { key: 'month', label: 'Bulan Ini' },
  { key: 'year', label: 'Tahun Ini' },
  { key: 'custom', label: 'Rentang Khusus' },
];

export function ReportsPage({ settings, onNotify }: ReportsPageProps) {
  const [preset, setPreset] = useState('month');
  const [dateFrom, setDateFrom] = useState(todayYMD());
  const [dateTo, setDateTo] = useState(todayYMD());
  const [report, setReport] = useState<ReportData | null>(null);
  const [loading, setLoading] = useState(true);

  const loadReport = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ preset });
      if (preset === 'custom') {
        qs.set('date_from', dateFrom);
        qs.set('date_to', dateTo);
      }
      const res = await apiRequest<ReportData>(`/api/reports?${qs.toString()}`);
      setReport(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat laporan keuangan.');
    } finally {
      setLoading(false);
    }
  }, [preset, dateFrom, dateTo, onNotify]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  function handlePrintReport() {
    triggerPrintWithBodyClass('printing-report', () => {
      if (report) {
        exportReportPdf(report, settings);
      }
      onNotify(
        'info',
        'Dialog cetak diblokir oleh frame pratinjau. Laporan PDF otomatis diunduh untuk dicetak, atau buka web di tab browser baru.'
      );
    });
  }

  const maxChartVal = report
    ? Math.max(1, ...report.chart_series.flatMap((c) => [c.revenue, c.expense, Math.abs(c.net_profit)]))
    : 1;

  return (
    <div className="print-report-area space-y-6">
      {/* Filter & Export Controls */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4 no-print">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {PRESETS.map((p) => (
              <button
                key={p.key}
                type="button"
                onClick={() => setPreset(p.key)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  preset === p.key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {p.label}
              </button>
            ))}
          </div>

          {preset === 'custom' && (
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
              <span className="text-xs text-slate-400">s/d</span>
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs"
              />
            </div>
          )}
        </div>

        {report && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => exportReportXlsx(report, settings)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 whitespace-nowrap"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              <span>Excel (XLSX)</span>
            </button>
            <button
              type="button"
              onClick={() => exportReportCsv(report)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>CSV</span>
            </button>
            <button
              type="button"
              onClick={() => exportReportPdf(report, settings)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-xs font-semibold text-sky-700 hover:bg-sky-100 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>PDF</span>
            </button>
            <button
              type="button"
              onClick={handlePrintReport}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Print Laporan</span>
            </button>
          </div>
        )}
      </div>

      {loading || !report ? (
        <div className="h-80 rounded-xl border border-slate-200 bg-white animate-pulse" />
      ) : (
        <>
          {/* Print Header */}
          <div className="hidden print:block border-b border-slate-300 pb-3 mb-4">
            <h2 className="text-lg font-bold">{settings.business_name} — Laporan Keuangan</h2>
            <p className="text-xs text-slate-600">
              Periode: {formatDateShort(report.range.from)} s/d {formatDateShort(report.range.to)}
            </p>
          </div>

          {/* Financial Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Pendapatan Kotor (Nilai Order)</p>
              <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">
                {formatRupiah(report.summary.gross_order_value)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                Dari {report.summary.total_transactions} transaksi masuk
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Pembayaran Aktual Diterima</p>
              <p className="mt-1 text-xl font-bold text-sky-700 tabular-nums">
                {formatRupiah(report.summary.actual_revenue)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                Lunas: {formatRupiah(report.summary.total_lunas_payments)} · DP: {formatRupiah(report.summary.total_dp_payments)}
              </p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Total Pengeluaran</p>
              <p className="mt-1 text-xl font-bold text-rose-600 tabular-nums">
                {formatRupiah(report.summary.total_expenses)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5">Biaya operasional periode ini</p>
            </div>

            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Pendapatan Bersih (Laba Kas)</p>
              <p
                className={`mt-1 text-xl font-bold tabular-nums ${
                  report.summary.net_income >= 0 ? 'text-emerald-700' : 'text-rose-600'
                }`}
              >
                {formatRupiah(report.summary.net_income)}
              </p>
              <p className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                Total Piutang Aktif: {formatRupiah(report.summary.total_receivables)}
              </p>
            </div>
          </div>

          {/* Chart: Revenue vs Expense vs Net Profit */}
          <div className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Grafik Pendapatan, Pengeluaran &amp; Laba Bersih
                </h2>
                <p className="text-xs text-slate-500">
                  Periode {formatDateShort(report.range.from)} — {formatDateShort(report.range.to)}
                </p>
              </div>
              <div className="flex items-center gap-4 text-xs text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-sky-500" /> Pendapatan Aktual
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-rose-500" /> Pengeluaran
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm bg-slate-900" /> Laba Bersih
                </span>
              </div>
            </div>

            <div className="h-56 flex items-end gap-2 pt-4 border-t border-slate-100 overflow-x-auto">
              {report.chart_series.slice(-31).map((item) => {
                const revH = Math.max(3, Math.round((item.revenue / maxChartVal) * 100));
                const expH = Math.max(3, Math.round((item.expense / maxChartVal) * 100));
                const netH = Math.max(3, Math.round((Math.max(0, item.net_profit) / maxChartVal) * 100));
                return (
                  <div
                    key={item.date}
                    title={`${item.date}\nPendapatan: ${formatRupiah(item.revenue)}\nPengeluaran: ${formatRupiah(item.expense)}\nLaba Bersih: ${formatRupiah(item.net_profit)}`}
                    className="flex-1 min-w-[26px] h-full flex flex-col items-center justify-end gap-1.5"
                  >
                    <div className="w-full flex-1 flex items-end justify-center gap-0.5">
                      <div style={{ height: `${item.revenue === 0 ? 3 : revH}%` }} className="w-2 rounded-t bg-sky-500" />
                      <div style={{ height: `${item.expense === 0 ? 3 : expH}%` }} className="w-2 rounded-t bg-rose-400" />
                      <div style={{ height: `${item.net_profit <= 0 ? 3 : netH}%` }} className="w-2 rounded-t bg-slate-900" />
                    </div>
                    <span className="text-[10px] text-slate-500 tabular-nums">{item.date.slice(5)}</span>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Top Services & Top Customers */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">Layanan Terlaris</h3>
              </div>
              {report.top_services.length === 0 ? (
                <p className="p-6 text-sm text-slate-500 text-center">Belum ada transaksi layanan pada periode ini.</p>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-2.5">Layanan</th>
                      <th className="px-4 py-2.5 text-right">Order</th>
                      <th className="px-4 py-2.5 text-right">Qty</th>
                      <th className="px-4 py-2.5 text-right">Nilai</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.top_services.map((s) => (
                      <tr key={`${s.service_name}-${s.unit}`}>
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-slate-900">{s.service_name}</p>
                          <p className="text-xs text-slate-500">{s.category}</p>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{s.order_count}x</td>
                        <td className="px-4 py-2.5 text-right tabular-nums">
                          {formatNumber(s.total_quantity)} {s.unit}
                        </td>
                        <td className="px-4 py-2.5 text-right font-semibold tabular-nums">
                          {formatRupiah(s.total_value)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-100">
                <h3 className="text-base font-bold text-slate-900">Pelanggan Paling Aktif</h3>
              </div>
              {report.top_customers.length === 0 ? (
                <p className="p-6 text-sm text-slate-500 text-center">Belum ada pelanggan pada periode ini.</p>
              ) : (
                <table className="w-full text-left border-collapse text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                      <th className="px-4 py-2.5">Pelanggan</th>
                      <th className="px-4 py-2.5 text-right">Transaksi</th>
                      <th className="px-4 py-2.5 text-right">Dibayar</th>
                      <th className="px-4 py-2.5 text-right">Piutang</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {report.top_customers.map((c) => (
                      <tr key={c.customer_id}>
                        <td className="px-4 py-2.5">
                          <p className="font-semibold text-slate-900">{c.customer_name}</p>
                          <p className="text-xs text-slate-500">{c.whatsapp || '-'}</p>
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums">{c.transaction_count}x</td>
                        <td className="px-4 py-2.5 text-right font-semibold text-emerald-700 tabular-nums">
                          {formatRupiah(c.total_paid)}
                        </td>
                        <td className="px-4 py-2.5 text-right text-rose-600 tabular-nums">
                          {formatRupiah(c.total_unpaid)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
