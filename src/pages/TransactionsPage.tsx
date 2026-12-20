import { useCallback, useEffect, useState } from 'react';
import { Ban, Download, FileText, Printer, Search, Trash2 } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { OrderStatusLabel, PaymentStatusLabel } from '../components/StatusBadge.tsx';
import { apiRequest } from '../lib/api.ts';
import { exportInvoicePdf } from '../lib/export.ts';
import { formatDateTime, formatRupiah } from '../lib/format.ts';
import type { BusinessSettings, Transaction, TransactionDetail } from '../types/index.ts';

interface TransactionsPageProps {
  canDelete: boolean;
  settings: BusinessSettings;
  onViewInvoice: (id: number) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function TransactionsPage({ canDelete, settings, onViewInvoice, onNotify }: TransactionsPageProps) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [paymentFilter, setPaymentFilter] = useState('');
  const [orderFilter, setOrderFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRows, setTotalRows] = useState(0);

  const [cancelTarget, setCancelTarget] = useState<Transaction | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelling, setCancelling] = useState(false);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadTransactions = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) qs.set('search', search.trim());
      if (paymentFilter) qs.set('payment_status', paymentFilter);
      if (orderFilter) qs.set('order_status', orderFilter);
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);

      const res = await apiRequest<{
        transactions: Transaction[];
        pagination: { total: number; total_pages: number };
      }>(`/api/transactions?${qs.toString()}`);

      setTransactions(res.transactions);
      setTotalPages(res.pagination.total_pages);
      setTotalRows(res.pagination.total);
      setSelectedIds([]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat riwayat invoice.');
    } finally {
      setLoading(false);
    }
  }, [page, search, paymentFilter, orderFilter, dateFrom, dateTo, onNotify]);

  useEffect(() => {
    loadTransactions();
  }, [loadTransactions]);

  const allVisibleSelected =
    transactions.length > 0 && transactions.every((tx) => selectedIds.includes(tx.id));

  function toggleSelectAll() {
    if (allVisibleSelected) {
      setSelectedIds([]);
    } else {
      setSelectedIds(transactions.map((tx) => tx.id));
    }
  }

  function toggleSelectOne(id: number) {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]));
  }

  async function handleConfirmBulkDelete() {
    if (selectedIds.length === 0) return;
    setDeleting(true);
    try {
      const res = await apiRequest<{ ok: boolean; deleted_count: number }>('/api/transactions/bulk-delete', {
        method: 'POST',
        body: JSON.stringify({ ids: selectedIds }),
      });
      onNotify('success', `${res.deleted_count} data invoice & transaksi berhasil dihapus.`);
      setConfirmDeleteOpen(false);
      setSelectedIds([]);
      await loadTransactions();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus invoice terpilih.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleDirectPdf(txId: number) {
    try {
      const detail = await apiRequest<TransactionDetail>(`/api/transactions/${txId}`);
      exportInvoicePdf(detail, settings, settings.default_paper_size || '80mm');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengunduh PDF invoice.');
    }
  }

  async function handleConfirmCancel(e: React.FormEvent) {
    e.preventDefault();
    if (!cancelTarget || cancelReason.trim().length < 3) {
      onNotify('error', 'Alasan pembatalan wajib diisi minimal 3 karakter.');
      return;
    }
    setCancelling(true);
    try {
      await apiRequest(`/api/transactions/${cancelTarget.id}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason: cancelReason.trim() }),
      });
      onNotify('success', `Transaksi ${cancelTarget.invoice_code} berhasil dibatalkan.`);
      setCancelTarget(null);
      setCancelReason('');
      await loadTransactions();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membatalkan transaksi.');
    } finally {
      setCancelling(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Filters */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari no. invoice / pelanggan..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
          />
        </div>

        <select
          value={paymentFilter}
          onChange={(e) => {
            setPaymentFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
        >
          <option value="">Semua Status Bayar</option>
          <option value="Lunas">Lunas</option>
          <option value="DP">DP</option>
          <option value="Belum Bayar">Belum Bayar</option>
        </select>

        <select
          value={orderFilter}
          onChange={(e) => {
            setOrderFilter(e.target.value);
            setPage(1);
          }}
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
        >
          <option value="">Semua Status Pengerjaan</option>
          {['Menunggu', 'Diproses', 'Dicuci', 'Dikeringkan', 'Disetrika', 'Siap Diambil', 'Sudah Diambil', 'Dibatalkan'].map(
            (st) => (
              <option key={st} value={st}>
                {st}
              </option>
            )
          )}
        </select>

        <input
          type="date"
          value={dateFrom}
          onChange={(e) => {
            setDateFrom(e.target.value);
            setPage(1);
          }}
          aria-label="Dari tanggal"
          className="rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
        />

        <div className="flex gap-2">
          <input
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
            aria-label="Sampai tanggal"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
          />
          {(search || paymentFilter || orderFilter || dateFrom || dateTo) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setPaymentFilter('');
                setOrderFilter('');
                setDateFrom('');
                setDateTo('');
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50"
            >
              Reset
            </button>
          )}
        </div>
      </div>

      {/* Selection Action Bar */}
      {canDelete && selectedIds.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs sm:text-sm font-semibold text-rose-900 tabular-nums">
            {selectedIds.length} invoice ditandai untuk dihapus
          </p>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedIds([])}
              className="rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Batalkan Pilihan
            </button>
            <button
              type="button"
              onClick={() => setConfirmDeleteOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-700"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Hapus Terpilih ({selectedIds.length})</span>
            </button>
          </div>
        </div>
      )}

      {/* Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                {canDelete && (
                  <th className="w-10 px-4 py-3">
                    <input
                      type="checkbox"
                      checked={allVisibleSelected}
                      onChange={toggleSelectAll}
                      disabled={transactions.length === 0}
                      aria-label="Tandai semua invoice di halaman ini"
                      className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                    />
                  </th>
                )}
                <th className="px-4 py-3">No. Invoice</th>
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Pelanggan</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Dibayar</th>
                <th className="px-4 py-3 text-right">Sisa</th>
                <th className="px-4 py-3">Bayar</th>
                <th className="px-4 py-3">Pengerjaan</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={canDelete ? 10 : 9} className="px-4 py-10 text-center text-slate-500">
                    Memuat daftar invoice...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 10 : 9} className="px-4 py-10 text-center text-slate-500">
                    Belum ada invoice yang sesuai filter.
                  </td>
                </tr>
              ) : (
                transactions.map((tx) => {
                  const checked = canDelete && selectedIds.includes(tx.id);
                  return (
                  <tr key={tx.id} className={checked ? 'bg-sky-50/50' : 'hover:bg-slate-50/70'}>
                    {canDelete && (
                      <td className="w-10 px-4 py-3">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleSelectOne(tx.id)}
                          aria-label={`Tandai invoice ${tx.invoice_code}`}
                          className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {tx.invoice_code}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(tx.entry_date)}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{tx.customer_name_snapshot}</p>
                      <p className="text-xs text-slate-500">{tx.customer_whatsapp_snapshot || '-'}</p>
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatRupiah(tx.total_amount)}
                    </td>
                    <td className="px-4 py-3 text-right text-emerald-700 font-medium tabular-nums whitespace-nowrap">
                      {formatRupiah(tx.paid_amount)}
                    </td>
                    <td className="px-4 py-3 text-right text-rose-600 font-medium tabular-nums whitespace-nowrap">
                      {formatRupiah(tx.remaining_amount)}
                    </td>
                    <td className="px-4 py-3">
                      <PaymentStatusLabel status={tx.payment_status} />
                    </td>
                    <td className="px-4 py-3">
                      <OrderStatusLabel status={tx.order_status} />
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onViewInvoice(tx.id)}
                          title="Preview & Cetak Ulang"
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <Printer className="h-3.5 w-3.5" />
                          <span>Invoice</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDirectPdf(tx.id)}
                          title="Download PDF"
                          className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-100 inline-flex items-center gap-1"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>PDF</span>
                        </button>
                        {tx.order_status !== 'Dibatalkan' && tx.order_status !== 'Sudah Diambil' && (
                          <button
                            type="button"
                            onClick={() => {
                              setCancelTarget(tx);
                              setCancelReason('');
                            }}
                            title="Batalkan Transaksi"
                            className="rounded-lg border border-rose-200 px-2 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50"
                          >
                            <Ban className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-100 px-4 py-3 flex items-center justify-between text-xs text-slate-600">
          <span className="tabular-nums">Total {totalRows} invoice</span>
          <div className="flex items-center gap-2">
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
        </div>
      </div>

      {/* Safe Cancel Modal */}
      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form
            onSubmit={handleConfirmCancel}
            className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4"
          >
            <div className="flex items-center gap-2 text-rose-700">
              <FileText className="h-5 w-5" />
              <h3 className="text-base font-bold">Batalkan Transaksi {cancelTarget.invoice_code}</h3>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">
              Pembatalan akan mencatat alasan pembatalan di riwayat audit dan mengecualikan transaksi ini dari tagihan aktif.
            </p>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Alasan Pembatalan *</label>
              <textarea
                required
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Contoh: Pelanggan salah input layanan atau batal mencuci"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-rose-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setCancelTarget(null)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={cancelling}
                className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white hover:bg-rose-700 disabled:opacity-50"
              >
                {cancelling ? 'Membatalkan...' : 'Konfirmasi Batalkan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {canDelete && (
        <ConfirmModal
          open={confirmDeleteOpen}
          title="Hapus Invoice & Transaksi yang Ditandai?"
          description={`Sebanyak ${selectedIds.length} data invoice beserta detail layanan dan riwayat pembayarannya akan dihapus permanen dari database.`}
          confirmLabel={`Ya, Hapus ${selectedIds.length} Data`}
          danger
          loading={deleting}
          onConfirm={handleConfirmBulkDelete}
          onCancel={() => setConfirmDeleteOpen(false)}
        />
      )}
    </div>
  );
}
