import { Component, type ErrorInfo, type ReactNode, useCallback, useEffect, useState } from 'react';
import { AuthScreen } from './components/AuthScreen.tsx';
import { InvoiceModal } from './components/InvoiceModal.tsx';
import { Layout } from './components/Layout.tsx';
import { OfflineIndicator } from './components/OfflineIndicator.tsx';
import { ToastContainer, type ToastItem } from './components/Toast.tsx';
import { apiRequest, setAuthToken, setUnauthorizedHandler } from './lib/api.ts';
import { CashierPage } from './pages/CashierPage.tsx';
import { CustomersPage } from './pages/CustomersPage.tsx';
import { DashboardPage } from './pages/DashboardPage.tsx';
import { ExpensesPage } from './pages/ExpensesPage.tsx';
import { OrdersPage } from './pages/OrdersPage.tsx';
import { PaymentsPage } from './pages/PaymentsPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { ServicesPage } from './pages/ServicesPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { TransactionsPage } from './pages/TransactionsPage.tsx';
import type { BusinessSettings, PageKey, TransactionDetail, User } from './types/index.ts';

const DEFAULT_SETTINGS: BusinessSettings = {
  id: 1,
  business_name: 'Pojok Laundry Mbak Yun',
  tagline: 'Bersih, Wangi, Harga Bersahabat',
  logo_path: null,
  address: 'Jl. Melati No. 12, Sukamaju',
  whatsapp: '081234567890',
  description: '',
  operating_hours: 'Senin - Minggu, 07.00 - 21.00 WIB',
  invoice_prefix: 'PLMY',
  date_format: 'dd MMM yyyy',
  currency_code: 'IDR',
  default_paper_size: '80mm',
  invoice_footer_note: 'Terima kasih atas kepercayaan Anda.',
};

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

class AppErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { hasError: true, message: error?.message || 'Terjadi gangguan saat memuat aplikasi.' };
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('App render error:', error, info);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
          <div className="max-w-sm w-full rounded-xl border border-slate-200 bg-white p-6 text-center shadow-sm space-y-3">
            <h1 className="text-base font-bold text-slate-900">Gagal Memuat Aplikasi</h1>
            <p className="text-xs text-slate-600">{this.state.message}</p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="w-full rounded-lg bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
            >
              Muat Ulang Halaman
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

export default function App() {
  return (
    <AppErrorBoundary>
      <AppContent />
    </AppErrorBoundary>
  );
}

function AppContent() {
  const [booting, setBooting] = useState(true);
  const [initialized, setInitialized] = useState(true);
  const [connectionError, setConnectionError] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [settings, setSettings] = useState<BusinessSettings>(DEFAULT_SETTINGS);
  const [activePage, setActivePage] = useState<PageKey>('dashboard');

  const [invoiceDetail, setInvoiceDetail] = useState<TransactionDetail | null>(null);
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const notify = useCallback((type: ToastItem['type'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev, { id, type, message }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  useEffect(() => {
    setUnauthorizedHandler(() => {
      setUser(null);
      notify('info', 'Sesi Anda telah berakhir. Silakan masuk kembali.');
    });
  }, [notify]);

  const checkInitialStatus = useCallback(async () => {
    setBooting(true);
    setConnectionError(false);
    try {
      const [authRes, pubSettings] = await Promise.all([
        apiRequest<{ initialized: boolean; user: User | null }>('/api/auth/status').catch(() => null),
        apiRequest<{ settings: BusinessSettings }>('/api/settings/public').catch(() => null),
      ]);
      if (authRes && typeof authRes.initialized === 'boolean') {
        setInitialized(authRes.initialized);
        setUser(authRes.user ?? null);
      } else {
        setConnectionError(true);
      }
      if (pubSettings?.settings) {
        setSettings((prev) => ({ ...prev, ...pubSettings.settings }));
      }
    } finally {
      setBooting(false);
    }
  }, []);

  useEffect(() => {
    void checkInitialStatus();
  }, [checkInitialStatus]);

  useEffect(() => {
    if (!user) return;
    apiRequest<{ settings: BusinessSettings }>('/api/settings')
      .then((res) => {
        if (res.settings) setSettings(res.settings);
      })
      .catch(() => {});
  }, [user]);

  async function handleLogout() {
    try {
      await apiRequest('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
    setInvoiceDetail(null);
    setActivePage('dashboard');
    notify('info', 'Anda telah keluar dari sistem.');
  }

  async function handleViewInvoice(transactionId: number) {
    try {
      const detail = await apiRequest<TransactionDetail>(`/api/transactions/${transactionId}`);
      setInvoiceDetail(detail);
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Gagal memuat invoice.');
    }
  }

  if (booting) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <div className="text-sm font-medium text-slate-600">Memuat Pojok Laundry Mbak Yun...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <AuthScreen
          initialized={initialized}
          connectionError={connectionError}
          businessName={settings.business_name}
          tagline={settings.tagline}
          logoPath={settings.logo_path}
          onRetryConnection={() => void checkInitialStatus()}
          onAuthenticated={(u) => {
            setInitialized(true);
            setConnectionError(false);
            setUser(u);
          }}
          onNotify={notify}
        />
        <OfflineIndicator />
        <ToastContainer toasts={toasts} onDismiss={dismissToast} />
      </>
    );
  }

  return (
    <>
      <Layout
        activePage={activePage}
        onNavigate={setActivePage}
        user={user}
        settings={settings}
        onLogout={handleLogout}
      >
        {activePage === 'dashboard' && (
          <DashboardPage onNavigate={setActivePage} onViewInvoice={handleViewInvoice} />
        )}
        {activePage === 'kasir' && (
          <CashierPage
            onTransactionCreated={(detail) => setInvoiceDetail(detail)}
            onNotify={notify}
          />
        )}
        {activePage === 'pesanan' && (
          <OrdersPage canDelete={user.role === 'admin'} onViewInvoice={handleViewInvoice} onNotify={notify} />
        )}
        {activePage === 'transaksi' && (
          <TransactionsPage
            canDelete={user.role === 'admin'}
            settings={settings}
            onViewInvoice={handleViewInvoice}
            onNotify={notify}
          />
        )}
        {activePage === 'pembayaran' && (
          <PaymentsPage onViewInvoice={handleViewInvoice} onNotify={notify} />
        )}
        {activePage === 'pelanggan' && (
          <CustomersPage onViewInvoice={handleViewInvoice} onNotify={notify} />
        )}
        {activePage === 'layanan' && <ServicesPage onNotify={notify} />}
        {activePage === 'pengeluaran' && <ExpensesPage onNotify={notify} />}
        {activePage === 'laporan' && <ReportsPage settings={settings} onNotify={notify} />}
        {activePage === 'pengaturan' && (
          <SettingsPage
            currentUser={user}
            settings={settings}
            onSettingsUpdated={setSettings}
            onNavigateServices={() => setActivePage('layanan')}
            onNotify={notify}
          />
        )}
      </Layout>

      <InvoiceModal
        open={Boolean(invoiceDetail)}
        detail={invoiceDetail}
        settings={settings}
        onClose={() => setInvoiceDetail(null)}
        onNotify={notify}
      />

      <OfflineIndicator />
      <ToastContainer toasts={toasts} onDismiss={dismissToast} />
    </>
  );
}
