import { useEffect, useMemo, useState } from 'react';
import { Check, Plus, Search, Trash2, UserPlus } from 'lucide-react';
import { apiRequest } from '../lib/api.ts';
import { formatNumber, formatRupiah } from '../lib/format.ts';
import type {
  Customer,
  LaundryService,
  PaymentMethod,
  PaymentStatus,
  TransactionDetail,
} from '../types/index.ts';

interface CashierPageProps {
  onTransactionCreated: (detail: TransactionDetail) => void;
  onNotify: (type: 'success' | 'error' | 'info', message: string) => void;
}

interface CartItem {
  key: string;
  service_id: number;
  name: string;
  unit: string;
  quantity: number;
  unit_price: number;
  estimated_hours: number;
}

function generateIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID();
  }
  return `tx_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function CashierPage({ onTransactionCreated, onNotify }: CashierPageProps) {
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [services, setServices] = useState<LaundryService[]>([]);
  const [loading, setLoading] = useState(true);

  // Customer mode
  const [customerMode, setCustomerMode] = useState<'existing' | 'new'>('existing');
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState<number>(0);
  const [newCustomerName, setNewCustomerName] = useState('');
  const [newCustomerWhatsapp, setNewCustomerWhatsapp] = useState('');
  const [newCustomerAddress, setNewCustomerAddress] = useState('');

  // Service selection & cart
  const [categoryFilter, setCategoryFilter] = useState<string>('Semua');
  const [cart, setCart] = useState<CartItem[]>([]);

  // Order pricing & payment
  const [discount, setDiscount] = useState<string>('0');
  const [extraFee, setExtraFee] = useState<string>('0');
  const [notes, setNotes] = useState('');
  const [estimatedHours, setEstimatedHours] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Tunai');
  const [paymentStatus, setPaymentStatus] = useState<PaymentStatus>('Lunas');
  const [dpAmount, setDpAmount] = useState<string>('0');
  const [cashReceived, setCashReceived] = useState<string>('');

  // Anti-duplicate submission state
  const [submitting, setSubmitting] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(generateIdempotencyKey);

  useEffect(() => {
    let active = true;
    Promise.all([
      apiRequest<{ customers: Customer[] }>('/api/customers/all'),
      apiRequest<{ services: LaundryService[] }>('/api/services?active_only=true'),
    ])
      .then(([cRes, sRes]) => {
        if (!active) return;
        setCustomers(cRes.customers);
        setServices(sRes.services);
      })
      .catch((err) => {
        onNotify('error', err instanceof Error ? err.message : 'Gagal memuat data kasir.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onNotify]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.whatsapp.toLowerCase().includes(q) ||
        c.address.toLowerCase().includes(q)
    );
  }, [customers, customerSearch]);

  const filteredServices = useMemo(() => {
    if (categoryFilter === 'Semua') return services;
    return services.filter((s) => s.category === categoryFilter);
  }, [services, categoryFilter]);

  const subtotal = useMemo(
    () => cart.reduce((sum, item) => sum + Math.round(item.quantity * item.unit_price), 0),
    [cart]
  );
  const discountNum = Math.max(0, Math.floor(Number(discount) || 0));
  const extraFeeNum = Math.max(0, Math.floor(Number(extraFee) || 0));
  const totalAmount = Math.max(0, subtotal - discountNum + extraFeeNum);

  const amountDueNow = useMemo(() => {
    if (paymentStatus === 'Belum Bayar') return 0;
    if (paymentStatus === 'Lunas') return totalAmount;
    const dp = Math.max(0, Math.floor(Number(dpAmount) || 0));
    return Math.min(dp, totalAmount);
  }, [paymentStatus, totalAmount, dpAmount]);

  const cashReceivedNum = useMemo(() => {
    if (paymentStatus === 'Belum Bayar') return 0;
    if (paymentMethod !== 'Tunai') return amountDueNow;
    return Math.max(0, Math.floor(Number(cashReceived) || 0));
  }, [paymentStatus, paymentMethod, amountDueNow, cashReceived]);

  const changeAmount = useMemo(() => {
    if (paymentMethod !== 'Tunai' || paymentStatus === 'Belum Bayar') return 0;
    return Math.max(0, cashReceivedNum - amountDueNow);
  }, [paymentMethod, paymentStatus, cashReceivedNum, amountDueNow]);

  const remainingAmount = Math.max(0, totalAmount - amountDueNow);

  function addServiceToCart(svc: LaundryService) {
    setCart((prev) => {
      const existingIdx = prev.findIndex((i) => i.service_id === svc.id);
      if (existingIdx >= 0) {
        const next = [...prev];
        next[existingIdx] = {
          ...next[existingIdx],
          quantity: Math.round((next[existingIdx].quantity + 1) * 100) / 100,
        };
        return next;
      }
      return [
        ...prev,
        {
          key: `${svc.id}_${Date.now()}`,
          service_id: svc.id,
          name: svc.name,
          unit: svc.unit,
          quantity: 1,
          unit_price: svc.price_integer,
          estimated_hours: svc.estimated_hours,
        },
      ];
    });
  }

  function updateCartItem(key: string, patch: Partial<CartItem>) {
    setCart((prev) => prev.map((item) => (item.key === key ? { ...item, ...patch } : item)));
  }

  function removeCartItem(key: string) {
    setCart((prev) => prev.filter((item) => item.key !== key));
  }

  function resetForm() {
    setCart([]);
    setDiscount('0');
    setExtraFee('0');
    setNotes('');
    setEstimatedHours('');
    setPaymentMethod('Tunai');
    setPaymentStatus('Lunas');
    setDpAmount('0');
    setCashReceived('');
    setNewCustomerName('');
    setNewCustomerWhatsapp('');
    setNewCustomerAddress('');
    setIdempotencyKey(generateIdempotencyKey());
  }

  async function handleSubmitTransaction(e: React.FormEvent) {
    e.preventDefault();
    if (submitting) return;

    if (customerMode === 'existing' && !selectedCustomerId) {
      onNotify('error', 'Pilih pelanggan terlebih dahulu atau tambah pelanggan baru.');
      return;
    }
    if (customerMode === 'new' && newCustomerName.trim().length < 2) {
      onNotify('error', 'Nama pelanggan baru minimal 2 karakter.');
      return;
    }
    if (cart.length === 0) {
      onNotify('error', 'Tambahkan minimal 1 layanan laundry.');
      return;
    }
    for (const item of cart) {
      if (!item.quantity || item.quantity <= 0) {
        onNotify('error', `Berat/jumlah untuk ${item.name} harus lebih dari 0.`);
        return;
      }
    }
    if (paymentStatus === 'DP' && (Number(dpAmount) <= 0 || Number(dpAmount) >= totalAmount)) {
      if (Number(dpAmount) <= 0) {
        onNotify('error', 'Nominal DP harus lebih dari Rp 0.');
        return;
      }
    }
    if (paymentStatus === 'Lunas' && paymentMethod === 'Tunai' && cashReceivedNum < totalAmount) {
      onNotify('error', 'Uang diterima kurang dari total pembayaran.');
      return;
    }
    if (paymentStatus === 'DP' && paymentMethod === 'Tunai' && cashReceivedNum < amountDueNow) {
      onNotify('error', 'Uang diterima kurang dari nominal DP.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        idempotency_key: idempotencyKey,
        customer_id: customerMode === 'existing' ? selectedCustomerId : undefined,
        new_customer:
          customerMode === 'new'
            ? {
                name: newCustomerName.trim(),
                whatsapp: newCustomerWhatsapp.trim(),
                address: newCustomerAddress.trim(),
              }
            : undefined,
        items: cart.map((item) => ({
          service_id: item.service_id,
          quantity: item.quantity,
          unit_price: item.unit_price,
        })),
        discount: discountNum,
        extra_fee: extraFeeNum,
        notes: notes.trim(),
        estimated_hours: estimatedHours ? Number(estimatedHours) : undefined,
        payment_method: paymentMethod,
        payment_status: paymentStatus,
        paid_amount: paymentStatus === 'DP' ? Math.floor(Number(dpAmount) || 0) : amountDueNow,
        cash_received: cashReceivedNum,
      };

      const detail = await apiRequest<TransactionDetail>('/api/transactions', {
        method: 'POST',
        body: JSON.stringify(payload),
      });

      // Refresh customer list in background in case a new customer was added
      apiRequest<{ customers: Customer[] }>('/api/customers/all').then((r) => setCustomers(r.customers)).catch(() => {});

      onNotify('success', `Transaksi ${detail.transaction.invoice_code} berhasil disimpan.`);
      resetForm();
      onTransactionCreated(detail);
    } catch (err) {
      onNotify('error', err instanceof Error ? err.message : 'Gagal menyimpan transaksi.');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) {
    return <div className="h-96 rounded-xl border border-slate-200 bg-white animate-pulse" />;
  }

  return (
    <form onSubmit={handleSubmitTransaction} className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      {/* Left Column: Customer & Service Catalog */}
      <div className="lg:col-span-7 space-y-6">
        {/* Customer Block */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-base font-bold text-slate-900">1. Data Pelanggan</h2>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              <button
                type="button"
                onClick={() => setCustomerMode('existing')}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  customerMode === 'existing' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                Pelanggan Terdaftar
              </button>
              <button
                type="button"
                onClick={() => setCustomerMode('new')}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                  customerMode === 'new' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                }`}
              >
                <UserPlus className="h-3.5 w-3.5" />
                <span>Pelanggan Baru</span>
              </button>
            </div>
          </div>

          {customerMode === 'existing' ? (
            <div className="space-y-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="text"
                  value={customerSearch}
                  onChange={(e) => setCustomerSearch(e.target.value)}
                  placeholder="Cari nama atau nomor WhatsApp pelanggan..."
                  className="w-full rounded-lg border border-slate-200 pl-9 pr-3.5 py-2 text-sm focus:border-sky-500 focus:outline-none focus:ring-2 focus:ring-sky-500/20"
                />
              </div>
              {filteredCustomers.length === 0 ? (
                <div className="rounded-lg border border-dashed border-slate-200 p-4 text-center">
                  <p className="text-xs text-slate-500">
                    {customers.length === 0
                      ? 'Belum ada pelanggan terdaftar. Klik "Pelanggan Baru" untuk mendaftarkan.'
                      : 'Pelanggan tidak ditemukan.'}
                  </p>
                </div>
              ) : (
                <div className="max-h-44 overflow-y-auto divide-y divide-slate-100 rounded-lg border border-slate-200">
                  {filteredCustomers.map((c) => {
                    const selected = selectedCustomerId === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => setSelectedCustomerId(c.id)}
                        className={`w-full px-3.5 py-2.5 text-left flex items-center justify-between gap-3 transition-colors ${
                          selected ? 'bg-sky-50' : 'hover:bg-slate-50'
                        }`}
                      >
                        <div className="min-w-0">
                          <p className="text-sm font-semibold text-slate-900 truncate">{c.name}</p>
                          <p className="text-xs text-slate-500 truncate">
                            {c.whatsapp || 'Tanpa WA'} {c.address ? `· ${c.address}` : ''}
                          </p>
                        </div>
                        {selected && <Check className="h-4 w-4 text-sky-600 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nama Pelanggan *</label>
                <input
                  type="text"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  placeholder="Contoh: Ibu Sari"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">Nomor WhatsApp</label>
                <input
                  type="text"
                  value={newCustomerWhatsapp}
                  onChange={(e) => setNewCustomerWhatsapp(e.target.value)}
                  placeholder="0812xxxxxxxx"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="block text-xs font-semibold text-slate-700 mb-1">Alamat Pelanggan</label>
                <input
                  type="text"
                  value={newCustomerAddress}
                  onChange={(e) => setNewCustomerAddress(e.target.value)}
                  placeholder="Alamat rumah / patokan"
                  className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
                />
              </div>
            </div>
          )}
        </section>

        {/* Service Selection Block */}
        <section className="rounded-xl border border-slate-200 bg-white p-5">
          <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
            <h2 className="text-base font-bold text-slate-900">2. Pilih Layanan Laundry</h2>
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-100 p-1">
              {['Semua', 'Laundry Kiloan', 'Laundry Satuan', 'Layanan Tambahan'].map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setCategoryFilter(cat)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    categoryFilter === cat ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {filteredServices.map((svc) => (
              <button
                key={svc.id}
                type="button"
                onClick={() => addServiceToCart(svc)}
                className="rounded-lg border border-slate-200 p-3.5 text-left hover:border-sky-400 hover:bg-sky-50/40 transition-colors flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-900 truncate">{svc.name}</p>
                  <p className="text-xs text-slate-500 mt-0.5">
                    {svc.category} · Est. {svc.estimated_hours} jam
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-sm font-bold text-sky-700 tabular-nums">{formatRupiah(svc.price_integer)}</p>
                  <p className="text-[11px] text-slate-500">per {svc.unit}</p>
                </div>
              </button>
            ))}
          </div>
        </section>
      </div>

      {/* Right Column: Order Cart, Calculations & Payment */}
      <div className="lg:col-span-5 space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-base font-bold text-slate-900">3. Rincian Pesanan &amp; Pembayaran</h2>
            <span className="text-xs font-medium text-slate-500 tabular-nums">{cart.length} item</span>
          </div>

          {/* Cart Items */}
          {cart.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-200 p-6 text-center">
              <Plus className="h-5 w-5 text-slate-400 mx-auto mb-1" />
              <p className="text-xs text-slate-500">Klik layanan di sebelah kiri untuk menambahkan ke pesanan.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {cart.map((item) => (
                <div key={item.key} className="rounded-lg border border-slate-200 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900">{item.name}</p>
                    <button
                      type="button"
                      onClick={() => removeCartItem(item.key)}
                      className="text-slate-400 hover:text-rose-600 p-1 rounded"
                      aria-label="Hapus layanan"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-2 items-end">
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">
                        Berat / Qty ({item.unit})
                      </label>
                      <input
                        type="number"
                        step="0.1"
                        min="0.1"
                        value={item.quantity}
                        onChange={(e) =>
                          updateCartItem(item.key, { quantity: Math.max(0, Number(e.target.value)) })
                        }
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 mb-1">Harga (Rp)</label>
                      <input
                        type="number"
                        min="0"
                        value={item.unit_price}
                        onChange={(e) =>
                          updateCartItem(item.key, { unit_price: Math.max(0, Math.floor(Number(e.target.value) || 0)) })
                        }
                        className="w-full rounded-md border border-slate-200 px-2.5 py-1.5 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div className="text-right pb-1.5">
                      <p className="text-[11px] text-slate-500">Subtotal</p>
                      <p className="text-sm font-bold text-slate-900 tabular-nums">
                        {formatRupiah(Math.round(item.quantity * item.unit_price))}
                      </p>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Adjustments & Notes */}
          <div className="grid grid-cols-2 gap-3 pt-2 border-t border-slate-100">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Diskon (Rp)</label>
              <input
                type="number"
                min="0"
                value={discount}
                onChange={(e) => setDiscount(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Biaya Tambahan (Rp)</label>
              <input
                type="number"
                min="0"
                value={extraFee}
                onChange={(e) => setExtraFee(e.target.value)}
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Estimasi Selesai (Jam)</label>
              <input
                type="number"
                min="1"
                value={estimatedHours}
                onChange={(e) => setEstimatedHours(e.target.value)}
                placeholder="Otomatis"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
              />
            </div>
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">Catatan Khusus</label>
              <input
                type="text"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Pisah baju putih, dll"
                className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm focus:border-sky-500 focus:outline-none"
              />
            </div>
          </div>

          {/* Summary Calculations */}
          <div className="rounded-lg bg-slate-50 border border-slate-200 p-3.5 space-y-1.5 text-sm tabular-nums">
            <div className="flex justify-between text-slate-600">
              <span>Subtotal ({formatNumber(cart.reduce((s, i) => s + i.quantity, 0))} item)</span>
              <span>{formatRupiah(subtotal)}</span>
            </div>
            {discountNum > 0 && (
              <div className="flex justify-between text-rose-600">
                <span>Diskon</span>
                <span>-{formatRupiah(discountNum)}</span>
              </div>
            )}
            {extraFeeNum > 0 && (
              <div className="flex justify-between text-slate-600">
                <span>Biaya Tambahan</span>
                <span>+{formatRupiah(extraFeeNum)}</span>
              </div>
            )}
            <div className="flex justify-between pt-2 border-t border-slate-200 text-base font-bold text-slate-900">
              <span>Total Tagihan</span>
              <span>{formatRupiah(totalAmount)}</span>
            </div>
          </div>

          {/* Payment Options */}
          <div className="space-y-3 pt-1">
            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1.5">Status Pembayaran</label>
              <div className="grid grid-cols-3 gap-1.5 rounded-lg bg-slate-100 p-1">
                {(['Lunas', 'DP', 'Belum Bayar'] as PaymentStatus[]).map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => {
                      setPaymentStatus(st);
                      if (st === 'Lunas' && !cashReceived) {
                        setCashReceived(String(totalAmount));
                      }
                    }}
                    className={`rounded-md py-1.5 text-xs font-semibold transition-colors ${
                      paymentStatus === st ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'
                    }`}
                  >
                    {st}
                  </button>
                ))}
              </div>
            </div>

            {paymentStatus !== 'Belum Bayar' && (
              <>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1.5">Metode Pembayaran</label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5">
                    {(['Tunai', 'Transfer Bank', 'QRIS', 'Lainnya'] as PaymentMethod[]).map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setPaymentMethod(method)}
                        className={`rounded-lg border px-2 py-2 text-xs font-medium transition-colors ${
                          paymentMethod === method
                            ? 'border-sky-600 bg-sky-50 text-sky-800 font-semibold'
                            : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        {method}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  {paymentStatus === 'DP' && (
                    <div>
                      <label className="block text-xs font-semibold text-slate-700 mb-1">Nominal DP (Rp)</label>
                      <input
                        type="number"
                        min="1"
                        max={totalAmount}
                        value={dpAmount}
                        onChange={(e) => setDpAmount(e.target.value)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                  )}

                  {paymentMethod === 'Tunai' && (
                    <div className={paymentStatus === 'Lunas' ? 'sm:col-span-2' : ''}>
                      <div className="flex items-center justify-between mb-1">
                        <label className="text-xs font-semibold text-slate-700">Uang Tunai Diterima (Rp)</label>
                        <button
                          type="button"
                          onClick={() => setCashReceived(String(amountDueNow))}
                          className="text-[11px] font-semibold text-sky-700 hover:text-sky-800"
                        >
                          Uang Pas
                        </button>
                      </div>
                      <input
                        type="number"
                        min="0"
                        value={cashReceived}
                        onChange={(e) => setCashReceived(e.target.value)}
                        placeholder={String(amountDueNow)}
                        className="w-full rounded-lg border border-slate-200 px-3 py-2 text-sm tabular-nums focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                  )}
                </div>

                <div className="rounded-lg border border-sky-200 bg-sky-50/70 px-3.5 py-2.5 flex items-center justify-between text-xs tabular-nums">
                  <div>
                    <span className="text-slate-600">Kembalian: </span>
                    <span className="font-bold text-slate-900">{formatRupiah(changeAmount)}</span>
                  </div>
                  <div>
                    <span className="text-slate-600">Sisa Tagihan: </span>
                    <span className="font-bold text-slate-900">{formatRupiah(remainingAmount)}</span>
                  </div>
                </div>
              </>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || cart.length === 0}
            className="w-full rounded-lg bg-slate-900 px-4 py-3 text-sm font-semibold text-white hover:bg-slate-800 disabled:opacity-50 transition-colors"
          >
            {submitting ? 'Menyimpan Transaksi...' : 'Simpan Transaksi & Buat Invoice'}
          </button>
        </section>
      </div>
    </form>
  );
}
