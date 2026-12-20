import { useCallback, useEffect, useState } from 'react';
import { Edit3, Plus, Power, Search, Trash2, X } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { apiRequest } from '../lib/api.ts';
import { formatRupiah } from '../lib/format.ts';
import type { LaundryService } from '../types/index.ts';

interface ServicesPageProps {
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const CATEGORIES: Array<LaundryService['category']> = [
  'Laundry Kiloan',
  'Laundry Satuan',
  'Layanan Tambahan',
];

const UNITS = ['kg', 'pcs', 'pasang', 'paket', 'meter'];

export function ServicesPage({ onNotify }: ServicesPageProps) {
  const [services, setServices] = useState<LaundryService[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');

  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<LaundryService | null>(null);
  const [name, setName] = useState('');
  const [category, setCategory] = useState<LaundryService['category']>('Laundry Kiloan');
  const [price, setPrice] = useState('6000');
  const [unit, setUnit] = useState('kg');
  const [estimatedHours, setEstimatedHours] = useState('48');
  const [saving, setSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<LaundryService | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadServices = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (categoryFilter) qs.set('category', categoryFilter);
      if (search.trim()) qs.set('search', search.trim());
      const res = await apiRequest<{ services: LaundryService[] }>(`/api/services?${qs.toString()}`);
      setServices(res.services);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memuat layanan.');
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, search, onNotify]);

  useEffect(() => {
    loadServices();
  }, [loadServices]);

  function openCreate() {
    setEditing(null);
    setName('');
    setCategory('Laundry Kiloan');
    setPrice('6000');
    setUnit('kg');
    setEstimatedHours('48');
    setFormOpen(true);
  }

  function openEdit(s: LaundryService) {
    setEditing(s);
    setName(s.name);
    setCategory(s.category);
    setPrice(String(s.price_integer));
    setUnit(s.unit);
    setEstimatedHours(String(s.estimated_hours));
    setFormOpen(true);
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const priceInt = Math.floor(Number(price));
    const hoursInt = Math.floor(Number(estimatedHours));
    if (name.trim().length < 2 || !Number.isFinite(priceInt) || priceInt < 0) {
      onNotify('error', 'Lengkapi nama layanan dan harga yang valid.');
      return;
    }
    setSaving(true);
    try {
      const body = JSON.stringify({
        name: name.trim(),
        category,
        price_integer: priceInt,
        unit,
        estimated_hours: Math.max(0, hoursInt || 0),
        is_active: editing ? editing.is_active : 1,
      });
      if (editing) {
        await apiRequest(`/api/services/${editing.id}`, { method: 'PUT', body });
        onNotify('success', 'Layanan dan harga berhasil diperbarui.');
      } else {
        await apiRequest('/api/services', { method: 'POST', body });
        onNotify('success', 'Layanan baru berhasil ditambahkan.');
      }
      setFormOpen(false);
      await loadServices();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan layanan.');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggle(s: LaundryService) {
    try {
      const res = await apiRequest<{ is_active: number }>(`/api/services/${s.id}/toggle`, {
        method: 'PATCH',
      });
      onNotify('info', `${s.name} ${res.is_active === 1 ? 'diaktifkan' : 'dinonaktifkan'}.`);
      await loadServices();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengubah status layanan.');
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiRequest(`/api/services/${deleteTarget.id}`, { method: 'DELETE' });
      onNotify('success', 'Layanan berhasil dihapus.');
      setDeleteTarget(null);
      await loadServices();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus layanan.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-4 flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1">
          <div className="relative flex-1 min-w-[200px] max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama layanan..."
              className="w-full rounded-lg border border-slate-200 pl-9 pr-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
          </div>

          <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
            {['', ...CATEGORIES].map((cat) => (
              <button
                key={cat || 'all'}
                type="button"
                onClick={() => setCategoryFilter(cat)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                  categoryFilter === cat ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                {cat || 'Semua Kategori'}
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          onClick={openCreate}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
        >
          <Plus className="h-4 w-4" />
          <span>Tambah Layanan</span>
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600">
                <th className="px-4 py-3">Nama Layanan</th>
                <th className="px-4 py-3">Kategori</th>
                <th className="px-4 py-3 text-right">Harga</th>
                <th className="px-4 py-3">Satuan</th>
                <th className="px-4 py-3 text-right">Estimasi</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Memuat daftar layanan...
                  </td>
                </tr>
              ) : services.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-slate-500">
                    Belum ada layanan terdaftar.
                  </td>
                </tr>
              ) : (
                services.map((svc) => (
                  <tr key={svc.id} className={svc.is_active === 1 ? 'hover:bg-slate-50/70' : 'bg-slate-50/50 opacity-70'}>
                    <td className="px-4 py-3 font-semibold text-slate-900">{svc.name}</td>
                    <td className="px-4 py-3 text-xs text-slate-600">{svc.category}</td>
                    <td className="px-4 py-3 text-right font-bold text-sky-700 tabular-nums">
                      {formatRupiah(svc.price_integer)}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-700">per {svc.unit}</td>
                    <td className="px-4 py-3 text-right text-xs text-slate-600 tabular-nums">
                      {svc.estimated_hours} jam
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium ${
                          svc.is_active === 1
                            ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                            : 'bg-slate-100 text-slate-600 border-slate-200'
                        }`}
                      >
                        {svc.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleToggle(svc)}
                          title={svc.is_active === 1 ? 'Nonaktifkan' : 'Aktifkan'}
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                        >
                          <Power className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEdit(svc)}
                          title="Edit Harga & Layanan"
                          className="rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(svc)}
                          title="Hapus"
                          className="rounded-lg border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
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
      </div>

      {formOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
          <form onSubmit={handleSave} className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-6 shadow-xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-slate-900">
                {editing ? 'Edit Layanan & Harga' : 'Tambah Layanan Baru'}
              </h3>
              <button type="button" onClick={() => setFormOpen(false)} className="rounded-lg p-1 text-slate-400 hover:bg-slate-100">
                <X className="h-4 w-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Layanan *</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Cuci Setrika Wangi"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Kategori</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as LaundryService['category'])}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
              >
                {CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Harga (Rp) *</label>
                <input
                  type="number"
                  required
                  min="0"
                  value={price}
                  onChange={(e) => setPrice(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Satuan Harga</label>
                <select
                  value={unit}
                  onChange={(e) => setUnit(e.target.value)}
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Estimasi Pengerjaan (Jam)</label>
              <input
                type="number"
                min="0"
                value={estimatedHours}
                onChange={(e) => setEstimatedHours(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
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
                {saving ? 'Menyimpan...' : 'Simpan Layanan'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmModal
        open={Boolean(deleteTarget)}
        title="Hapus Layanan?"
        description={`Layanan "${deleteTarget?.name}" akan dihapus dari daftar kasir.`}
        confirmLabel="Ya, Hapus"
        danger
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
