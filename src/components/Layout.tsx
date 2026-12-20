import { useState } from 'react';
import {
  BarChart3,
  Calculator,
  ClipboardList,
  CreditCard,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Package,
  Plus,
  Receipt,
  Settings,
  Users,
  X,
} from 'lucide-react';
import { PWAInstallButton } from './PWAInstallButton.tsx';
import type { BusinessSettings, PageKey, User } from '../types/index.ts';

interface LayoutProps {
  activePage: PageKey;
  onNavigate: (page: PageKey) => void;
  user: User;
  settings: BusinessSettings;
  onLogout: () => void;
  children: React.ReactNode;
}

const DEFAULT_LOGO = '/src/assets/images/logo_pojok_laundry_1797399918790.jpg';

const NAV_ITEMS: Array<{ key: PageKey; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { key: 'kasir', label: 'Kasir / Transaksi', icon: Calculator },
  { key: 'pesanan', label: 'Manajemen Pesanan', icon: ClipboardList },
  { key: 'transaksi', label: 'Invoice & Riwayat', icon: FileText },
  { key: 'pembayaran', label: 'Pembayaran & Piutang', icon: CreditCard },
  { key: 'pelanggan', label: 'Data Pelanggan', icon: Users },
  { key: 'layanan', label: 'Layanan & Harga', icon: Package },
  { key: 'pengeluaran', label: 'Pengeluaran', icon: Receipt },
  { key: 'laporan', label: 'Laporan Keuangan', icon: BarChart3 },
  { key: 'pengaturan', label: 'Pengaturan & Akun', icon: Settings },
];

export function Layout({ activePage, onNavigate, user, settings, onLogout, children }: LayoutProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [logoError, setLogoError] = useState(false);

  const currentNav = NAV_ITEMS.find((n) => n.key === activePage) || NAV_ITEMS[0];
  const logoSrc = settings.logo_path || DEFAULT_LOGO;

  function handleSelectPage(page: PageKey) {
    onNavigate(page);
    setMobileOpen(false);
  }

  return (
    <div className="app-shell min-h-screen bg-slate-50 flex">
      {/* Mobile overlay */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-40 bg-slate-900/40 lg:hidden no-print"
          onClick={() => setMobileOpen(false)}
        />
      )}

      {/* Left Sidebar Navigation */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white border-r border-slate-200 flex flex-col transition-transform duration-200 lg:static lg:translate-x-0 no-print ${
          mobileOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="flex items-center justify-between px-4 py-4 border-b border-slate-100">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-9 w-9 shrink-0 rounded-lg border border-slate-200 bg-sky-50 overflow-hidden flex items-center justify-center">
              {!logoError ? (
                <img
                  src={logoSrc}
                  alt={settings.business_name}
                  referrerPolicy="no-referrer"
                  onError={() => setLogoError(true)}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span className="text-sm font-bold text-sky-700">PL</span>
              )}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900 truncate">{settings.business_name}</p>
              <p className="text-[11px] text-slate-500 truncate">Kasir Laundry</p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            className="lg:hidden rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-600"
            aria-label="Tutup menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activePage === item.key;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => handleSelectPage(item.key)}
                className={`w-full flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium transition-colors whitespace-nowrap ${
                  active
                    ? 'bg-sky-50 text-sky-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                }`}
              >
                <Icon className={`h-4 w-4 shrink-0 ${active ? 'text-sky-600' : 'text-slate-400'}`} />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="border-t border-slate-100 p-3">
          <div className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2.5">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">{user.full_name}</p>
              <p className="text-[11px] text-slate-500 capitalize">
                {user.role} · @{user.username}
              </p>
            </div>
            <button
              type="button"
              onClick={onLogout}
              title="Keluar"
              className="rounded-lg p-2 text-slate-500 hover:bg-white hover:text-rose-600 transition-colors"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="sticky top-0 z-30 bg-white/95 backdrop-blur border-b border-slate-200 px-4 sm:px-6 h-16 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="lg:hidden rounded-lg p-2 text-slate-600 hover:bg-slate-100"
              aria-label="Buka menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-bold text-slate-900 truncate">{currentNav.label}</h1>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <PWAInstallButton />
            {activePage !== 'kasir' && (
              <button
                type="button"
                onClick={() => handleSelectPage('kasir')}
                className="inline-flex items-center gap-2 rounded-lg bg-sky-600 px-3.5 py-2 text-xs sm:text-sm font-semibold text-white hover:bg-sky-700 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="h-4 w-4" />
                <span>Transaksi Baru</span>
              </button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 max-w-[1440px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}
