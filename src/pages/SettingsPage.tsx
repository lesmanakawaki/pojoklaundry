import { useCallback, useEffect, useState } from 'react';
import { Copy, Database, Download, FileArchive, KeyRound, Power, Save, Trash2, Upload, UserPlus } from 'lucide-react';
import { ConfirmModal } from '../components/ConfirmModal.tsx';
import { apiRequest, downloadAuthorizedFile } from '../lib/api.ts';
import type { BusinessSettings, PaperSize, User } from '../types/index.ts';

interface SettingsPageProps {
  currentUser: User;
  settings: BusinessSettings;
  onSettingsUpdated: (next: BusinessSettings) => void;
  onNavigateServices: () => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

export function SettingsPage({
  currentUser,
  settings,
  onSettingsUpdated,
  onNavigateServices,
  onNotify,
}: SettingsPageProps) {
  const [form, setForm] = useState<BusinessSettings>(settings);
  const [logoBase64, setLogoBase64] = useState('');
  const [removeLogo, setRemoveLogo] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);

  // Change password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [changingPass, setChangingPass] = useState(false);

  // Admin user management
  const [users, setUsers] = useState<User[]>([]);
  const [newUsername, setNewUsername] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newUserRole, setNewUserRole] = useState<'admin' | 'kasir'>('kasir');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);
  const [deleteUserTarget, setDeleteUserTarget] = useState<User | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);

  // Database restore
  const [restoreFileBase64, setRestoreFileBase64] = useState('');
  const [restoreFileName, setRestoreFileName] = useState('');
  const [confirmRestoreOpen, setConfirmRestoreOpen] = useState(false);
  const [restoring, setRestoring] = useState(false);

  const loadUsers = useCallback(async () => {
    if (currentUser.role !== 'admin') return;
    try {
      const res = await apiRequest<{ users: User[] }>('/api/auth/users');
      setUsers(res.users);
    } catch {
      // ignore if non-admin
    }
  }, [currentUser.role]);

  useEffect(() => {
    setForm(settings);
  }, [settings]);

  useEffect(() => {
    loadUsers();
  }, [loadUsers]);

  function handleLogoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      onNotify('error', 'Ukuran logo maksimal 2 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setLogoBase64(reader.result);
        setRemoveLogo(false);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await apiRequest<{ settings: BusinessSettings }>('/api/settings', {
        method: 'PUT',
        body: JSON.stringify({
          ...form,
          logo_image: logoBase64 || undefined,
          remove_logo: removeLogo,
        }),
      });
      setLogoBase64('');
      setRemoveLogo(false);
      onSettingsUpdated(res.settings);
      onNotify('success', 'Pengaturan bisnis berhasil disimpan permanen.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan pengaturan.');
    } finally {
      setSavingSettings(false);
    }
  }

  async function handleChangePassword(e: React.FormEvent) {
    e.preventDefault();
    if (newPassword.length < 6) {
      onNotify('error', 'Password baru minimal 6 karakter.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      onNotify('error', 'Konfirmasi password baru tidak cocok.');
      return;
    }
    setChangingPass(true);
    try {
      await apiRequest('/api/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      onNotify('success', 'Password akun berhasil diubah.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengubah password.');
    } finally {
      setChangingPass(false);
    }
  }

  async function handleCreateUser(e: React.FormEvent) {
    e.preventDefault();
    setCreatingUser(true);
    try {
      await apiRequest('/api/auth/users', {
        method: 'POST',
        body: JSON.stringify({
          username: newUsername.trim().toLowerCase(),
          full_name: newFullName.trim(),
          role: newUserRole,
          password: newUserPassword,
        }),
      });
      setNewUsername('');
      setNewFullName('');
      setNewUserPassword('');
      onNotify('success', 'Akun pengguna baru berhasil dibuat.');
      await loadUsers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal membuat akun pengguna.');
    } finally {
      setCreatingUser(false);
    }
  }

  async function handleToggleUser(u: User) {
    try {
      await apiRequest(`/api/auth/users/${u.id}/toggle`, { method: 'PATCH' });
      onNotify('info', `Status akun ${u.username} diperbarui.`);
      await loadUsers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memperbarui akun.');
    }
  }

  async function handleConfirmDeleteUser() {
    if (!deleteUserTarget) return;
    setDeletingUser(true);
    try {
      const res = await apiRequest<{ ok: boolean; deletedSelf?: boolean }>(
        `/api/auth/users/${deleteUserTarget.id}`,
        { method: 'DELETE' }
      );
      onNotify('success', `Akun "${deleteUserTarget.full_name}" (@${deleteUserTarget.username}) berhasil dihapus.`);
      setDeleteUserTarget(null);
      if (res.deletedSelf) {
        window.location.reload();
        return;
      }
      await loadUsers();
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menghapus akun pengguna.');
    } finally {
      setDeletingUser(false);
    }
  }

  async function handleDownloadBackup() {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadAuthorizedFile('/api/settings/backup', `pojok-laundry-backup-${stamp}.db`);
      onNotify('success', 'File backup database berhasil diunduh.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengunduh backup database.');
    }
  }

  async function handleDownloadSourceZip() {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadAuthorizedFile('/api/settings/export-source', `pojok-laundry-mbak-yun-source-${stamp}.zip`);
      onNotify('success', 'Seluruh file kode berhasil diunduh dalam format ZIP.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengunduh source code ZIP.');
    }
  }

  async function handleDownloadInstallerKit() {
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      await downloadAuthorizedFile(
        '/api/settings/export-installer-kit',
        `pojok-laundry-installer-kit-${stamp}.zip`
      );
      onNotify('success', 'Paket installer Windows (.exe), Android (.apk), dan iOS (.ipa) berhasil diunduh.');
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal mengunduh paket installer.');
    }
  }

  async function handleCopyWorkflowYaml() {
    try {
      const yamlText = await apiRequest<string>('/api/settings/installer-workflow');
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(yamlText);
      } else {
        const ta = document.createElement('textarea');
        ta.value = yamlText;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        ta.remove();
      }
      onNotify(
        'success',
        'YAML GitHub Actions disalin! Di GitHub buka tab Actions → set up a workflow yourself → tempel & Commit.'
      );
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyalin YAML workflow.');
    }
  }

  function handleRestoreFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setRestoreFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setRestoreFileBase64(reader.result);
        setConfirmRestoreOpen(true);
      }
    };
    reader.readAsDataURL(file);
  }

  async function handleConfirmRestore() {
    if (!restoreFileBase64) return;
    setRestoring(true);
    try {
      await apiRequest('/api/settings/restore', {
        method: 'POST',
        body: JSON.stringify({ database_base64: restoreFileBase64 }),
      });
      onNotify('success', 'Database berhasil dipulihkan dari file backup.');
      setConfirmRestoreOpen(false);
      setRestoreFileBase64('');
      setRestoreFileName('');
      const refreshed = await apiRequest<{ settings: BusinessSettings }>('/api/settings');
      onSettingsUpdated(refreshed.settings);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal memulihkan database.');
    } finally {
      setRestoring(false);
    }
  }

  return (
    <div className="space-y-6 max-w-5xl">
      {/* Business Settings & Printer/Invoice */}
      {currentUser.role === 'admin' && (
        <form onSubmit={handleSaveSettings} className="rounded-xl border border-slate-200 bg-white p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4">
            <div>
              <h2 className="text-base font-bold text-slate-900">Profil Usaha, Printer &amp; Pengaturan Invoice</h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Seluruh informasi ini akan tampil otomatis pada nota/invoice cetak dan laporan keuangan.
              </p>
            </div>
            <button
              type="button"
              onClick={onNavigateServices}
              className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-1.5 text-xs font-semibold text-sky-700 hover:bg-sky-100"
            >
              Atur Harga Layanan
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Laundry *</label>
              <input
                type="text"
                required
                value={form.business_name}
                onChange={(e) => setForm({ ...form, business_name: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Slogan / Tagline</label>
              <input
                type="text"
                value={form.tagline}
                onChange={(e) => setForm({ ...form, tagline: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor WhatsApp Usaha</label>
              <input
                type="text"
                value={form.whatsapp}
                onChange={(e) => setForm({ ...form, whatsapp: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Jam Operasional</label>
              <input
                type="text"
                value={form.operating_hours}
                onChange={(e) => setForm({ ...form, operating_hours: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Lengkap Usaha</label>
              <input
                type="text"
                value={form.address}
                onChange={(e) => setForm({ ...form, address: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Deskripsi Usaha</label>
              <textarea
                rows={2}
                value={form.description}
                onChange={(e) => setForm({ ...form, description: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Prefix Nomor Invoice</label>
              <input
                type="text"
                maxLength={10}
                value={form.invoice_prefix}
                onChange={(e) => setForm({ ...form, invoice_prefix: e.target.value.toUpperCase() })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm font-mono uppercase focus:border-sky-500 focus:outline-none"
              />
              <p className="text-[11px] text-slate-500 mt-1">Contoh hasil: {form.invoice_prefix || 'PLMY'}-20261215-0001</p>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Ukuran Kertas Printer Default</label>
              <select
                value={form.default_paper_size}
                onChange={(e) => setForm({ ...form, default_paper_size: e.target.value as PaperSize })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
              >
                <option value="58mm">Thermal 58mm</option>
                <option value="80mm">Thermal 80mm</option>
                <option value="A5">Kertas A5</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Format Tanggal</label>
              <select
                value={form.date_format}
                onChange={(e) => setForm({ ...form, date_format: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm bg-white focus:border-sky-500 focus:outline-none"
              >
                <option value="dd MMM yyyy">15 Des 2026 (Indonesia)</option>
                <option value="dd/MM/yyyy">15/12/2026</option>
                <option value="yyyy-MM-dd">2026-12-15</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Mata Uang</label>
              <input
                type="text"
                readOnly
                value="IDR (Rupiah Indonesia)"
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-sm text-slate-600"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Kaki Invoice</label>
              <input
                type="text"
                value={form.invoice_footer_note}
                onChange={(e) => setForm({ ...form, invoice_footer_note: e.target.value })}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>

            <div className="md:col-span-2">
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Logo Usaha</label>
              <div className="flex flex-wrap items-center gap-4">
                <img
                  src={logoBase64 || (!removeLogo && form.logo_path) || '/src/assets/images/logo_pojok_laundry_1797399918790.jpg'}
                  alt="Logo"
                  className="h-14 w-14 rounded-lg border border-slate-200 object-cover"
                />
                <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
                  <Upload className="h-3.5 w-3.5" />
                  <span>Unggah Logo Baru</span>
                  <input type="file" accept="image/png,image/jpeg,image/webp" onChange={handleLogoUpload} className="hidden" />
                </label>
                {form.logo_path && !removeLogo && (
                  <button
                    type="button"
                    onClick={() => {
                      setRemoveLogo(true);
                      setLogoBase64('');
                    }}
                    className="text-xs font-medium text-rose-600 hover:underline"
                  >
                    Kembalikan Logo Default
                  </button>
                )}
              </div>
            </div>
          </div>

          <div className="pt-2 flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
            >
              <Save className="h-4 w-4" />
              <span>{savingSettings ? 'Menyimpan...' : 'Simpan Pengaturan'}</span>
            </button>
          </div>
        </form>
      )}

      {/* Database Backup & Restore */}
      {currentUser.role === 'admin' && (
        <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <Database className="h-5 w-5 text-sky-600" />
            <h2 className="text-base font-bold text-slate-900">Backup &amp; Restore Database SQLite</h2>
          </div>
          <p className="text-xs text-slate-600 leading-relaxed">
            Unduh salinan lengkap database SQLite secara berkala untuk keamanan data transaksi, pelanggan, dan laporan keuangan Anda.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={handleDownloadBackup}
              className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-sky-700"
            >
              <Download className="h-4 w-4" />
              <span>Download Backup Database</span>
            </button>
            <label className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 cursor-pointer">
              <Upload className="h-4 w-4" />
              <span>Restore Backup (.db / .json)</span>
              <input type="file" accept=".db,.sqlite,.sqlite3,.json" onChange={handleRestoreFileSelect} className="hidden" />
            </label>
            <button
              type="button"
              onClick={handleDownloadSourceZip}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800"
            >
              <FileArchive className="h-4 w-4" />
              <span>Download Seluruh Source Code (.zip)</span>
            </button>
            <button
              type="button"
              onClick={handleDownloadInstallerKit}
              className="inline-flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50 px-4 py-2.5 text-xs font-semibold text-sky-800 hover:bg-sky-100"
            >
              <FileArchive className="h-4 w-4 text-sky-600" />
              <span>Download Paket Installer (.exe / .apk / .ipa)</span>
            </button>
            <button
              type="button"
              onClick={handleCopyWorkflowYaml}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
            >
              <Copy className="h-4 w-4 text-slate-500" />
              <span>Salin YAML GitHub Actions</span>
            </button>
          </div>
        </div>
      )}

      {/* Account Password & User Management */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <form onSubmit={handleChangePassword} className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
          <div className="flex items-center gap-2">
            <KeyRound className="h-5 w-5 text-slate-700" />
            <h2 className="text-base font-bold text-slate-900">Ganti Password Akun</h2>
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password Lama</label>
            <input
              type="password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Password Baru (min. 6 karakter)</label>
            <input
              type="password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
          </div>
          <div>
            <label className="block text-xs font-semibold text-slate-700 mb-1">Konfirmasi Password Baru</label>
            <input
              type="password"
              required
              value={confirmNewPassword}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
              className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={changingPass}
            className="rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
          >
            {changingPass ? 'Menyimpan...' : 'Perbarui Password'}
          </button>
        </form>

        {currentUser.role === 'admin' && (
          <div className="rounded-xl border border-slate-200 bg-white p-6 space-y-4">
            <div className="flex items-center gap-2">
              <UserPlus className="h-5 w-5 text-sky-600" />
              <h2 className="text-base font-bold text-slate-900">Kelola Akun Admin &amp; Kasir</h2>
            </div>

            <form onSubmit={handleCreateUser} className="grid grid-cols-2 gap-2.5">
              <input
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                placeholder="Username (misal: kasir1)"
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
              <input
                type="text"
                required
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                placeholder="Nama lengkap"
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
              <select
                value={newUserRole}
                onChange={(e) => setNewUserRole(e.target.value as 'admin' | 'kasir')}
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs bg-white focus:border-sky-500 focus:outline-none"
              >
                <option value="kasir">Kasir</option>
                <option value="admin">Admin</option>
              </select>
              <input
                type="password"
                required
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                placeholder="Password min 6 huruf"
                className="rounded-lg border border-slate-200 px-3 py-2 text-xs focus:border-sky-500 focus:outline-none"
              />
              <button
                type="submit"
                disabled={creatingUser}
                className="col-span-2 rounded-lg bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
              >
                {creatingUser ? 'Menambahkan...' : 'Tambah Akun Pengguna'}
              </button>
            </form>

            <div className="divide-y divide-slate-100 border-t border-slate-100 pt-2">
              {users.map((u) => {
                const isSelf = u.id === currentUser.id;
                const activeAdminsCount = users.filter((usr) => usr.role === 'admin' && usr.is_active === 1).length;
                const isLastActiveAdmin = u.role === 'admin' && u.is_active === 1 && activeAdminsCount <= 1;
                return (
                  <div key={u.id} className="py-2 flex items-center justify-between gap-2 text-xs">
                    <div>
                      <p className="font-semibold text-slate-900">
                        {u.full_name} <span className="font-normal text-slate-500">(@{u.username})</span>
                      </p>
                      <p className="text-slate-500 capitalize">
                        Role: {u.role} · {u.is_active === 1 ? 'Aktif' : 'Nonaktif'}
                        {isSelf ? ' · Sedang Login' : ''}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {!isSelf && (
                        <button
                          type="button"
                          onClick={() => handleToggleUser(u)}
                          className="rounded-md border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-50"
                          title={u.is_active === 1 ? 'Nonaktifkan Akun' : 'Aktifkan Akun'}
                        >
                          <Power className="h-3.5 w-3.5" />
                        </button>
                      )}
                      {!isLastActiveAdmin && (
                        <button
                          type="button"
                          onClick={() => setDeleteUserTarget(u)}
                          className="rounded-md border border-rose-200 p-1.5 text-rose-600 hover:bg-rose-50"
                          title="Hapus Akun"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>

      <ConfirmModal
        open={Boolean(deleteUserTarget)}
        title="Hapus Akun Pengguna?"
        description={`Akun "${deleteUserTarget?.full_name}" (@${deleteUserTarget?.username}, role: ${deleteUserTarget?.role}) akan dihapus permanen. Data transaksi yang pernah dicatat tetap tersimpan.`}
        confirmLabel="Ya, Hapus Akun"
        danger
        loading={deletingUser}
        onConfirm={handleConfirmDeleteUser}
        onCancel={() => setDeleteUserTarget(null)}
      />

      <ConfirmModal
        open={confirmRestoreOpen}
        title="Pulihkan Database dari Backup?"
        description={`File "${restoreFileName}" akan menggantikan data database saat ini. Pastikan Anda sudah membuat backup terbaru sebelum melanjutkan.`}
        confirmLabel="Ya, Restore Database"
        danger
        loading={restoring}
        onConfirm={handleConfirmRestore}
        onCancel={() => {
          setConfirmRestoreOpen(false);
          setRestoreFileBase64('');
        }}
      />
    </div>
  );
}
