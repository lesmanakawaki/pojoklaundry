import { useEffect, useState } from 'react';
import { Download, MessageCircle, Printer, RotateCcw, X } from 'lucide-react';
import { exportInvoicePdf } from '../lib/export.ts';
import { triggerPrintWithBodyClass } from '../lib/print.ts';
import {
  buildWhatsappInvoiceLink,
  formatDateTime,
  formatNumber,
  formatRupiah,
} from '../lib/format.ts';
import type { BusinessSettings, PaperSize, TransactionDetail } from '../types/index.ts';

interface InvoiceModalProps {
  open: boolean;
  detail: TransactionDetail | null;
  settings: BusinessSettings;
  onClose: () => void;
  onNotify?: (type: 'success' | 'error' | 'info', message: string) => void;
}

const DEFAULT_LOGO = '/src/assets/images/logo_pojok_laundry_1797399918790.jpg';

export function InvoiceModal({ open, detail, settings, onClose, onNotify }: InvoiceModalProps) {
  const [paperSize, setPaperSize] = useState<PaperSize>(settings.default_paper_size || '80mm');
  const [logoFailed, setLogoFailed] = useState(false);
  const [previewBlockedNotice, setPreviewBlockedNotice] = useState(false);

  useEffect(() => {
    setPaperSize(settings.default_paper_size || '80mm');
  }, [settings.default_paper_size]);

  useEffect(() => {
    const cleanup = () => {
      document.body.classList.remove('printing-invoice');
    };
    window.addEventListener('afterprint', cleanup);
    return () => {
      window.removeEventListener('afterprint', cleanup);
      cleanup();
    };
  }, []);

  if (!open || !detail) return null;

  const { transaction: tx, items, payments } = detail;
  const logoSrc = settings.logo_path || DEFAULT_LOGO;

  function handlePrint() {
    setPreviewBlockedNotice(false);
    triggerPrintWithBodyClass('printing-invoice', () => {
      setPreviewBlockedNotice(true);
      if (detail) {
        exportInvoicePdf(detail, settings, paperSize);
      }
      onNotify?.(
        'info',
        'Dialog cetak diblokir oleh frame pratinjau. Invoice PDF otomatis diunduh untuk dicetak, atau buka web di tab browser baru.'
      );
    });
  }

  function handleDownloadPdf() {
    if (!detail) return;
    exportInvoicePdf(detail, settings, paperSize);
  }

  const waUrl = tx.customer_whatsapp_snapshot
    ? buildWhatsappInvoiceLink({
        phone: tx.customer_whatsapp_snapshot,
        businessName: settings.business_name,
        invoiceCode: tx.invoice_code,
        customerName: tx.customer_name_snapshot,
        totalAmount: tx.total_amount,
        paidAmount: tx.paid_amount,
        remainingAmount: tx.remaining_amount,
        paymentStatus: tx.payment_status,
        orderStatus: tx.order_status,
        estimatedCompletion: tx.estimated_completion_date,
      })
    : null;

  const previewWidthClass =
    paperSize === '58mm'
      ? 'max-w-[260px] text-[11px]'
      : paperSize === '80mm'
        ? 'max-w-[340px] text-xs'
        : 'max-w-[580px] text-sm';

  return (
    <div className="invoice-print-portal fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-3 sm:p-6 overflow-y-auto">
      <div className="invoice-print-shell w-full max-w-3xl rounded-xl border border-slate-200 bg-slate-100 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">
        {/* Modal Chrome Toolbar (hidden on print) */}
        <div className="invoice-print-chrome bg-white border-b border-slate-200 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="text-sm font-bold text-slate-900">Preview Invoice</span>
            <div className="flex items-center gap-1 rounded-lg bg-slate-100 p-1">
              {(['58mm', '80mm', 'A5'] as PaperSize[]).map((size) => (
                <button
                  key={size}
                  type="button"
                  onClick={() => setPaperSize(size)}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                    paperSize === size
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {size === 'A5' ? 'Kertas A5' : `Thermal ${size}`}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {waUrl && (
              <a
                href={waUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-1.5 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 whitespace-nowrap"
              >
                <MessageCircle className="h-3.5 w-3.5" />
                <span>WhatsApp</span>
              </a>
            )}
            <button
              type="button"
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Download PDF</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
            >
              <Printer className="h-3.5 w-3.5" />
              <span>Cetak Invoice</span>
            </button>
            <button
              type="button"
              onClick={handlePrint}
              className="inline-flex items-center gap-1.5 rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-sky-700 whitespace-nowrap"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              <span>Cetak Ulang</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
              aria-label="Tutup"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Preview Sandbox Notice */}
        {previewBlockedNotice && (
          <div className="invoice-print-chrome bg-amber-50 border-b border-amber-200 px-4 py-2.5 text-xs text-amber-900">
            Browser membatasi dialog cetak langsung di dalam panel pratinjau. File <strong>PDF invoice</strong> sudah diunduh otomatis untuk dicetak, atau buka aplikasi di tab browser terpisah untuk cetak langsung.
          </div>
        )}

        {/* Printable Paper Area */}
        <div className="invoice-print-scroll flex-1 overflow-y-auto p-4 sm:p-6">
          <div
            data-paper={paperSize}
            className={`invoice-paper mx-auto bg-white border border-slate-200 shadow-sm p-5 text-slate-900 ${previewWidthClass}`}
          >
            {/* Header Brand */}
            <div className={paperSize === 'A5' ? 'flex items-start justify-between gap-4 border-b border-slate-200 pb-4' : 'text-center border-b border-dashed border-slate-300 pb-3'}>
              <div className={paperSize === 'A5' ? 'flex items-center gap-3' : 'flex flex-col items-center'}>
                {!logoFailed && (
                  <img
                    src={logoSrc}
                    alt={settings.business_name}
                    referrerPolicy="no-referrer"
                    onError={() => setLogoFailed(true)}
                    className={paperSize === 'A5' ? 'h-12 w-12 rounded-lg object-cover border border-slate-200' : 'h-10 w-10 rounded-lg object-cover mb-1.5'}
                  />
                )}
                <div>
                  <h2 className="font-bold text-slate-900 leading-tight">{settings.business_name}</h2>
                  <p className="text-[0.88em] text-slate-600">{settings.tagline || 'Bersih, Wangi, Harga Bersahabat'}</p>
                  <p className="text-[0.82em] text-slate-500 mt-0.5">{settings.address}</p>
                  {settings.whatsapp && <p className="text-[0.82em] text-slate-500">WA: {settings.whatsapp}</p>}
                </div>
              </div>

              {paperSize === 'A5' && (
                <div className="text-right shrink-0">
                  <p className="text-xs font-bold uppercase tracking-wider text-sky-700">Nota / Invoice</p>
                  <p className="font-mono font-bold text-slate-900 mt-0.5 tabular-nums">{tx.invoice_code}</p>
                  <p className="text-xs text-slate-500 mt-0.5">{tx.payment_status} · {tx.order_status}</p>
                </div>
              )}
            </div>

            {/* Transaction & Customer Meta */}
            <div className={`py-3 border-b border-dashed border-slate-300 space-y-1 ${paperSize === 'A5' ? 'grid grid-cols-2 gap-x-6 gap-y-1 space-y-0' : ''}`}>
              {paperSize !== 'A5' && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">No. Invoice</span>
                  <span className="font-mono font-semibold tabular-nums">{tx.invoice_code}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Tanggal Masuk</span>
                <span className="tabular-nums text-right">{formatDateTime(tx.entry_date)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Pelanggan</span>
                <span className="font-semibold text-right">{tx.customer_name_snapshot}</span>
              </div>
              {tx.customer_whatsapp_snapshot && (
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">WhatsApp</span>
                  <span className="tabular-nums text-right">{tx.customer_whatsapp_snapshot}</span>
                </div>
              )}
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Est. Selesai</span>
                <span className="tabular-nums text-right font-medium">{formatDateTime(tx.estimated_completion_date)}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-slate-500">Status Cucian</span>
                <span className="font-medium text-right">{tx.order_status}</span>
              </div>
            </div>

            {/* Line Items */}
            <div className="py-3 border-b border-dashed border-slate-300">
              {paperSize === 'A5' ? (
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500 text-xs">
                      <th className="py-1.5 font-semibold">Layanan</th>
                      <th className="py-1.5 font-semibold text-right">Berat / Qty</th>
                      <th className="py-1.5 font-semibold text-right">Harga Satuan</th>
                      <th className="py-1.5 font-semibold text-right">Subtotal</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((item) => (
                      <tr key={item.id} className="border-b border-slate-100">
                        <td className="py-2 font-medium">{item.service_name_snapshot}</td>
                        <td className="py-2 text-right tabular-nums">
                          {formatNumber(item.quantity)} {item.unit_snapshot}
                        </td>
                        <td className="py-2 text-right tabular-nums">{formatRupiah(item.unit_price)}</td>
                        <td className="py-2 text-right font-semibold tabular-nums">{formatRupiah(item.line_total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className="space-y-2">
                  {items.map((item) => (
                    <div key={item.id}>
                      <p className="font-semibold text-slate-900">{item.service_name_snapshot}</p>
                      <div className="flex justify-between text-slate-600 tabular-nums">
                        <span>
                          {formatNumber(item.quantity)} {item.unit_snapshot} x {formatRupiah(item.unit_price)}
                        </span>
                        <span className="font-semibold text-slate-900">{formatRupiah(item.line_total)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Totals & Payment Summary */}
            <div className="py-3 space-y-1 border-b border-dashed border-slate-300 tabular-nums">
              <div className="flex justify-between">
                <span className="text-slate-600">Subtotal</span>
                <span>{formatRupiah(tx.subtotal)}</span>
              </div>
              {tx.discount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Diskon</span>
                  <span>-{formatRupiah(tx.discount)}</span>
                </div>
              )}
              {tx.extra_fee > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Biaya Tambahan</span>
                  <span>{formatRupiah(tx.extra_fee)}</span>
                </div>
              )}
              <div className="flex justify-between pt-1 border-t border-slate-200 font-bold text-[1.08em]">
                <span>Total Pembayaran</span>
                <span>{formatRupiah(tx.total_amount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Jumlah Diterima</span>
                <span className="font-medium">{formatRupiah(tx.paid_amount)}</span>
              </div>
              {tx.change_amount > 0 && (
                <div className="flex justify-between">
                  <span className="text-slate-600">Kembalian</span>
                  <span>{formatRupiah(tx.change_amount)}</span>
                </div>
              )}
              <div className="flex justify-between font-semibold">
                <span>Sisa Pembayaran</span>
                <span>{formatRupiah(tx.remaining_amount)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-600">Status Pembayaran</span>
                <span className="font-bold">{tx.payment_status}</span>
              </div>
              {payments.length > 0 && (
                <div className="pt-1 text-[0.85em] text-slate-500">
                  Metode: {payments.map((p) => `${p.payment_method} (${formatRupiah(p.amount)})`).join(', ')}
                </div>
              )}
            </div>

            {/* Notes & Footer */}
            {tx.notes && (
              <div className="py-2 border-b border-dashed border-slate-300 text-[0.9em]">
                <span className="font-semibold">Catatan: </span>
                <span className="text-slate-700">{tx.notes}</span>
              </div>
            )}

            <div className="pt-3 text-center space-y-1">
              <p className="font-semibold text-slate-900">{settings.business_name}</p>
              <p className="text-[0.88em] text-slate-600">{settings.tagline || 'Bersih, Wangi, Harga Bersahabat'}</p>
              <p className="text-[0.82em] text-slate-500">{settings.invoice_footer_note}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
