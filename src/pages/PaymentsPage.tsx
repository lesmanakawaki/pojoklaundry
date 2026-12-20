import { useCallback, useEffect, useState } from 'react';
import { CreditCard, Search, Wallet, X } from 'lucide-react';
import { PaymentStatusLabel } from '../components/StatusBadge.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatRupiah } from '../lib/format.ts';
import type { PaymentMethod, PaymentRecord, Transaction } from '../types/index.ts';

interface PaymentsPageProps {
  onViewInvoice: (id: number) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function PaymentsPage({ onViewInvoice, onNotify }: PaymentsPageProps) {
  const [summary, setSummary] = useState({ total_receivables: 0, unpaid_orders_count: 0, total_collected: 0 });
  const [receivables, setReceivables] = useState<Transaction[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  // Payment settlement modal
  const [payTarget, setPayTarget] = useState<Transaction | null>(null);
  const [payAmount, setPayAmount] = useState('');
  const [cashReceived, setCashReceived] = useState('');
  const [payMethod, setPayMethod] = useState<PaymentMethod>('Tunai');
  const [payNotes, setPayNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadPayments = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) qs.set('search', search.trim());
      if (methodFilter) qs.set('method', methodFilter);

      const res = await apiRequest<{
        summary: { total_receivables: number; unpaid_orders_count: number; total_collected: number };
        receivables: Transaction[];
        payments: PaymentRecord[];
        pagination: { total_pages: number };
      }>(`/api/payments?${qs.toString()}`);

      setSummary(res.summary);
      setReceivables(res.receivables);
      setPayments(res.payments);
      setTotalPages(res.pagination.total_pages);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat data pembayaran.');
    } finally {
      setLoading(false);
    }
  }, [page, search, methodFilter, onNotify]);

  useEffect(() => {
    loadPayments();
  }, [loadPayments]);

  function openPayModal(tx: Transaction) {
    setPayTarget(tx);
    setPayAmount(String(tx.remaining_amount));
    setCashReceived(String(tx.remaining_amount));
    setPayMethod('Tunai');
    setPayNotes('');
  }

  async function handleSubmitPayment(e: React.FormEvent) {
    e.preventDefault();
    if (!payTarget) return;
    const amountNum = Math.floor(Number(payAmount) || 0);
    const cashNum = Math.floor(Number(cashReceived) || 0);

    if (amountNum <= 0 || amountNum > payTarget.remaining_amount) {
      onNotify('error', 'Nominal pembayaran harus antara Rp 1 dan sisa tagihan.');
      return;
    }
    if (payMethod === 'Tunai' && cashNum < amountNum) {
      onNotify('error', 'Uang tunai diterima kurang dari nominal pembayaran.');
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{
        new_payment_status: string;
        new_remaining_amount: number;
      }>('/api/payments', {
        method: 'POST',
        body: JSON.stringify({
          transaction_id: payTarget.id,
          amount: amountNum,
          cash_received: payMethod === 'Tunai' ? cashNum : amountNum,
          payment_method: payMethod,
          notes: payNotes.trim(),
        }),
      });
      onNotify(
        'success',
        `Pembayaran tercatat. Status ${payTarget.invoice_code}: ${res.new_payment_status} (Sisa: ${formatRupiah(res.new_remaining_amount)})`
      );
      setPayTarget(null);
      await loadPayments();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mencatat pembayaran.');
    } finally {
      setSubmitting(false);
    }
  }

  const parsedPayAmount = Math.max(0, Math.floor(Number(payAmount) || 0));
  const parsedCash = Math.max(0, Math.floor(Number(cashReceived) || 0));
  const computedChange = payMethod === 'Tunai' ? Math.max(0, parsedCash - parsedPayAmount) : 0;

  return (
    <div className="space-y-6">
      {/* Top KPI Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Piutang Pelanggan</p>
          <p className="mt-1 text-xl font-bold text-rose-600 tabular-nums">
            {formatRupiah(summary.total_receivables)}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Order Belum Lunas</p>
          <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{summary.unpaid_orders_count} transaksi</p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Pembayaran Masuk</p>
          <p className="mt-1 text-xl font-bold text-emerald-700 tabular-nums">
            {formatRupiah(summary.total_collected)}
          </p>
        </div>
      </div>

      {/* Receivables / Pelunasan Section */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-base font-bold text-slate-900">Laporan Piutang &amp; Pelunasan Tagihan</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Catat pembayaran DP, pembayaran sebagian, atau pelunasan tanpa menghapus riwayat pembayaran sebelumnya
            </p>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">No. Invoice</th>
                <th className="px-4 py-3">Pelanggan</th>
                <th className="px-4 py-3">Tgl Masuk</th>
                <th className="px-4 py-3 text-right">Total Tagihan</th>
                <th className="px-4 py-3 text-right">Sudah Dibayar</th>
                <th className="px-4 py-3 text-right">Sisa Tagihan</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {receivables.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-8 text-center text-slate-500">
                    Tidak ada piutang aktif. Semua transaksi sudah lunas.
                  </td>
                </tr>
              ) : (
                receivables.map((tx) => (
                  <tr key={tx.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      <button type="button" onClick={() => onViewInvoice(tx.id)} className="hover:text-sky-700 underline-offset-2 hover:underline">
                        {tx.invoice_code}
                      </button>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{tx.customer_name_snapshot}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums">{formatDateTime(tx.entry_date)}</td>
                    <td className="px-4 py-3 text-right tabular-nums">{formatRupiah(tx.total_amount)}</td>
                    <td className="px-4 py-3 text-right text-emerald-700 tabular-nums">{formatRupiah(tx.paid_amount)}</td>
                    <td className="px-4 py-3 text-right font-bold text-rose-600 tabular-nums">
                      {formatRupiah(tx.remaining_amount)}
                    </td>
                    <td className="px-4 py-3">
                      <PaymentStatusLabel status={tx.payment_status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <button
                        type="button"
                        onClick={() => openPayModal(tx)}
                        className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700"
                      >
                        <Wallet className="h-3.5 w-3.5" />
                        <span>Bayar / Lunasi</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Payment History Section */}
      <section className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <h2 className="text-base font-bold text-slate-900">Riwayat Pembayaran</h2>
          <div className="flex flex-wrap items-center gap-2">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari invoice / pelanggan..."
                className="rounded-lg border border-slate-200 pl-9 pr-3 py-1.5 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>
            <select
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs bg-white focus:border-sky-500 focus:outline-none"
            >
              <option value="">Semua Metode</option>
              <option value="Tunai">Tunai</option>
              <option value="Transfer Bank">Transfer Bank</option>
              <option value="QRIS">QRIS</option>
              <option value="Lainnya">Lainnya</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Waktu Bayar</th>
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Pelanggan</th>
                <th className="px-4 py-3">Jenis</th>
                <th className="px-4 py-3">Metode</th>
                <th className="px-4 py-3 text-right">Nominal</th>
                <th className="px-4 py-3">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Memuat riwayat pembayaran...
                  </td>
                </tr>
              ) : payments.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-8 text-center text-slate-500">
                    Belum ada catatan pembayaran.
                  </td>
                </tr>
              ) : (
                payments.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(p.paid_at)}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 tabular-nums">
                      <button type="button" onClick={() => onViewInvoice(p.transaction_id)} className="hover:text-sky-700 hover:underline">
                        {p.invoice_code}
                      </button>
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{p.customer_name_snapshot}</td>
                    <td className="px-4 py-3 text-xs font-medium text-slate-700">{p.payment_type}</td>
                    <td className="px-4 py-3 text-xs text-slate-700">{p.payment_method}</td>
                    <td className="px-4 py-3 text-right font-bold text-emerald-700 tabular-nums">
                      {formatRupiah(p.amount)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-500">{p.notes || '-'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-100 px-4 py-3 flex items-center justify-end gap-2 text-xs text-slate-600">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="rounded-md border border-slate-200 px-3 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
          >
            Sebelumnya
          </button>
          <span className="tabular-nums">
            Hal {page} / {totalPages}
          </span>
          <button
            type="button"
            disabled={page >= totalPages}
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            className="rounded-md border border-slate-200 px-3 py-1.5 font-medium hover:bg-slate-50 disabled:opacity-40"
          >
            Berikutnya
          </button>
        </div>
      </section>

      {/* Settlement Modal */}
      {payTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSubmitPayment} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <CreditCard className="h-5 w-5 text-sky-600" />
                <h3 className="text-base font-bold text-slate-900">Catat Pembayaran · {payTarget.invoice_code}</h3>
              </div>
              <button type="button" onClick={() => setPayTarget(null)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="rounded-lg bg-slate-50 border border-slate-200 p-3 text-xs space-y-1 tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-500">Pelanggan</span>
                <span className="font-semibold text-slate-900">{payTarget.customer_name_snapshot}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Total Tagihan</span>
                <span>{formatRupiah(payTarget.total_amount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-500">Sudah Dibayar</span>
                <span>{formatRupiah(payTarget.paid_amount)}</span>
              </div>
              <div className="flex justify-between font-bold text-rose-600 pt-1 border-t border-slate-200">
                <span>Sisa Tagihan</span>
                <span>{formatRupiah(payTarget.remaining_amount)}</span>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Metode Pembayaran</label>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                {(['Tunai', 'Transfer Bank', 'QRIS', 'Lainnya'] as PaymentMethod[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setPayMethod(m)}
                    className={`rounded-lg border px-2 py-2 text-xs font-medium ${
                      payMethod === m
                        ? 'border-sky-600 bg-sky-50 text-sky-800 font-semibold'
                        : 'border-slate-200 bg-white text-slate-700'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-semibold text-slate-700">Nominal Pembayaran (Rp) *</label>
                <button
                  type="button"
                  onClick={() => {
                    setPayAmount(String(payTarget.remaining_amount));
                    setCashReceived(String(payTarget.remaining_amount));
                  }}
                  className="text-[11px] font-semibold text-sky-700 hover:text-sky-800"
                >
                  Bayar Penuh
                </button>
              </div>
              <input
                type="number"
                required
                min="1"
                max={payTarget.remaining_amount}
                value={payAmount}
                onChange={(e) => setPayAmount(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
              />
            </div>

            {payMethod === 'Tunai' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Uang Tunai Diterima (Rp)</label>
                <input
                  type="number"
                  required
                  min={parsedPayAmount}
                  value={cashReceived}
                  onChange={(e) => setCashReceived(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
                />
                <p className="text-xs text-slate-600 mt-1 tabular-nums">
                  Kembalian: <strong className="text-slate-900">{formatRupiah(computedChange)}</strong>
                </p>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan (Opsional)</label>
              <input
                type="text"
                value={payNotes}
                onChange={(e) => setPayNotes(e.target.value)}
                placeholder="Misal: Transfer BCA a.n. Budi"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPayTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {submitting ? 'Menyimpan...' : 'Simpan Pembayaran'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
