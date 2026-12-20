import jsPDF from 'jspdf';
import autoTable from 'jspdf-autotable';
import writeXlsxFile from 'write-excel-file/browser';
import type { BusinessSettings, PaperSize, ReportData, TransactionDetail } from '../types/index.ts';
import { formatDateShort, formatDateTime, formatNumber, formatRupiah } from './format.ts';

function savePdfDocument(doc: jsPDF, filename: string): void {
  if (typeof window.AndroidPrint?.saveFileBase64 === 'function') {
    const dataUri = doc.output('datauristring');
    const base64 = dataUri.includes(',') ? dataUri.split(',')[1] : dataUri;
    window.AndroidPrint.saveFileBase64(base64, filename, 'application/pdf');
    return;
  }
  doc.save(filename);
}

function arrayBufferToBase64(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunkSize = 0x4000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function exportInvoicePdf(
  detail: TransactionDetail,
  settings: BusinessSettings,
  paperSize: PaperSize
): void {
  const { transaction: tx, items, payments } = detail;

  if (paperSize === '58mm' || paperSize === '80mm') {
    const widthMm = paperSize === '58mm' ? 58 : 80;
    const margin = 4;
    const contentWidth = widthMm - margin * 2;
    const estHeight = Math.max(150, 115 + items.length * 10 + payments.length * 8);

    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [widthMm, estHeight],
    });

    let y = 7;
    const centerX = widthMm / 2;

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(paperSize === '58mm' ? 9 : 11);
    doc.text(settings.business_name, centerX, y, { align: 'center' });
    y += 4;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(paperSize === '58mm' ? 6.5 : 7.5);
    doc.text(settings.tagline || 'Bersih, Wangi, Harga Bersahabat', centerX, y, { align: 'center' });
    y += 3.5;

    const addrLines = doc.splitTextToSize(settings.address || '', contentWidth);
    doc.text(addrLines, centerX, y, { align: 'center' });
    y += addrLines.length * 3.2;

    if (settings.whatsapp) {
      doc.text(`WA: ${settings.whatsapp}`, centerX, y, { align: 'center' });
      y += 3.5;
    }

    doc.setLineDashPattern([1, 1], 0);
    doc.line(margin, y, widthMm - margin, y);
    y += 4;

    doc.setFontSize(paperSize === '58mm' ? 6.8 : 7.8);
    doc.text(`No: ${tx.invoice_code}`, margin, y);
    y += 3.5;
    doc.text(`Tgl: ${formatDateTime(tx.entry_date)}`, margin, y);
    y += 3.5;
    doc.text(`Plg: ${tx.customer_name_snapshot}`, margin, y);
    y += 3.5;
    if (tx.customer_whatsapp_snapshot) {
      doc.text(`WA Plg: ${tx.customer_whatsapp_snapshot}`, margin, y);
      y += 3.5;
    }
    doc.text(`Est. Selesai: ${formatDateTime(tx.estimated_completion_date)}`, margin, y);
    y += 3.5;

    doc.line(margin, y, widthMm - margin, y);
    y += 4;

    for (const item of items) {
      doc.setFont('helvetica', 'bold');
      const nameLines = doc.splitTextToSize(item.service_name_snapshot, contentWidth);
      doc.text(nameLines, margin, y);
      y += nameLines.length * 3.3;

      doc.setFont('helvetica', 'normal');
      const qtyLine = `${formatNumber(item.quantity)} ${item.unit_snapshot} x ${formatRupiah(item.unit_price)}`;
      doc.text(qtyLine, margin, y);
      doc.text(formatRupiah(item.line_total), widthMm - margin, y, { align: 'right' });
      y += 4;
    }

    doc.line(margin, y, widthMm - margin, y);
    y += 4;

    const drawPair = (label: string, val: string, bold = false) => {
      doc.setFont('helvetica', bold ? 'bold' : 'normal');
      doc.text(label, margin, y);
      doc.text(val, widthMm - margin, y, { align: 'right' });
      y += 3.8;
    };

    drawPair('Subtotal', formatRupiah(tx.subtotal));
    if (tx.discount > 0) drawPair('Diskon', `-${formatRupiah(tx.discount)}`);
    if (tx.extra_fee > 0) drawPair('Biaya Tambahan', formatRupiah(tx.extra_fee));
    drawPair('TOTAL', formatRupiah(tx.total_amount), true);
    drawPair('Dibayar', formatRupiah(tx.paid_amount));
    if (tx.change_amount > 0) drawPair('Kembalian', formatRupiah(tx.change_amount));
    drawPair('Sisa Tagihan', formatRupiah(tx.remaining_amount), true);
    drawPair('Status Bayar', tx.payment_status, true);

    if (tx.notes) {
      y += 1.5;
      doc.setFont('helvetica', 'italic');
      const noteLines = doc.splitTextToSize(`Catatan: ${tx.notes}`, contentWidth);
      doc.text(noteLines, margin, y);
      y += noteLines.length * 3.3;
    }

    y += 2;
    doc.line(margin, y, widthMm - margin, y);
    y += 4;
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(paperSize === '58mm' ? 6.2 : 7);
    const footerLines = doc.splitTextToSize(
      settings.invoice_footer_note || 'Terima kasih atas kepercayaan Anda.',
      contentWidth
    );
    doc.text(footerLines, centerX, y, { align: 'center' });

    savePdfDocument(doc, `${tx.invoice_code}-${paperSize}.pdf`);
    return;
  }

  // A5 PDF (148 x 210 mm)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a5',
  });

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text(settings.business_name, 12, 15);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(71, 85, 105);
  doc.text(settings.tagline || 'Bersih, Wangi, Harga Bersahabat', 12, 20);
  doc.text(`${settings.address} | WA: ${settings.whatsapp}`, 12, 25);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(14, 165, 233);
  doc.text('INVOICE LAUNDRY', 136, 15, { align: 'right' });
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(tx.invoice_code, 136, 20.5, { align: 'right' });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.text(`Status: ${tx.payment_status} · ${tx.order_status}`, 136, 25, { align: 'right' });

  doc.setDrawColor(203, 213, 225);
  doc.line(12, 29, 136, 29);

  doc.setFontSize(8.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`Pelanggan: ${tx.customer_name_snapshot}`, 12, 35);
  doc.text(`No. WA: ${tx.customer_whatsapp_snapshot || '-'}`, 12, 40);
  doc.text(`Tanggal Masuk: ${formatDateTime(tx.entry_date)}`, 136, 35, { align: 'right' });
  doc.text(`Est. Selesai: ${formatDateTime(tx.estimated_completion_date)}`, 136, 40, { align: 'right' });

  autoTable(doc, {
    startY: 46,
    margin: { left: 12, right: 12 },
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 8 },
    bodyStyles: { fontSize: 8, textColor: [15, 23, 42] },
    head: [['Layanan', 'Qty', 'Harga Satuan', 'Subtotal']],
    body: items.map((item) => [
      item.service_name_snapshot,
      `${formatNumber(item.quantity)} ${item.unit_snapshot}`,
      formatRupiah(item.unit_price),
      formatRupiah(item.line_total),
    ]),
    columnStyles: {
      1: { halign: 'right' },
      2: { halign: 'right' },
      3: { halign: 'right' },
    },
  });

  const finalY = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 6;
  let y = finalY;
  const drawSummary = (label: string, value: string, bold = false) => {
    doc.setFont('helvetica', bold ? 'bold' : 'normal');
    doc.setFontSize(bold ? 9.5 : 8.5);
    doc.text(label, 86, y);
    doc.text(value, 136, y, { align: 'right' });
    y += 5;
  };

  drawSummary('Subtotal', formatRupiah(tx.subtotal));
  if (tx.discount > 0) drawSummary('Diskon', `-${formatRupiah(tx.discount)}`);
  if (tx.extra_fee > 0) drawSummary('Biaya Tambahan', formatRupiah(tx.extra_fee));
  drawSummary('Total Pembayaran', formatRupiah(tx.total_amount), true);
  drawSummary('Uang Diterima', formatRupiah(tx.paid_amount));
  if (tx.change_amount > 0) drawSummary('Kembalian', formatRupiah(tx.change_amount));
  drawSummary('Sisa Tagihan', formatRupiah(tx.remaining_amount), true);

  if (tx.notes) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.text(`Catatan: ${tx.notes}`, 12, finalY + 4, { maxWidth: 68 });
  }

  doc.setFontSize(7.5);
  doc.setTextColor(100, 116, 139);
  doc.text(
    `${settings.business_name} — ${settings.tagline} | ${settings.invoice_footer_note}`,
    74,
    198,
    { align: 'center', maxWidth: 124 }
  );

  savePdfDocument(doc, `${tx.invoice_code}-A5.pdf`);
}

