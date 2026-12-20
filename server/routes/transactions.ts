import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { type AuthenticatedRequest, requireAdmin, requireAuth } from '../middleware/auth.ts';
import {
  cleanString,
  isValidDateYMD,
  normalizeWhatsapp,
  parsePositiveInt,
  parsePositiveNumber,
} from '../utils/validation.ts';

const router = Router();
router.use(requireAuth);

const VALID_ORDER_STATUSES = [
  'Menunggu',
  'Diproses',
  'Dicuci',
  'Dikeringkan',
  'Disetrika',
  'Siap Diambil',
  'Sudah Diambil',
  'Dibatalkan',
] as const;

const VALID_PAYMENT_METHODS = new Set(['Tunai', 'Transfer Bank', 'QRIS', 'Lainnya']);

function formatLocalDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

function getTransactionDetailById(id: number) {
  const db = getDb();
  const transaction = db
    .prepare(
      `SELECT t.*, u.full_name AS created_by_name
       FROM transactions t
       LEFT JOIN users u ON u.id = t.created_by
       WHERE t.id = ?`
    )
    .get(id);

  if (!transaction) return null;

  const items = db
    .prepare('SELECT * FROM transaction_items WHERE transaction_id = ? ORDER BY id ASC')
    .all(id);

  const payments = db
    .prepare(
      `SELECT p.*, u.full_name AS created_by_name
       FROM payments p
       LEFT JOIN users u ON u.id = p.created_by
       WHERE p.transaction_id = ?
       ORDER BY p.id ASC`
    )
    .all(id);

  const status_history = db
    .prepare(
      `SELECT h.*, u.full_name AS changed_by_name
       FROM order_status_history h
       LEFT JOIN users u ON u.id = h.changed_by
       WHERE h.transaction_id = ?
       ORDER BY h.id ASC`
    )
    .all(id);

  return {
    transaction,
    items,
    payments,
    status_history,
  };
}

