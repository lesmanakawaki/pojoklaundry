import type { OrderStatus, PaymentStatus } from '../types/index.ts';

export function OrderStatusLabel({ status }: { status: OrderStatus | string }) {
  const styles: Record<string, string> = {
    Menunggu: 'bg-slate-100 text-slate-700 border-slate-200',
    Diproses: 'bg-sky-50 text-sky-700 border-sky-200',
    Dicuci: 'bg-blue-50 text-blue-700 border-blue-200',
    Dikeringkan: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    Disetrika: 'bg-amber-50 text-amber-800 border-amber-200',
    'Siap Diambil': 'bg-emerald-50 text-emerald-700 border-emerald-200',
    'Sudah Diambil': 'bg-teal-50 text-teal-800 border-teal-200',
    Dibatalkan: 'bg-rose-50 text-rose-700 border-rose-200',
  };

  const cls = styles[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>
      {status}
    </span>
  );
}

export function PaymentStatusLabel({ status }: { status: PaymentStatus | string }) {
  const styles: Record<string, string> = {
    Lunas: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    DP: 'bg-amber-50 text-amber-800 border-amber-200',
    'Belum Bayar': 'bg-rose-50 text-rose-700 border-rose-200',
  };

  const cls = styles[status] || 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <span className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-medium whitespace-nowrap ${cls}`}>
      {status}
    </span>
  );
}
