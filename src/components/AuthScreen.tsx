import { useState } from 'react';
import { Lock, ShieldCheck, User as UserIcon } from 'lucide-react';
import { apiRequest, setAuthToken } from '../lib/api.ts';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { User } from '../types/index.ts';

interface AuthScreenProps {
  initialized: boolean;
  connectionError?: boolean;
  businessName: string;
  tagline: string;
  logoPath: string | null;
  onRetryConnection?: () => void;
  onAuthenticated: (user: User) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

const DEFAULT_LOGO = '/src/assets/images/logo_pojok_laundry_1797399918790.jpg';

export function AuthScreen({
  initialized,
  connectionError = false,
  businessName,
  tagline,
  logoPath,
  onRetryConnection,
  onAuthenticated,
  onNotify,
}: AuthScreenProps) {
  const [mode, setMode] = useState<'setup' | 'login'>(initialized ? 'login' : 'setup');
  const [username, setUsername] = useState(initialized ? '' : 'admin');
  const [fullName, setFullName] = useState(initialized ? '' : 'Mbak Yun');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [imgError, setImgError] = useState(false);

  const logoSrc = logoPath || DEFAULT_LOGO;

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError('');

    if (mode === 'setup') {
      if (password.length < 6) {
        setError('Password minimal 6 karakter.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Konfirmasi password tidak cocok.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await apiRequest<{ token: string; user: User }>('/api/auth/setup', {
          method: 'POST',
          body: JSON.stringify({
            username: username.trim().toLowerCase(),
            full_name: fullName.trim(),
            password,
          }),
        });
        setAuthToken(res.token);
        onNotify('success', 'Akun admin berhasil dibuat. Selamat bekerja!');
        onAuthenticated(res.user);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Gagal membuat akun admin.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const res = await apiRequest<{ token: string; user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          username: username.trim().toLowerCase(),
          password,
        }),
      });
      setAuthToken(res.token);
      onNotify('success', `Selamat datang kembali, ${res.user.full_name}.`);
      onAuthenticated(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Username atau password tidak sesuai.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="flex flex-col items-center text-center">
          <div className="h-16 w-16 rounded-xl border border-slate-200 bg-sky-50 overflow-hidden flex items-center justify-center">
            {!imgError ? (
              <img
                src={logoSrc}
                alt={businessName}
                referrerPolicy="no-referrer"
                onError={() => setImgError(true)}
                className="h-full w-full object-cover"
              />
            ) : (
              <ShieldCheck className="h-8 w-8 text-sky-600" />
            )}
          </div>
          <h1 className="mt-4 text-xl font-bold tracking-tight text-slate-900">{businessName}</h1>
          <p className="mt-1 text-sm text-slate-500">{tagline}</p>
        </div>

        <div className="mt-6 border-t border-slate-100 pt-6">
          <h2 className="text-base font-semibold text-slate-900">
            {mode === 'setup' ? 'Buat Akun Admin Pertama' : 'Masuk ke Sistem Kasir'}
          </h2>
          <p className="mt-1 text-xs text-slate-500">
            {mode === 'setup'
              ? 'Pengaturan awal: buat akun pemilik atau admin untuk mengamankan kasir dan laporan keuangan.'
              : 'Masukkan username dan password akun kasir atau admin Anda.'}
          </p>

          {connectionError && (
            <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 space-y-2">
              <p>
                Tidak dapat terhubung ke server kasir. Jika membuka di Safari iPhone/Mac, matikan sementara{' '}
                <strong>Cegah Pelacakan Lintas Situs</strong> di Pengaturan Safari atau buka tautan aplikasi langsung.
              </p>
              {onRetryConnection && (
                <button
                  type="button"
                  onClick={onRetryConnection}
                  className="font-semibold text-amber-950 underline hover:no-underline"
                >
                  Coba Hubungkan Ulang
                </button>
              )}
            </div>
          )}

          {error && (
            <div className="mt-4 rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            {mode === 'setup' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Nama Lengkap Pemilik / Admin</label>
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Contoh: Mbak Yun"
                  className="w-full rounded-lg border border-slate-200 bg-white px-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Username</label>
              <div className="relative">
                <UserIcon className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  required
                  autoComplete="username"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="admin"
                  className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Password</label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="password"
                  required
                  autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimal 6 karakter"
                  className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
            </div>

            {mode === 'setup' && (
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1.5">Konfirmasi Password</label>
                <div className="relative">
                  <Lock className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    type="password"
                    required
                    autoComplete="new-password"
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Ulangi password"
                    className="w-full rounded-lg border border-slate-200 bg-white pl-10 pr-3.5 py-2.5 text-sm text-slate-900 focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                  />
                </div>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-semibold text-white hover:bg-slate-800 focus:outline-none focus:ring-2 focus:ring-sky-500/40 disabled:opacity-50 transition-colors"
            >
              {submitting
                ? 'Memproses...'
                : mode === 'setup'
                  ? 'Simpan & Masuk ke Kasir'
                  : 'Masuk'}
            </button>
          </form>

          {!initialized && (
            <div className="mt-4 text-center">
              <button
                type="button"
                onClick={() => setMode(mode === 'setup' ? 'login' : 'setup')}
                className="text-xs font-medium text-sky-700 hover:text-sky-800"
              >
                {mode === 'setup' ? 'Sudah punya akun? Login di sini' : 'Kembali ke pengaturan akun awal'}
              </button>
            </div>
          )}

          <div className="mt-4 flex justify-center">
            <PWAInstallButton />
          </div>
        </div>
      </div>
    </div>
  );
}
