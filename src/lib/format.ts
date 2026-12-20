export function formatRupiah(amount: number | null | undefined): string {
  const val = Number(amount || 0);
  return new Intl.NumberFormat('id-ID', {
    style: 'currency',
    currency: 'IDR',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(val);
}

export function formatNumber(value: number | null | undefined): string {
  return new Intl.NumberFormat('id-ID', {
    maximumFractionDigits: 2,
  }).format(Number(value || 0));
}

export function formatDateShort(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  const normalized = dateStr.includes(' ') && !dateStr.includes('T') ? dateStr.replace(' ', 'T') : dateStr;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

export function formatDateTime(dateStr: string | null | undefined): string {
  if (!dateStr) return '-';
  const normalized = dateStr.includes(' ') && !dateStr.includes('T') ? dateStr.replace(' ', 'T') : dateStr;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return dateStr;
  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function formatWhatsappNumber(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (!digits) return '';
  if (digits.startsWith('0')) return `62${digits.slice(1)}`;
  if (digits.startsWith('62')) return digits;
  return `62${digits}`;
}

export function buildWhatsappInvoiceLink(params: {
  phone: string;
  businessName: string;
  invoiceCode: string;
  customerName: string;
  totalAmount: number;
  paidAmount: number;
  remainingAmount: number;
  paymentStatus: string;
  orderStatus: string;
  estimatedCompletion: string;
}): string | null {
  const normalized = formatWhatsappNumber(params.phone);
  if (!normalized || normalized.length < 9) return null;

  const lines = [
    `Halo Kak *${params.customerName}*, berikut nota cucian dari *${params.businessName}*:`,
    ``,
    `No. Invoice: *${params.invoiceCode}*`,
    `Status Cucian: ${params.orderStatus}`,
    `Total Tagihan: ${formatRupiah(params.totalAmount)}`,
    `Sudah Dibayar: ${formatRupiah(params.paidAmount)}`,
    `Sisa Tagihan: *${formatRupiah(params.remainingAmount)}* (${params.paymentStatus})`,
    `Estimasi Selesai: ${formatDateTime(params.estimatedCompletion)}`,
    ``,
    `Terima kasih telah menggunakan jasa ${params.businessName}.`,
  ];

  return `https://wa.me/${normalized}?text=${encodeURIComponent(lines.join('\n'))}`;
}

export function todayYMD(): string {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