export async function exportReportXlsx(report: ReportData, settings: BusinessSettings): Promise<void> {
  const summarySheetData = [
    [{ value: 'Laporan Keuangan', fontWeight: 'bold' as const }, { value: settings.business_name }],
    [{ value: 'Periode', fontWeight: 'bold' as const }, { value: `${report.range.from} s/d ${report.range.to}` }],
    [],
    [{ value: 'Metrik Keuangan', fontWeight: 'bold' as const }, { value: 'Nilai (IDR)', fontWeight: 'bold' as const }],
    [{ value: 'Nilai Order Kotor (Total Transaksi Masuk)' }, { value: report.summary.gross_order_value, type: Number }],
    [{ value: 'Pembayaran Aktual Diterima (Pendapatan)' }, { value: report.summary.actual_revenue, type: Number }],
    [{ value: 'Total Pembayaran Lunas' }, { value: report.summary.total_lunas_payments, type: Number }],
    [{ value: 'Total Pembayaran DP / Sebagian' }, { value: report.summary.total_dp_payments, type: Number }],
    [{ value: 'Total Pengeluaran Operasional' }, { value: report.summary.total_expenses, type: Number }],
    [{ value: 'Pendapatan Bersih (Aktual - Pengeluaran)' }, { value: report.summary.net_income, type: Number }],
    [{ value: 'Total Piutang Belum Terbayar' }, { value: report.summary.total_receivables, type: Number }],
    [{ value: 'Total Transaksi Masuk' }, { value: report.summary.total_transactions, type: Number }],
  ];

  const ledgerSheetData = [
    [
      { value: 'No. Invoice', fontWeight: 'bold' as const },
      { value: 'Tanggal Masuk', fontWeight: 'bold' as const },
      { value: 'Pelanggan', fontWeight: 'bold' as const },
      { value: 'Nilai Order', fontWeight: 'bold' as const },
      { value: 'Dibayar Aktual', fontWeight: 'bold' as const },
      { value: 'Sisa Piutang', fontWeight: 'bold' as const },
      { value: 'Status Bayar', fontWeight: 'bold' as const },
      { value: 'Status Cucian', fontWeight: 'bold' as const },
    ],
    ...report.transactions_ledger.map((t) => [
      { value: t.invoice_code },
      { value: formatDateTime(t.entry_date) },
      { value: t.customer_name_snapshot },
      { value: t.total_amount, type: Number },
      { value: t.paid_amount, type: Number },
      { value: t.remaining_amount, type: Number },
      { value: t.payment_status },
      { value: t.order_status },
    ]),
  ];

  const servicesSheetData = [
    [
      { value: 'Layanan', fontWeight: 'bold' as const },
      { value: 'Kategori', fontWeight: 'bold' as const },
      { value: 'Jumlah Order', fontWeight: 'bold' as const },
      { value: 'Total Qty', fontWeight: 'bold' as const },
      { value: 'Satuan', fontWeight: 'bold' as const },
      { value: 'Total Nilai', fontWeight: 'bold' as const },
    ],
    ...report.top_services.map((s) => [
      { value: s.service_name },
      { value: s.category },
      { value: s.order_count, type: Number },
      { value: s.total_quantity, type: Number },
      { value: s.unit },
      { value: s.total_value, type: Number },
    ]),
  ];

  const expensesSheetData = [
    [
      { value: 'Kategori', fontWeight: 'bold' as const },
      { value: 'Jumlah Item', fontWeight: 'bold' as const },
      { value: 'Total Pengeluaran', fontWeight: 'bold' as const },
    ],
    ...report.expense_by_category.map((e) => [
      { value: e.category },
      { value: e.item_count, type: Number },
      { value: e.total_amount, type: Number },
    ]),
  ];

  const xlsxFilename = `laporan-keuangan-${report.range.from}-${report.range.to}.xlsx`;
  const xlsxTask = writeXlsxFile([
    { sheet: 'Ringkasan', data: summarySheetData },
    { sheet: 'Transaksi', data: ledgerSheetData },
    { sheet: 'Layanan Terlaris', data: servicesSheetData },
    { sheet: 'Pengeluaran', data: expensesSheetData },
  ]);

  if (typeof window.AndroidPrint?.saveFileBase64 === 'function') {
    const buffer = await xlsxTask.toArrayBuffer();
    window.AndroidPrint.saveFileBase64(
      arrayBufferToBase64(buffer),
      xlsxFilename,
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    return;
  }

  await xlsxTask.toFile(xlsxFilename);
}

export function exportReportCsv(report: ReportData): void {
  const headers = [
    'No Invoice',
    'Tanggal Masuk',
    'Pelanggan',
    'Nilai Order',
    'Dibayar Aktual',
    'Sisa Piutang',
    'Status Bayar',
    'Status Cucian',
  ];
  const escapeCsv = (v: string | number) => {
    const str = String(v ?? '');
    if (str.includes(',') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const lines = [
    headers.join(','),
    ...report.transactions_ledger.map((t) =>
      [
        t.invoice_code,
        t.entry_date,
        t.customer_name_snapshot,
        t.total_amount,
        t.paid_amount,
        t.remaining_amount,
        t.payment_status,
        t.order_status,
      ]
        .map(escapeCsv)
        .join(',')
    ),
  ];

  const csvFilename = `laporan-transaksi-${report.range.from}-${report.range.to}.csv`;
  const csvContent = '\uFEFF' + lines.join('\n');
  if (typeof window.AndroidPrint?.saveFileBase64 === 'function') {
    const bytes = new TextEncoder().encode(csvContent);
    window.AndroidPrint.saveFileBase64(arrayBufferToBase64(bytes.buffer), csvFilename, 'text/csv');
    return;
  }

  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = csvFilename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function exportReportPdf(report: ReportData, settings: BusinessSettings): void {
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(15);
  doc.setTextColor(15, 23, 42);
  doc.text(`Laporan Keuangan — ${settings.business_name}`, 14, 16);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(71, 85, 105);
  doc.text(
    `Periode: ${formatDateShort(report.range.from)} s/d ${formatDateShort(report.range.to)}`,
    14,
    22
  );

  autoTable(doc, {
    startY: 28,
    headStyles: { fillColor: [15, 23, 42], textColor: 255, fontSize: 9 },
    bodyStyles: { fontSize: 9 },
    head: [['Ringkasan Keuangan', 'Nilai']],
    body: [
      ['Nilai Order Kotor (Total Tagihan Masuk)', formatRupiah(report.summary.gross_order_value)],
      ['Pendapatan Aktual (Pembayaran Diterima)', formatRupiah(report.summary.actual_revenue)],
      ['Total Pengeluaran Operasional', formatRupiah(report.summary.total_expenses)],
      ['Pendapatan Bersih (Aktual - Pengeluaran)', formatRupiah(report.summary.net_income)],
      ['Total Piutang Aktif (Belum Lunas)', formatRupiah(report.summary.total_receivables)],
      ['Pembayaran Lunas / DP', `${formatRupiah(report.summary.total_lunas_payments)} / ${formatRupiah(report.summary.total_dp_payments)}`],
      ['Jumlah Transaksi Masuk', `${report.summary.total_transactions} order`],
    ],
  });

  const yAfterSummary = (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY + 8;

  if (report.transactions_ledger.length > 0) {
    autoTable(doc, {
      startY: yAfterSummary,
      headStyles: { fillColor: [14, 165, 233], textColor: 255, fontSize: 8 },
      bodyStyles: { fontSize: 8 },
      head: [['Invoice', 'Tanggal', 'Pelanggan', 'Total Order', 'Dibayar', 'Piutang', 'Status']],
      body: report.transactions_ledger.slice(0, 50).map((t) => [
        t.invoice_code,
        formatDateShort(t.entry_date),
        t.customer_name_snapshot,
        formatRupiah(t.total_amount),
        formatRupiah(t.paid_amount),
        formatRupiah(t.remaining_amount),
        t.payment_status,
      ]),
    });
  }

  savePdfDocument(doc, `laporan-keuangan-${report.range.from}-${report.range.to}.pdf`);
}
