import { useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Calendar,
  CheckCircle2,
  Clock,
  DollarSign,
  PackageCheck,
  ShoppingBag,
  Users,
  WashingMachine,
} from 'lucide-react';
import { OrderStatusLabel, PaymentStatusLabel } from '../components/StatusBadge.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatDateShort, formatDateTime, formatRupiah } from '../lib/format.ts';
import type { DashboardData, PageKey } from '../types/index.ts';

interface DashboardPageProps {
  onNavigate: (page: PageKey) => void;
  onViewInvoice: (transactionId: number) => void;
}

export function DashboardPage({ onNavigate, onViewInvoice }: DashboardPageProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [chartTab, setChartTab] = useState<'daily' | 'monthly'>('daily');
  const [chartMetric, setChartMetric] = useState<'revenue' | 'orders'>('revenue');

  useEffect(() => {
    let active = true;
    apiRequest<DashboardData>('/api/dashboard')
      .then((res) => {
        if (active) setData(res);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <div key={i} className="h-24 rounded-xl border border-slate-200 bg-white animate-pulse" />
          ))}
        </div>
        <div className="h-72 rounded-xl border border-slate-200 bg-white animate-pulse" />
      </div>
    );
  }

  if (!data) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-8 text-center">
        <p className="text-sm text-slate-600">Gagal memuat data dashboard.</p>
      </div>
    );
  }

  const s = data.summary;
  const kpiCards = [
    { label: 'Transaksi Hari Ini', value: `${s.today_transactions} order`, icon: ShoppingBag, tone: 'text-sky-600 bg-sky-50' },
    { label: 'Pendapatan Hari Ini', value: formatRupiah(s.today_revenue), icon: DollarSign, tone: 'text-emerald-600 bg-emerald-50' },
    { label: 'Cucian Masuk Hari Ini', value: `${s.incoming_laundry} order`, icon: Clock, tone: 'text-blue-600 bg-blue-50' },
    { label: 'Sedang Diproses', value: `${s.in_process_count} order`, icon: WashingMachine, tone: 'text-amber-600 bg-amber-50' },
    { label: 'Siap Diambil', value: `${s.ready_pickup_count} order`, icon: PackageCheck, tone: 'text-teal-600 bg-teal-50' },
    { label: 'Sudah Diambil', value: `${s.picked_up_count} order`, icon: CheckCircle2, tone: 'text-slate-700 bg-slate-100' },
    { label: 'Total Pelanggan', value: `${s.total_customers} orang`, icon: Users, tone: 'text-indigo-600 bg-indigo-50' },
    { label: 'Pendapatan Bulan Ini', value: formatRupiah(s.month_revenue), icon: Calendar, tone: 'text-sky-700 bg-sky-50' },
  ];

  const chartPoints =
    chartTab === 'daily'
      ? data.daily_chart.map((d) => ({
          label: d.date.slice(5),
          value: chartMetric === 'revenue' ? d.revenue : d.order_count,
          revenue: d.revenue,
          orders: d.order_count,
        }))
      : data.monthly_chart.map((m) => ({
          label: m.month,
          value: chartMetric === 'revenue' ? m.revenue : m.order_count,
          revenue: m.revenue,
          orders: m.order_count,
        }));

  const maxChartValue = Math.max(1, ...chartPoints.map((p) => p.value));

  return (
    <div className="space-y-6">
      {/* Overdue Orders Notification Banner */}
      {data.overdue_orders.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertCircle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-rose-900">
                {data.overdue_orders.length} Pesanan Melewati Estimasi Selesai
              </p>
              <p className="text-xs text-rose-700 mt-0.5">
                {data.overdue_orders
                  .slice(0, 3)
                  .map((o) => `${o.invoice_code} (${o.customer_name_snapshot})`)
                  .join(' · ')}
                {data.overdue_orders.length > 3 ? ` · +${data.overdue_orders.length - 3} lainnya` : ''}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('pesanan')}
            className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-rose-700 whitespace-nowrap shrink-0"
          >
            <span>Lihat Pesanan</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      )}

      {/* 8 Summary Metric Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <div key={card.label} className="rounded-xl border border-slate-200 bg-white p-4 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-xs font-medium text-slate-500 truncate">{card.label}</p>
                <p className="mt-1.5 text-lg sm:text-xl font-bold text-slate-900 tabular-nums truncate">
                  {card.value}
                </p>
              </div>
              <div className={`h-10 w-10 shrink-0 rounded-lg flex items-center justify-center ${card.tone}`}>
                <Icon className="h-5 w-5" />
              </div>
            </div>
          );
        })}
      </div>

      {/* Revenue & Transaction Count Chart */}
      <div className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-5">
          <div>
            <h2 className="text-base font-bold text-slate-900">
              Grafik {chartMetric === 'revenue' ? 'Pendapatan Aktual' : 'Jumlah Transaksi'} ({chartTab === 'daily' ? '14 Hari Terakhir' : '6 Bulan Terakhir'})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Berdasarkan pembayaran aktual yang diterima di kasir dan jumlah order masuk
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setChartMetric('revenue')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  chartMetric === 'revenue' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Pendapatan
              </button>
              <button
                type="button"
                onClick={() => setChartMetric('orders')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  chartMetric === 'orders' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Transaksi
              </button>
            </div>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setChartTab('daily')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  chartTab === 'daily' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Harian
              </button>
              <button
                type="button"
                onClick={() => setChartTab('monthly')}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  chartTab === 'monthly' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Bulanan
              </button>
            </div>
          </div>
        </div>

        <div className="h-56 flex items-end gap-2 pt-4 border-t border-slate-100 overflow-x-auto">
          {chartPoints.map((point) => {
            const pct = Math.max(4, Math.round((point.value / maxChartValue) * 100));
            return (
              <div key={point.label} className="flex-1 min-w-[36px] h-full flex flex-col items-center justify-end gap-1.5 group">
                <div className="text-[10px] font-medium text-slate-500 opacity-0 group-hover:opacity-100 transition-opacity tabular-nums whitespace-nowrap">
                  {chartMetric === 'revenue' ? formatRupiah(point.value) : `${point.value} order`}
                </div>
                <div className="w-full flex-1 flex items-end justify-center">
                  <div
                    style={{ height: `${point.value === 0 ? 4 : pct}%` }}
                    title={`${point.label}: ${formatRupiah(point.revenue)} (${point.orders} transaksi)`}
                    className={`w-full max-w-[36px] rounded-t-md transition-colors ${
                      point.value === 0
                        ? 'bg-slate-100'
                        : chartMetric === 'revenue'
                          ? 'bg-sky-500 hover:bg-sky-600'
                          : 'bg-slate-800 hover:bg-slate-900'
                    }`}
                  />
                </div>
                <span className="text-[11px] text-slate-500 tabular-nums whitespace-nowrap">{point.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Bottom 2 Columns: Recent Transactions & Urgent Orders */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Recent Transactions */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">Transaksi Terbaru</h2>
            <button
              type="button"
              onClick={() => onNavigate('transaksi')}
              className="text-xs font-semibold text-sky-700 hover:text-sky-800 whitespace-nowrap"
            >
              Lihat Semua
            </button>
          </div>
          {data.recent_transactions.length === 0 ? (
            <div className="p-8 text-center flex-1 flex flex-col items-center justify-center">
              <p className="text-sm text-slate-500">Belum ada transaksi tercatat.</p>
              <button
                type="button"
                onClick={() => onNavigate('kasir')}
                className="mt-3 rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
              >
                Buat Transaksi Pertama
              </button>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 overflow-x-auto">
              {data.recent_transactions.map((tx) => (
                <div
                  key={tx.id}
                  onClick={() => onViewInvoice(tx.id)}
                  className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                        {tx.invoice_code}
                      </span>
                      <span className="text-xs text-slate-400">·</span>
                      <span className="text-sm font-medium text-slate-800 truncate">
                        {tx.customer_name_snapshot}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                      {formatDateShort(tx.entry_date)} · {tx.order_status}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="text-sm font-bold text-slate-900 tabular-nums">{formatRupiah(tx.total_amount)}</p>
                    <div className="mt-0.5">
                      <PaymentStatusLabel status={tx.payment_status} />
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Urgent Orders */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
          <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
            <h2 className="text-base font-bold text-slate-900">Cucian Harus Segera Diselesaikan</h2>
            <button
              type="button"
              onClick={() => onNavigate('pesanan')}
              className="text-xs font-semibold text-sky-700 hover:text-sky-800 whitespace-nowrap"
            >
              Kelola Pesanan
            </button>
          </div>
          {data.urgent_orders.length === 0 ? (
            <div className="p-8 text-center flex-1 flex items-center justify-center">
              <p className="text-sm text-slate-500">Semua cucian aktif sudah selesai diproses.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.urgent_orders.map((order) => {
                const isOverdue = new Date(order.estimated_completion_date.replace(' ', 'T')) < new Date();
                return (
                  <div
                    key={order.id}
                    onClick={() => onViewInvoice(order.id)}
                    className="px-5 py-3 flex items-center justify-between gap-3 hover:bg-slate-50 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {order.invoice_code}
                        </span>
                        <span className="text-sm font-medium text-slate-800 truncate">
                          {order.customer_name_snapshot}
                        </span>
                      </div>
                      <p className={`text-xs mt-0.5 tabular-nums ${isOverdue ? 'text-rose-600 font-semibold' : 'text-slate-500'}`}>
                        Est. selesai: {formatDateTime(order.estimated_completion_date)}
                        {isOverdue ? ' (Terlambat)' : ''}
                      </p>
                    </div>
                    <OrderStatusLabel status={order.order_status} />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
