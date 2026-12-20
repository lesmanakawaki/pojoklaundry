import { useCallback, useEffect, useState } from 'react';
import { Edit3, History, Plus, Search, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { OrderStatusLabel, PaymentStatusLabel } from '../components/StatusBadge.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatDateShort, formatDateTime, formatRupiah } from '../lib/format.ts';
import type { Customer, Transaction } from '../types/index.ts';

interface CustomersPageProps {
  onViewInvoice: (id: number) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function CustomersPage({ onViewInvoice, onNotify }: CustomersPageProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalRows, setTotalRows] = useState(0);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Customer | null>(null);
  const [name, setName] = useState('');
  const [whatsapp, setWhatsapp] = useState('');
  const [address, setAddress] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<Customer | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [historyModal, setHistoryModal] = useState<{ customer: Customer; transactions: Transaction[] } | null>(null);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) qs.set('search', search.trim());

      const res = await apiRequest<{
        customers: Customer[];
        pagination: { total: number; total_pages: number };
      }>(`/api/customers?${qs.toString()}`);

      setCustomers(res.customers);
      setTotalPages(res.pagination.total_pages);
      setTotalRows(res.pagination.total);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat data pelanggan.');
    } finally {
      setLoading(false);
    }
  }, [page, search, onNotify]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers]);

  function openCreate() {
    setEditing(null);
    setName('');
    setWhatsapp('');
    setAddress('');
    setNotes('');
    setFormOpen(true);
  }

  function openEdit(c: Customer) {
    setEditing(c);
    setName(c.name);
    setWhatsapp(c.whatsapp);
    setAddress(c.address);
    setNotes(c.notes || '');
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (name.trim().length < 2) {
      onNotify('error', 'Nama pelanggan minimal 2 karakter.');
      return;
    }
    setSaving(true);
    try {
      const body = JSON.stringify({
        name: name.trim(),
        whatsapp: whatsapp.trim(),
        address: address.trim(),
        notes: notes.trim(),
      });
      if (editing) {
        await apiRequest(`/api/customers/${editing.id}`, { method: 'PUT', body });
        onNotify('success', 'Data pelanggan berhasil diperbarui.');
      } else {
        await apiRequest('/api/customers', { method: 'POST', body });
        onNotify('success', 'Pelanggan baru berhasil ditambahkan.');
      }
      setFormOpen(false);
      await loadCustomers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pelanggan.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/customers/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify('success', 'Pelanggan dihapus. Riwayat transaksi tetap tersimpan aman.');
      setDeleteTarget(null);
      await loadCustomers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus pelanggan.');
    } finally {
      setDeleting(false);
    }
  }

  async function openHistory(customerId: number) {
    try {
      const res = await apiRequest<{ customer: Customer; transactions: Transaction[] }>(
        `/api/customers/${customerId}`
      );
      setHistoryModal(res);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat riwayat pelanggan.');
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            placeholder="Cari nama, nomor WhatsApp, atau alamat..."
            className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
          />
        </div>
        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Pelanggan</span>
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Nama Pelanggan</th>
                <th className="px-4 py-3">WhatsApp</th>
                <th className="px-4 py-3">Alamat</th>
                <th className="px-4 py-3">Tgl Daftar</th>
                <th className="px-4 py-3 text-right">Transaksi</th>
                <th className="px-4 py-3 text-right">Total Pengeluaran</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Memuat data pelanggan...
                  </td>
                </tr>
              ) : customers.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Belum ada data pelanggan.
                  </td>
                </tr>
              ) : (
                customers.map((c) => (
                  <tr key={c.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 font-semibold text-slate-900">{c.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-700 tabular-nums">{c.whatsapp || '-'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-xs truncate">{c.address || '-'}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 tabular-nums whitespace-nowrap">
                      {formatDateShort(c.created_at)}
                    </td>
                    <td className="px-4 py-3 text-right font-medium text-slate-800 tabular-nums">
                      {c.total_transactions ?? 0}x
                    </td>
                    <td className="px-4 py-3 text-right font-semibold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatRupiah(c.total_spent ?? 0)}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openHistory(c.id)}
                          className="rounded-lg border border-slate-200 px-2.5 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 inline-flex items-center gap-1"
                        >
                          <History className="h-3.5 w-3.5" />
                          <span>Riwayat</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(c)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          title="Edit"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(c)}
                          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                          title="Hapus"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        <div className="border-t border-slate-100 px-4 py-3 flex items-center justify-between text-xs text-slate-600">
          <span className="tabular-nums">Total {totalRows} pelanggan</span>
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

      {/* Add/Edit Customer Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit Pelanggan' : 'Tambah Pelanggan Baru'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Lengkap *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor WhatsApp</label>
              <input
                type="text"
                value={whatsapp}
                onChange={(e) => setWhatsapp(e.target.value)}
                placeholder="0812xxxxxxxx"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat</label>
              <textarea
                rows={2}
                value={address}
                onChange={(e) => setAddress(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Preferensi</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Contoh: Suka pewangi lavender"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Customer History Modal */}
      {historyModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <div className="w-full max-w-2xl rounded-xl border border-slate-200 bg-white shadow-xl overflow-hidden max-h-[85vh] flex flex-col">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-slate-900">Riwayat Transaksi · {historyModal.customer.name}</h3>
                <p className="text-xs text-slate-500 mt-0.5 tabular-nums">
                  Total Order: {historyModal.customer.total_transactions ?? 0}x · Total Dibayar:{' '}
                  {formatRupiah(historyModal.customer.total_spent ?? 0)} · Piutang:{' '}
                  {formatRupiah(historyModal.customer.total_receivables ?? 0)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setHistoryModal(null)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto">
              {historyModal.transactions.length === 0 ? (
                <p className="text-sm text-slate-500 text-center py-8">Pelanggan ini belum memiliki transaksi.</p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {historyModal.transactions.map((tx) => (
                    <div
                      key={tx.id}
                      onClick={() => {
                        setHistoryModal(null);
                        onViewInvoice(tx.id);
                      }}
                      className="py-3 flex items-center justify-between gap-3 hover:bg-slate-50 px-2 rounded-lg cursor-pointer"
                    >
                      <div>
                        <p className="font-mono text-xs font-bold text-slate-900 tabular-nums">{tx.invoice_code}</p>
                        <p className="text-xs text-slate-500 tabular-nums">{formatDateTime(tx.entry_date)}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <OrderStatusLabel status={tx.order_status} />
                        <PaymentStatusLabel status={tx.payment_status} />
                        <span className="font-semibold text-sm text-slate-900 tabular-nums ml-2">
                          {formatRupiah(tx.total_amount)}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Data Pelanggan?"
        description={`Pelanggan "${deleteTarget?.name}" akan dihapus dari daftar aktif. Riwayat transaksi sebelumnya tetap aman di database.`}
        confirmLabel="Ya, Hapus"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