router.get('/', (req, res) => {
  const db = getDb();
  const search = cleanString(req.query.search, 100);
  const orderStatus = cleanString(req.query.order_status, 40);
  const paymentStatus = cleanString(req.query.payment_status, 40);
  const dateFrom = cleanString(req.query.date_from, 20);
  const dateTo = cleanString(req.query.date_to, 20);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
  const offset = (page - 1) * limit;

  const whereClauses: string[] = ['1=1'];
  const params: Array<string | number> = [];

  if (search) {
    whereClauses.push('(t.invoice_code LIKE ? OR t.customer_name_snapshot LIKE ? OR t.customer_whatsapp_snapshot LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like);
  }
  if (orderStatus && (VALID_ORDER_STATUSES as readonly string[]).includes(orderStatus)) {
    whereClauses.push('t.order_status = ?');
    params.push(orderStatus);
  }
  if (paymentStatus && ['Belum Bayar', 'DP', 'Lunas'].includes(paymentStatus)) {
    whereClauses.push('t.payment_status = ?');
    params.push(paymentStatus);
  }
  if (dateFrom && isValidDateYMD(dateFrom)) {
    whereClauses.push('date(t.entry_date) >= ?');
    params.push(dateFrom);
  }
  if (dateTo && isValidDateYMD(dateTo)) {
    whereClauses.push('date(t.entry_date) <= ?');
    params.push(dateTo);
  }

  const whereSql = whereClauses.join(' AND ');
  const countRow = db
    .prepare(`SELECT COUNT(*) AS total FROM transactions t WHERE ${whereSql}`)
    .get(...params) as { total: number };

  const rows = db
    .prepare(
      `SELECT t.*,
              (SELECT GROUP_CONCAT(ti.service_name_snapshot || ' (' || ti.quantity || ' ' || ti.unit_snapshot || ')', ', ')
               FROM transaction_items ti WHERE ti.transaction_id = t.id) AS items_summary
       FROM transactions t
       WHERE ${whereSql}
       ORDER BY t.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  res.json({
    transactions: rows,
    pagination: {
      page,
      limit,
      total: countRow.total,
      total_pages: Math.max(1, Math.ceil(countRow.total / limit)),
    },
  });
});

router.get('/:id', (req, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID transaksi tidak valid.' });
    return;
  }

  const detail = getTransactionDetailById(id);
  if (!detail) {
    res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    return;
  }

  res.json(detail);
});

router.post('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const idempotencyKey = cleanString(req.body?.idempotency_key, 100);

  if (idempotencyKey) {
    const existing = db
      .prepare('SELECT id FROM transactions WHERE idempotency_key = ?')
      .get(idempotencyKey) as { id: number } | undefined;
    if (existing) {
      const detail = getTransactionDetailById(existing.id);
      res.status(200).json({ ...detail, duplicatePrevented: true });
      return;
    }
  }

  const rawItems = Array.isArray(req.body?.items) ? req.body.items : [];
  if (rawItems.length === 0) {
    res.status(400).json({ error: 'Pilih minimal 1 layanan laundry.' });
    return;
  }

  const discount = parsePositiveInt(req.body?.discount ?? 0, true);
  const extraFee = parsePositiveInt(req.body?.extra_fee ?? 0, true);
  if (discount === null || extraFee === null) {
    res.status(400).json({ error: 'Diskon dan biaya tambahan harus berupa bilangan bulat >= 0.' });
    return;
  }

  const paymentStatusInput = cleanString(req.body?.payment_status, 30) || 'Belum Bayar';
  if (!['Belum Bayar', 'DP', 'Lunas'].includes(paymentStatusInput)) {
    res.status(400).json({ error: 'Status pembayaran tidak valid.' });
    return;
  }

  const paymentMethod = cleanString(req.body?.payment_method, 30) || 'Tunai';
  if (!VALID_PAYMENT_METHODS.has(paymentMethod)) {
    res.status(400).json({ error: 'Metode pembayaran tidak valid.' });
    return;
  }

  const notes = cleanString(req.body?.notes, 500);
  const estimatedHoursInput = parsePositiveInt(req.body?.estimated_hours ?? 48, true);
  const customEstimatedDate = cleanString(req.body?.estimated_completion_date, 30);

  try {
    const createdId = db.transaction(() => {
      // 1. Resolve or create customer
      let customerId = Number(req.body?.customer_id) || 0;
      let customerName = '';
      let customerWhatsapp = '';
      let customerAddress = '';

      if (customerId > 0) {
        const cust = db
          .prepare('SELECT id, name, whatsapp, address FROM customers WHERE id = ? AND deleted_at IS NULL')
          .get(customerId) as
          | { id: number; name: string; whatsapp: string; address: string }
          | undefined;
        if (!cust) {
          throw new Error('VALIDATION:Pelanggan yang dipilih tidak ditemukan.');
        }
        customerName = cust.name;
        customerWhatsapp = cust.whatsapp;
        customerAddress = cust.address;
      } else {
        const newCust = req.body?.new_customer;
        const name = cleanString(newCust?.name, 120);
        const whatsapp = normalizeWhatsapp(newCust?.whatsapp);
        const address = cleanString(newCust?.address, 300);
        if (!name || name.length < 2) {
          throw new Error('VALIDATION:Pilih pelanggan atau isi nama pelanggan baru minimal 2 karakter.');
        }
        const custRes = db
          .prepare('INSERT INTO customers (name, whatsapp, address, notes) VALUES (?, ?, ?, ?)')
          .run(name, whatsapp, address, '');
        customerId = Number(custRes.lastInsertRowid);
        customerName = name;
        customerWhatsapp = whatsapp;
        customerAddress = address;
      }

      // 2. Validate & compute items
      let subtotal = 0;
      let maxServiceHours = 0;
      const preparedItems: Array<{
        service_id: number;
        service_name_snapshot: string;
        category_snapshot: string;
        unit_snapshot: string;
        quantity: number;
        unit_price: number;
        line_total: number;
      }> = [];

      for (const item of rawItems) {
        const serviceId = Number(item?.service_id);
        const qty = parsePositiveNumber(item?.quantity);
        if (!Number.isInteger(serviceId) || qty === null) {
          throw new Error('VALIDATION:Berat atau jumlah item harus lebih dari 0.');
        }
        const svc = db
          .prepare('SELECT * FROM services WHERE id = ? AND deleted_at IS NULL')
          .get(serviceId) as
          | {
              id: number;
              name: string;
              category: string;
              price_integer: number;
              unit: string;
              estimated_hours: number;
            }
          | undefined;

        if (!svc) {
          throw new Error('VALIDATION:Layanan tidak ditemukan.');
        }

        const customPrice =
          item?.unit_price !== undefined && item?.unit_price !== null
            ? parsePositiveInt(item.unit_price, true)
            : svc.price_integer;

        if (customPrice === null) {
          throw new Error('VALIDATION:Harga satuan layanan tidak valid.');
        }

        const lineTotal = Math.round(qty * customPrice);
        subtotal += lineTotal;
        if (svc.estimated_hours > maxServiceHours) {
          maxServiceHours = svc.estimated_hours;
        }

        preparedItems.push({
          service_id: svc.id,
          service_name_snapshot: svc.name,
          category_snapshot: svc.category,
          unit_snapshot: svc.unit,
          quantity: qty,
          unit_price: customPrice,
          line_total: lineTotal,
        });
      }

      if (discount > subtotal + extraFee) {
        throw new Error('VALIDATION:Diskon tidak boleh melebihi total tagihan.');
      }

      const totalAmount = Math.max(0, subtotal - discount + extraFee);

      // 3. Validate payment numbers
      let paidAmount = 0;
      let cashReceived = parsePositiveInt(req.body?.cash_received ?? 0, true) ?? 0;
      let changeAmount = 0;
      let finalPaymentStatus: 'Belum Bayar' | 'DP' | 'Lunas' = 'Belum Bayar';
      let paymentType: 'DP' | 'Penuh' | null = null;

      if (paymentStatusInput === 'Lunas') {
        paidAmount = totalAmount;
        if (paymentMethod === 'Tunai') {
          if (cashReceived < totalAmount) {
            throw new Error('VALIDATION:Uang diterima kurang dari total tagihan untuk pembayaran Lunas.');
          }
          changeAmount = cashReceived - totalAmount;
        } else {
          cashReceived = totalAmount;
          changeAmount = 0;
        }
        finalPaymentStatus = 'Lunas';
        if (paidAmount > 0) paymentType = 'Penuh';
      } else if (paymentStatusInput === 'DP') {
        const dpAmount = parsePositiveInt(req.body?.paid_amount, false);
        if (dpAmount === null) {
          throw new Error('VALIDATION:Nominal DP harus lebih dari Rp 0.');
        }
        if (dpAmount >= totalAmount) {
          paidAmount = totalAmount;
          finalPaymentStatus = 'Lunas';
          paymentType = 'Penuh';
          if (paymentMethod === 'Tunai') {
            const received = Math.max(cashReceived, dpAmount);
            cashReceived = received;
            changeAmount = received - totalAmount;
          } else {
            cashReceived = totalAmount;
          }
        } else {
          paidAmount = dpAmount;
          finalPaymentStatus = 'DP';
          paymentType = 'DP';
          if (paymentMethod === 'Tunai') {
            const received = cashReceived > 0 ? cashReceived : dpAmount;
            if (received < dpAmount) {
              throw new Error('VALIDATION:Uang diterima kurang dari nominal DP.');
            }
            cashReceived = received;
            changeAmount = received - dpAmount;
          } else {
            cashReceived = dpAmount;
          }
        }
      } else {
        // Belum Bayar
        paidAmount = 0;
        cashReceived = 0;
        changeAmount = 0;
        finalPaymentStatus = totalAmount === 0 ? 'Lunas' : 'Belum Bayar';
      }

      const remainingAmount = Math.max(0, totalAmount - paidAmount);

      // 4. Generate unique invoice code
      const settings = db.prepare('SELECT invoice_prefix FROM business_settings WHERE id = 1').get() as
        | { invoice_prefix: string }
        | undefined;
      const prefix = (settings?.invoice_prefix || 'PLMY').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'PLMY';
      const now = new Date();
      const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
      const codePattern = `${prefix}-${ymd}-%`;
      const lastInvoice = db
        .prepare('SELECT invoice_code FROM transactions WHERE invoice_code LIKE ? ORDER BY id DESC LIMIT 1')
        .get(codePattern) as { invoice_code: string } | undefined;

      let seq = 1;
      if (lastInvoice?.invoice_code) {
        const lastPart = lastInvoice.invoice_code.split('-').pop();
        const parsedSeq = Number(lastPart);
        if (Number.isInteger(parsedSeq) && parsedSeq > 0) {
          seq = parsedSeq + 1;
        }
      }
      const invoiceCode = `${prefix}-${ymd}-${String(seq).padStart(4, '0')}`;

      const entryDateStr = formatLocalDateTime(now);
      let estimatedCompletionStr = '';
      if (customEstimatedDate) {
        const parsedEst = new Date(customEstimatedDate);
        if (!Number.isNaN(parsedEst.getTime())) {
          estimatedCompletionStr = formatLocalDateTime(parsedEst);
        }
      }
      if (!estimatedCompletionStr) {
        const hoursToAdd = estimatedHoursInput && estimatedHoursInput > 0 ? estimatedHoursInput : maxServiceHours || 48;
        const estDate = new Date(now.getTime() + hoursToAdd * 60 * 60 * 1000);
        estimatedCompletionStr = formatLocalDateTime(estDate);
      }

      // 5. Insert transaction
      const txResult = db
        .prepare(
          `INSERT INTO transactions (
            invoice_code, idempotency_key, customer_id,
            customer_name_snapshot, customer_whatsapp_snapshot, customer_address_snapshot,
            subtotal, discount, extra_fee, total_amount,
            paid_amount, remaining_amount, change_amount,
            payment_status, order_status,
            entry_date, estimated_completion_date, notes, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'Menunggu', ?, ?, ?, ?)`
        )
        .run(
          invoiceCode,
          idempotencyKey || null,
          customerId,
          customerName,
          customerWhatsapp,
          customerAddress,
          subtotal,
          discount,
          extraFee,
          totalAmount,
          paidAmount,
          remainingAmount,
          changeAmount,
          finalPaymentStatus,
          entryDateStr,
          estimatedCompletionStr,
          notes,
          req.user!.id
        );

      const txId = Number(txResult.lastInsertRowid);

      // 6. Insert items
      const insertItem = db.prepare(
        `INSERT INTO transaction_items (
          transaction_id, service_id, service_name_snapshot, category_snapshot,
          unit_snapshot, quantity, unit_price, line_total
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      );
      for (const item of preparedItems) {
        insertItem.run(
          txId,
          item.service_id,
          item.service_name_snapshot,
          item.category_snapshot,
          item.unit_snapshot,
          item.quantity,
          item.unit_price,
          item.line_total
        );
      }

      // 7. Insert payment record if paidAmount > 0
      if (paidAmount > 0 && paymentType) {
        db.prepare(
          `INSERT INTO payments (
            transaction_id, amount, cash_received, change_amount,
            payment_method, payment_type, notes, paid_at, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).run(
          txId,
          paidAmount,
          cashReceived,
          changeAmount,
          paymentMethod,
          paymentType,
          paymentType === 'DP' ? 'Pembayaran uang muka (DP)' : 'Pembayaran lunas di kasir',
          entryDateStr,
          req.user!.id
        );
      }

      // 8. Insert initial order status history
      db.prepare(
        `INSERT INTO order_status_history (transaction_id, previous_status, new_status, note, changed_by)
         VALUES (?, NULL, 'Menunggu', 'Pesanan masuk di kasir', ?)`
      ).run(txId, req.user!.id);

      return txId;
    })();

    const detail = getTransactionDetailById(createdId);
    res.status(201).json(detail);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal menyimpan transaksi.';
    if (msg.startsWith('VALIDATION:')) {
      res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

router.patch('/:id/status', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const newStatus = cleanString(req.body?.order_status, 40);
  const note = cleanString(req.body?.note, 300);

  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID transaksi tidak valid.' });
    return;
  }
  if (!(VALID_ORDER_STATUSES as readonly string[]).includes(newStatus) || newStatus === 'Dibatalkan') {
    res.status(400).json({ error: 'Status pesanan tidak valid. Gunakan fitur pembatalan khusus untuk membatalkan pesanan.' });
    return;
  }

  const existing = db.prepare('SELECT id, order_status, completed_date FROM transactions WHERE id = ?').get(id) as
    | { id: number; order_status: string; completed_date: string | null }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    return;
  }
  if (existing.order_status === 'Dibatalkan') {
    res.status(400).json({ error: 'Pesanan yang sudah dibatalkan tidak dapat diubah statusnya.' });
    return;
  }
  if (existing.order_status === newStatus) {
    const detail = getTransactionDetailById(id);
    res.json(detail);
    return;
  }

  db.transaction(() => {
    const setCompleted =
      newStatus === 'Siap Diambil' || newStatus === 'Sudah Diambil'
        ? existing.completed_date || formatLocalDateTime(new Date())
        : existing.completed_date;

    db.prepare(
      `UPDATE transactions
       SET order_status = ?, completed_date = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(newStatus, setCompleted, id);

    db.prepare(
      `INSERT INTO order_status_history (transaction_id, previous_status, new_status, note, changed_by)
       VALUES (?, ?, ?, ?, ?)`
    ).run(id, existing.order_status, newStatus, note || `Status diperbarui ke ${newStatus}`, req.user!.id);
  })();

  res.json(getTransactionDetailById(id));
});

router.post('/:id/cancel', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  const reason = cleanString(req.body?.reason, 300);

  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID transaksi tidak valid.' });
    return;
  }
  if (!reason || reason.length < 3) {
    res.status(400).json({ error: 'Alasan pembatalan wajib diisi minimal 3 karakter.' });
    return;
  }

  const existing = db.prepare('SELECT id, order_status FROM transactions WHERE id = ?').get(id) as
    | { id: number; order_status: string }
    | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    return;
  }
  if (existing.order_status === 'Dibatalkan') {
    res.status(400).json({ error: 'Transaksi ini sudah dibatalkan sebelumnya.' });
    return;
  }
  if (existing.order_status === 'Sudah Diambil') {
    res.status(400).json({ error: 'Transaksi yang sudah diambil pelanggan tidak dapat dibatalkan.' });
    return;
  }

  db.transaction(() => {
    db.prepare(
      `UPDATE transactions
       SET order_status = 'Dibatalkan', remaining_amount = 0, cancel_reason = ?, updated_at = datetime('now', 'localtime')
       WHERE id = ?`
    ).run(reason, id);

    db.prepare(
      `INSERT INTO order_status_history (transaction_id, previous_status, new_status, note, changed_by)
       VALUES (?, ?, 'Dibatalkan', ?, ?)`
    ).run(id, existing.order_status, `Dibatalkan: ${reason}`, req.user!.id);
  })();

  res.json(getTransactionDetailById(id));
});

router.post('/bulk-delete', requireAdmin, (req, res) => {
  const db = getDb();
  const rawIds = Array.isArray(req.body?.ids) ? req.body.ids : [];
  const ids = Array.from(
    new Set(
      rawIds
        .map((v: unknown) => Number(v))
        .filter((n: number) => Number.isInteger(n) && n > 0)
    )
  ).slice(0, 100) as number[];

  if (ids.length === 0) {
    res.status(400).json({ error: 'Pilih minimal 1 data transaksi untuk dihapus.' });
    return;
  }

  const deletedCount = db.transaction(() => {
    const placeholders = ids.map(() => '?').join(', ');
    const result = db.prepare(`DELETE FROM transactions WHERE id IN (${placeholders})`).run(...ids);
    return result.changes;
  })();

  res.json({ ok: true, deleted_count: deletedCount });
});

router.delete('/:id', requireAdmin, (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'ID transaksi tidak valid.' });
    return;
  }

  const result = db.transaction(() => db.prepare('DELETE FROM transactions WHERE id = ?').run(id))();
  if (result.changes === 0) {
    res.status(404).json({ error: 'Transaksi tidak ditemukan.' });
    return;
  }
  res.json({ ok: true, id });
});

export default router;
