import { useCallback, useEffect, useState } from 'react';
import { Edit3, Image as ImageIcon, Plus, Search, Trash2, Upload, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { apiRequest, authorizedImageObjectUrl } from '../lib/api.ts';
import { formatDateShort, formatRupiah, todayYMD } from '../lib/format.ts';
import type { Expense } from '../types/index.ts';

interface ExpensesPageProps {
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const EXPENSE_CATEGORIES: Array<Expense['category']> = [
  'Deterjen',
  'Pewangi',
  'Plastik laundry',
  'Listrik',
  'Air',
  'Transportasi',
  'Perawatan mesin',
  'Peralatan',
  'Pengeluaran lainnya',
];

export function ExpensesPage({ onNotify }: ExpensesPageProps) {
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [summary, setSummary] = useState({ total_count: 0, total_amount: 0 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Expense | null>(null);
  const [expenseDate, setExpenseDate] = useState(todayYMD());
  const [category, setCategory] = useState<Expense['category']>('Deterjen');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');
  const [receiptBase64, setReceiptBase64] = useState('');
  const [removeReceipt, setRemoveReceipt] = useState(false);
  const [saving, setSaving] = useState(false);

  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [previewDisplayUrl, setPreviewDisplayUrl] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    setPreviewDisplayUrl(null);
    if (previewUrl) {
      authorizedImageObjectUrl(previewUrl)
        .then((url) => {
          objectUrl = url.startsWith('blob:') ? url : null;
          if (active) setPreviewDisplayUrl(url);
          else if (objectUrl) URL.revokeObjectURL(objectUrl);
        })
        .catch((err) => {
          onNotify('error', err instanceof Error ? err.message : 'Gagal memuat bukti pengeluaran.');
          if (active) setPreviewUrl(null);
        });
    }
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [previewUrl, onNotify]);

  const loadExpenses = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ page: String(page), limit: '15' });
      if (search.trim()) qs.set('search', search.trim());
      if (categoryFilter) qs.set('category', categoryFilter);
      if (dateFrom) qs.set('date_from', dateFrom);
      if (dateTo) qs.set('date_to', dateTo);

      const res = await apiRequest<{
        summary: { total_count: number; total_amount: number };
        expenses: Expense[];
        pagination: { total_pages: number };
      }>(`/api/expenses?${qs.toString()}`);

      setSummary(res.summary);
      setExpenses(res.expenses);
      setTotalPages(res.pagination.total_pages);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat pengeluaran.');
    } finally {
      setLoading(false);
    }
  }, [page, search, categoryFilter, dateFrom, dateTo, onNotify]);

  useEffect(() => {
    loadExpenses();
  }, [loadExpenses]);

  function openCreate() {
    setEditing(null);
    setExpenseDate(todayYMD());
    setCategory('Deterjen');
    setAmount('');
    setDescription('');
    setReceiptBase64('');
    setRemoveReceipt(false);
    setFormOpen(true);
  }

  function openEdit(exp: Expense) {
    setEditing(exp);
    setExpenseDate(exp.expense_date);
    setCategory(exp.category);
    setAmount(String(exp.amount));
    setDescription(exp.description);
    setReceiptBase64('');
    setRemoveReceipt(false);
    setFormOpen(true);
  }

  function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onNotify('error', 'Ukuran bukti pembayaran maksimal 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setReceiptBase64(reader.result);
        setRemoveReceipt(false);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const amountInt = Math.floor(Number(amount) || 0);
    if (!expenseDate || amountInt <= 0) {
      onNotify('error', 'Tanggal dan nominal pengeluaran wajib diisi dengan benar.');
      return;
    }
    setSaving(true);
    try {
      const payload = {
        expense_date: expenseDate,
        category,
        amount: amountInt,
        description: description.trim(),
        receipt_image: receiptBase64 || undefined,
        remove_receipt: removeReceipt,
      };
      if (editing) {
        await apiRequest(`/api/expenses/${editing.id}`, {
          method: 'PUT',
          body: JSON.stringify(payload),
        });
        onNotify('success', 'Pengeluaran berhasil diperbarui.');
      } else {
        await apiRequest('/api/expenses', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        onNotify('success', 'Pengeluaran baru berhasil dicatat.');
      }
      setFormOpen(false);
      await loadExpenses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pengeluaran.');
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/expenses/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify('success', 'Data pengeluaran berhasil dihapus.');
      setDeleteTarget(null);
      await loadExpenses();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus pengeluaran.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Top Filter & Summary */}
      <div className="grid grid-cols-1 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs font-medium text-slate-500">Total Pengeluaran (Sesuai Filter)</p>
          <p className="mt-1 text-xl font-bold text-slate-900 tabular-nums">{formatRupiah(summary.total_amount)}</p>
          <p className="text-xs text-slate-500 mt-0.5 tabular-nums">{summary.total_count} catatan</p>
        </div>

        <div className="lg:col-span-3 rounded-xl border border-slate-200 bg-white p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative min-w-[180px] flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Cari deskripsi pengeluaran..."
                className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
            </div>

            <select
              value={categoryFilter}
              onChange={(e) => {
                setCategoryFilter(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white focus:border-sky-500 focus:outline-none"
            >
              <option value="">Semua Kategori</option>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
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
              className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs focus:border-sky-500 focus:outline-none"
            />
            <input
              type="date"
              value={dateTo}
              onChange={(e) => {
                setDateTo(e.target.value);
                setPage(1);
              }}
              className="rounded-lg border border-slate-200 px-2.5 py-2 text-xs focus:border-sky-500 focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={openCreate}
            className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Plus className="h-4 w-4" />
            <span>Catat Pengeluaran</span>
          </button>
        </div>
      </div>

      {/* Expenses Table */}
      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Tanggal</th>
                <th className="px-4 py-3">Kategori</th>
                <th className="px-4 py-3">Deskripsi</th>
                <th className="px-4 py-3 text-right">Nominal</th>
                <th className="px-4 py-3">Bukti</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Memuat data pengeluaran...
                  </td>
                </tr>
              ) : expenses.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                    Belum ada pengeluaran operasional tercatat.
                  </td>
                </tr>
              ) : (
                expenses.map((exp) => (
                  <tr key={exp.id} className="hover:bg-slate-50/70">
                    <td className="px-4 py-3 text-xs text-slate-700 tabular-nums whitespace-nowrap">
                      {formatDateShort(exp.expense_date)}
                    </td>
                    <td className="px-4 py-3 font-medium text-slate-900">{exp.category}</td>
                    <td className="px-4 py-3 text-xs text-slate-600 max-w-sm">{exp.description || '-'}</td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900 tabular-nums whitespace-nowrap">
                      {formatRupiah(exp.amount)}
                    </td>
                    <td className="px-4 py-3">
                      {exp.receipt_path ? (
                        <button
                          type="button"
                          onClick={() => setPreviewUrl(exp.receipt_path)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-sky-700 hover:text-sky-800"
                        >
                          <ImageIcon className="h-3.5 w-3.5" />
                          <span>Lihat</span>
                        </button>
                      ) : (
                        <span className="text-xs text-slate-400">-</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => openEdit(exp)}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          title="Edit"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(exp)}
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
      </div>

      {/* Add/Edit Modal */}
      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit Pengeluaran' : 'Catat Pengeluaran Baru'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Tanggal *</label>
                <input
                  type="date"
                  required
                  value={expenseDate}
                  onChange={(e) => setExpenseDate(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori *</label>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as Expense['category'])}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
                >
                  {EXPENSE_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal (Rp) *</label>
              <input
                type="number"
                required
                min="1"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="Contoh: 85000"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi</label>
              <textarea
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Contoh: Beli deterjen cair 5 liter & pewangi"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Bukti Pembayaran / Nota (Opsional)</label>
              <label className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 px-3 py-3 text-xs text-slate-600 hover:bg-slate-50 cursor-pointer">
                <Upload className="h-4 w-4 text-slate-400" />
                <span>{receiptBase64 ? 'Gambar baru dipilih' : 'Pilih foto struk (PNG/JPG/WEBP, maks 2MB)'}</span>
                <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleFileChange} className="hidden" />
              </label>
              {editing?.receipt_path && !receiptBase64 && !removeReceipt && (
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                  <span>Bukti sebelumnya tersimpan</span>
                  <button
                    type="button"
                    onClick={() => setRemoveReceipt(true)}
                    className="text-rose-600 hover:underline"
                  >
                    Hapus bukti
                  </button>
                </div>
              )}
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
                {saving ? 'Menyimpan...' : 'Simpan Pengeluaran'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Receipt Preview Modal */}
      {previewUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/70 p-4" onClick={() => setPreviewUrl(null)}>
          <div className="max-w-lg w-full rounded-xl bg-white p-4 space-y-3" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-slate-900">Bukti Pengeluaran</h4>
              <button type="button" onClick={() => setPreviewUrl(null)} className="rounded-lg p-1 text-slate-500 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <img src={previewDisplayUrl || undefined} alt="Bukti pembayaran" className="w-full max-h-[70vh] object-contain rounded-lg border border-slate-200" />
          </div>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Catatan Pengeluaran?"
        description={`Pengeluaran "${deleteTarget?.category}" sebesar ${formatRupiah(deleteTarget?.amount)} akan dihapus permanen.`}
        confirmLabel="Ya, Hapus"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
