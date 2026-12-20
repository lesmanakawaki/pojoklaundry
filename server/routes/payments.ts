import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { type AuthenticatedRequest, requireAuth } from '../middleware/auth.ts';
import { cleanString, parsePositiveInt } from '../utils/validation.ts';

const router = Router();
router.use(requireAuth);

const VALID_METHODS = new Set(['Tunai', 'Transfer Bank', 'QRIS', 'Lainnya']);

function formatLocalDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

router.get('/', (req, res) => {
  const db = getDb();
  const search = cleanString(req.query.search, 100);
  const method = cleanString(req.query.method, 30);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
  const offset = (page - 1) * limit;

  // Receivables (piutang) list
  const receivables = db
    .prepare(
      `SELECT id, invoice_code, customer_id, customer_name_snapshot, customer_whatsapp_snapshot,
              total_amount, paid_amount, remaining_amount, payment_status, order_status,
              entry_date, estimated_completion_date
       FROM transactions
       WHERE order_status != 'Dibatalkan' AND remaining_amount > 0
       ORDER BY datetime(entry_date) ASC`
    )
    .all();

  const receivablesTotal = db
    .prepare(
      `SELECT COALESCE(SUM(remaining_amount), 0) AS total, COUNT(*) AS count
       FROM transactions
       WHERE order_status != 'Dibatalkan' AND remaining_amount > 0`
    )
    .get() as { total: number; count: number };

  const totalCollected = db
    .prepare(
      `SELECT COALESCE(SUM(p.amount), 0) AS total
       FROM payments p
       JOIN transactions t ON t.id = p.transaction_id
       WHERE t.order_status != 'Dibatalkan'`
    )
    .get() as { total: number };

  const whereClauses = ['1=1'];
  const params: Array<string | number> = [];

  if (search) {
    whereClauses.push('(t.invoice_code LIKE ? OR t.customer_name_snapshot LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  if (method && VALID_METHODS.has(method)) {
    whereClauses.push('p.payment_method = ?');
    params.push(method);
  }

  const whereSql = whereClauses.join(' AND ');
  const countRow = db
    .prepare(
      `SELECT COUNT(*) AS total
       FROM payments p
       JOIN transactions t ON t.id = p.transaction_id
       WHERE ${whereSql}`
    )
    .get(...params) as { total: number };

  const payments = db
    .prepare(
      `SELECT p.*, t.invoice_code, t.customer_name_snapshot, t.total_amount, t.remaining_amount,
              t.payment_status, t.order_status, u.full_name AS created_by_name
       FROM payments p
       JOIN transactions t ON t.id = p.transaction_id
       LEFT JOIN users u ON u.id = p.created_by
       WHERE ${whereSql}
       ORDER BY p.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  res.json({
    summary: {
      total_receivables: receivablesTotal.total,
      unpaid_orders_count: receivablesTotal.count,
      total_collected: totalCollected.total,
    },
    receivables,
    payments,
    pagination: {
      page,
      limit,
      total: countRow.total,
      total_pages: Math.max(1, Math.ceil(countRow.total / limit)),
    },
  });
});

router.post('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const transactionId = Number(req.body?.transaction_id);
  const amountInput = parsePositiveInt(req.body?.amount, false);
  const cashReceivedInput = parsePositiveInt(req.body?.cash_received ?? 0, true);
  const paymentMethod = cleanString(req.body?.payment_method, 30) || 'Tunai';
  const notes = cleanString(req.body?.notes, 300);

  if (!Number.isInteger(transactionId)) {
    res.status(400).json({ error: 'ID transaksi tidak valid.' });
    return;
  }
  if (amountInput === null) {
    res.status(400).json({ error: 'Nominal pembayaran harus lebih dari Rp 0.' });
    return;
  }
  if (!VALID_METHODS.has(paymentMethod)) {
    res.status(400).json({ error: 'Metode pembayaran tidak valid.' });
    return;
  }

  try {
    const result = db.transaction(() => {
      const tx = db
        .prepare(
          `SELECT id, total_amount, paid_amount, remaining_amount, payment_status, order_status
           FROM transactions WHERE id = ?`
        )
        .get(transactionId) as
        | {
            id: number;
            total_amount: number;
            paid_amount: number;
            remaining_amount: number;
            payment_status: string;
            order_status: string;
          }
        | undefined;

      if (!tx) {
        throw new Error('VALIDATION:Transaksi tidak ditemukan.');
      }
      if (tx.order_status === 'Dibatalkan') {
        throw new Error('VALIDATION:Transaksi yang dibatalkan tidak bisa menerima pembayaran.');
      }
      if (tx.remaining_amount <= 0) {
        throw new Error('VALIDATION:Tagihan transaksi ini sudah lunas.');
      }
      if (amountInput > tx.remaining_amount) {
        throw new Error(
          `VALIDATION:Nominal pembayaran melebihi sisa tagihan (Rp ${tx.remaining_amount.toLocaleString('id-ID')}).`
        );
      }

      let cashReceived = cashReceivedInput ?? amountInput;
      let changeAmount = 0;
      if (paymentMethod === 'Tunai') {
        if (cashReceived === 0) cashReceived = amountInput;
        if (cashReceived < amountInput) {
          throw new Error('VALIDATION:Uang diterima kurang dari nominal yang dibayarkan.');
        }
        changeAmount = cashReceived - amountInput;
      } else {
        cashReceived = amountInput;
        changeAmount = 0;
      }

      const newPaidAmount = tx.paid_amount + amountInput;
      const newRemaining = Math.max(0, tx.total_amount - newPaidAmount);
      const newPaymentStatus = newRemaining === 0 ? 'Lunas' : 'DP';
      const paymentType = newRemaining === 0 ? 'Pelunasan' : tx.paid_amount === 0 ? 'DP' : 'Sebagian';
      const paidAt = formatLocalDateTime(new Date());

      const payRes = db
        .prepare(
          `INSERT INTO payments (
            transaction_id, amount, cash_received, change_amount,
            payment_method, payment_type, notes, paid_at, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .run(
          transactionId,
          amountInput,
          cashReceived,
          changeAmount,
          paymentMethod,
          paymentType,
          notes || `${paymentType} tagihan`,
          paidAt,
          req.user!.id
        );

      db.prepare(
        `UPDATE transactions
         SET paid_amount = ?, remaining_amount = ?, change_amount = ?, payment_status = ?, updated_at = datetime('now', 'localtime')
         WHERE id = ?`
      ).run(newPaidAmount, newRemaining, changeAmount, newPaymentStatus, transactionId);

      return {
        payment_id: Number(payRes.lastInsertRowid),
        new_paid_amount: newPaidAmount,
        new_remaining_amount: newRemaining,
        new_payment_status: newPaymentStatus,
        change_amount: changeAmount,
      };
    })();

    res.status(201).json(result);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Gagal memproses pembayaran.';
    if (msg.startsWith('VALIDATION:')) {
      res.status(400).json({ error: msg.slice('VALIDATION:'.length) });
      return;
    }
    res.status(500).json({ error: msg });
  }
});

export default router;
