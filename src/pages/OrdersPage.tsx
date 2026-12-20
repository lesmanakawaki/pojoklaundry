import { useCallback, useEffect, useState } from 'react';
import { Eye, FileText, Search, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { OrderStatusLabel, PaymentStatusLabel } from '../components/StatusBadge.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatDateTime, formatNumber, formatRupiah } from '../lib/format.ts';
import type { OrderStatus, Transaction, TransactionDetail } from '../types/index.ts';

interface OrdersPageProps {
  canDelete: boolean;
  onViewInvoice: (id: number) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const ORDER_STATUSES: OrderStatus[] = [
  'Menunggu',
  'Diproses',
  'Dicuci',
  'Dikeringkan',
  'Disetrika',
  'Siap Diambil',
  'Sudah Diambil',
  'Dibatalkan',
];

export function OrdersPage({ canDelete, onViewInvoice, onNotify }: OrdersPageProps) {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRows, setTotalRows] = useState(0);

  const [detailModal, setDetailModal] = useState<TransactionDetail | null>(null);
  const [statusNote, setStatusNote] = useState('');
  const [updatingId, setUpdatingId] = useState<number | null>(null);

  const [selectedIds, setSelectedIds] = useState<number[]>([]);
  const [confirmDeleteOpen, setConfirmDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const loadOrders = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({
        page: String(page),
        limit: '15',
      });
      if (search.trim()) qs.set('search', search.trim());
      if (statusFilter) qs.set('order_status', statusFilter);
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);

      const res = await apiRequest<{
        transactions: Transaction[];
        pagination: { page: number; total: number; total_pages: number };
      }>(`/api/transactions?${qs.toString()}`);

      setTransactions(res.transactions);
      setTotalPages(res.pagination.total_pages);
      setTotalRows(res.pagination.total);
      setSelectedIds([]);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat pesanan.');
    } finally {
      setLoading(false);
    }
  }, [page, search, statusFilter, dateFrom, dateTo, onNotify]);

  useEffect(() => {
    loadOrders();
  }, [loadOrders]);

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
      onNotify('success', `${res.deleted_count} data pesanan berhasil dihapus.`);
      setConfirmDeleteOpen(false);
      setSelectedIds([]);
      await loadOrders();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus pesanan terpilih.');
    } finally {
      setDeleting(false);
    }
  }

  async function handleStatusChange(txId: number, newStatus: OrderStatus, note = '') {
    setUpdatingId(txId);
    try {
      const updated = await apiRequest<TransactionDetail>(`/api/transactions/${txId}/status`, {
        method: 'PATCH',
        body: JSON.stringify({ order_status: newStatus, note }),
      });
      onNotify('success', `Status ${updated.transaction.invoice_code} diubah menjadi ${newStatus}.`);
      await loadOrders();
      if (detailModal?.transaction.id === txId) {
        setDetailModal(updated);
        setStatusNote('');
      }
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengubah status pesanan.');
    } finally {
      setUpdatingId(null);
    }
  }

  async function openDetail(txId: number) {
    try {
      const detail = await apiRequest<TransactionDetail>(`/api/transactions/${txId}`);
      setDetailModal(detail);
      setStatusNote('');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuka detail pesanan.');
    }
  }

  return (
    <div className="space-y-5">
      {/* Filter Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Cari no. invoice atau pelanggan..."
              className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
          >
            <option value="">Semua Status Pesanan</option>
            {ORDER_STATUSES.map((st) => (
              <option key={st} value={st}>
                {st}
              </option>
            ))}
          </select>

          <input
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
            aria-label="Dari tanggal"
            className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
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
            {(search || statusFilter || dateFrom || dateTo) && (
              <button
                type="button"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('');
                  setDateFrom('');
                  setDateTo('');
                  setPage(1);
                }}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 whitespace-nowrap"
              >
                Reset
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Selection Action Bar */}
      {canDelete && selectedIds.length > 0 && (
        <div className="rounded-xl border border-rose-200 bg-rose-50/70 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs sm:text-sm font-semibold text-rose-900 tabular-nums">
            {selectedIds.length} pesanan ditandai untuk dihapus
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

      {/* Orders Table */}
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
                      aria-label="Tandai semua pesanan di halaman ini"
                      className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                    />
                  </th>
                )}
                <th className="px-4 py-3">Invoice</th>
                <th className="px-4 py-3">Pelanggan</th>
                <th className="px-4 py-3">Tanggal Masuk</th>
                <th className="px-4 py-3">Est. Selesai</th>
                <th className="px-4 py-3">Status Pesanan</th>
                <th className="px-4 py-3">Pembayaran</th>
                <th className="px-4 py-3 text-right">Total</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={canDelete ? 9 : 8} className="px-4 py-10 text-center text-slate-500">
                    Memuat data pesanan...
                  </td>
                </tr>
              ) : transactions.length === 0 ? (
                <tr>
                  <td colSpan={canDelete ? 9 : 8} className="px-4 py-10 text-center text-slate-500">
                    Tidak ada pesanan yang cocok dengan filter saat ini.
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
                          aria-label={`Tandai pesanan ${tx.invoice_code}`}
                          className="h-4 w-4 rounded border-slate-300 text-sky-600 focus:ring-sky-500 cursor-pointer"
                        />
                      </td>
                    )}
                    <td className="px-4 py-3 font-mono text-xs font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {tx.invoice_code}
                    </td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-slate-900">{tx.customer_name_snapshot}</p>
                      <p className="text-xs text-slate-500 truncate max-w-[200px]">{tx.items_summary}</p>
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateTime(tx.entry_date)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      <div>{formatDateTime(tx.estimated_completion_date)}</div>
                      {tx.completed_date && (
                        <div className="text-[11px] text-emerald-700">Selesai: {formatDateTime(tx.completed_date)}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {tx.order_status === 'Dibatalkan' ? (
                        <OrderStatusLabel status={tx.order_status} />
                      ) : (
                        <select
                          disabled={updatingId === tx.id}
                          value={tx.order_status}
                          onChange={(e) => handleStatusChange(tx.id, e.target.value as OrderStatus)}
                          className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-800 focus:border-sky-500 focus:outline-none"
                        >
                          {ORDER_STATUSES.filter((s) => s !== 'Dibatalkan').map((st) => (
                            <option key={st} value={st}>
                              {st}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <PaymentStatusLabel status={tx.payment_status} />
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatRupiah(tx.total_amount)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openDetail(tx.id)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <Eye className="h-3.5 w-3.5" />
                          <span>Detail</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onViewInvoice(tx.id)}
                          className="rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-100 inline-flex items-center gap-1"
                        >
                          <FileText className="h-3.5 w-3.5" />
                          <span>Nota</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="border-t border-slate-100 px-4 py-3 flex items-center justify-between text-xs text-slate-600">
          <span className="tabular-nums">Total {totalRows} pesanan</span>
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

      {/* Order Detail & Status Timeline Modal */}
      {detailModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4 overflow-y-auto">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Detail Pesanan · {detailModal.transaction.invoice_code}
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Pelanggan: {detailModal.transaction.customer_name_snapshot} ({detailModal.transaction.customer_whatsapp_snapshot || 'Tanpa WA'})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setDetailModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-5">
              {/* Dates & Notes */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg bg-slate-50 border border-slate-200 p-3.5 text-xs">
                <div>
                  <span className="text-slate-500">Tanggal Masuk</span>
                  <p className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {formatDateTime(detailModal.transaction.entry_date)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Estimasi Selesai</span>
                  <p className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {formatDateTime(detailModal.transaction.estimated_completion_date)}
                  </p>
                </div>
                <div>
                  <span className="text-slate-500">Tanggal Selesai</span>
                  <p className="font-semibold text-slate-900 mt-0.5 tabular-nums">
                    {formatDateTime(detailModal.transaction.completed_date)}
                  </p>
                </div>
                {detailModal.transaction.notes && (
                  <div className="sm:col-span-3 pt-2 border-t border-slate-200">
                    <span className="text-slate-500">Catatan Pesanan: </span>
                    <span className="font-medium text-slate-800">{detailModal.transaction.notes}</span>
                  </div>
                )}
              </div>

              {/* Items */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">Layanan</h4>
                <div className="rounded-lg border border-slate-200 divide-y divide-slate-100 text-sm">
                  {detailModal.items.map((item) => (
                    <div key={item.id} className="px-3.5 py-2.5 flex items-center justify-between">
                      <div>
                        <p className="font-semibold text-slate-900">{item.service_name_snapshot}</p>
                        <p className="text-xs text-slate-500 tabular-nums">
                          {formatNumber(item.quantity)} {item.unit_snapshot} x {formatRupiah(item.unit_price)}
                        </p>
                      </div>
                      <p className="font-bold text-slate-900 tabular-nums">{formatRupiah(item.line_total)}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Quick Status Update */}
              {detailModal.transaction.order_status !== 'Dibatalkan' && (
                <div className="rounded-lg border border-slate-200 p-4 space-y-3">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500">Perbarui Status Pesanan</h4>
                  <input
                    type="text"
                    value={statusNote}
                    onChange={(e) => setStatusNote(e.target.value)}
                    placeholder="Catatan progres (opsional, misal: sudah masuk mesin pengering)"
                    className="w-full rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
                  />
                  <div className="flex flex-wrap gap-1.5">
                    {ORDER_STATUSES.filter((s) => s !== 'Dibatalkan').map((st) => {
                      const active = detailModal.transaction.order_status === st;
                      return (
                        <button
                          key={st}
                          type="button"
                          disabled={updatingId === detailModal.transaction.id}
                          onClick={() => handleStatusChange(detailModal.transaction.id, st, statusNote)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                            active
                              ? 'bg-slate-900 text-white'
                              : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                          }`}
                        >
                          {st}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Status History Log */}
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-2">
                  Riwayat Perubahan Status
                </h4>
                <div className="space-y-2">
                  {detailModal.status_history.map((h) => (
                    <div key={h.id} className="flex items-start justify-between gap-3 text-xs border-b border-slate-100 pb-2">
                      <div>
                        <p className="font-semibold text-slate-900">
                          {h.previous_status ? `${h.previous_status} → ${h.new_status}` : h.new_status}
                        </p>
                        <p className="text-slate-500">
                          {h.note} {h.changed_by_name ? `· oleh ${h.changed_by_name}` : ''}
                        </p>
                      </div>
                      <span className="text-slate-400 tabular-nums whitespace-nowrap">{formatDateTime(h.created_at)}</span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {canDelete && (
        <ConfirmModal
          open={confirmDeleteOpen}
          title="Hapus Pesanan yang Ditandai?"
          description={`Sebanyak ${selectedIds.length} data pesanan beserta item layanan, riwayat status, dan catatan pembayarannya akan dihapus permanen dari database.`}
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
