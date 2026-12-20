import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { type AuthenticatedRequest, requireAuth } from '../middleware/auth.ts';
import { cleanString, isValidDateYMD, parsePositiveInt, saveBase64Image } from '../utils/validation.ts';

const router = Router();
router.use(requireAuth);

const VALID_EXPENSE_CATEGORIES = new Set([
  'Deterjen',
  'Pewangi',
  'Plastik laundry',
  'Listrik',
  'Air',
  'Transportasi',
  'Perawatan mesin',
  'Peralatan',
  'Pengeluaran lainnya',
]);

router.get('/', (req, res) => {
  const db = getDb();
  const category = cleanString(req.query.category, 50);
  const search = cleanString(req.query.search, 100);
  const dateFrom = cleanString(req.query.date_from, 20);
  const dateTo = cleanString(req.query.date_to, 20);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
  const offset = (page - 1) * limit;

  const whereClauses = ['1=1'];
  const params: Array<string | number> = [];

  if (category && VALID_EXPENSE_CATEGORIES.has(category)) {
    whereClauses.push('e.category = ?');
    params.push(category);
  }
  if (search) {
    whereClauses.push('(e.description LIKE ? OR e.category LIKE ?)');
    params.push(`%${search}%`, `%${search}%`);
  }
  if (dateFrom && isValidDateYMD(dateFrom)) {
    whereClauses.push('e.expense_date >= ?');
    params.push(dateFrom);
  }
  if (dateTo && isValidDateYMD(dateTo)) {
    whereClauses.push('e.expense_date <= ?');
    params.push(dateTo);
  }

  const whereSql = whereClauses.join(' AND ');
  const summary = db
    .prepare(`SELECT COUNT(*) AS count, COALESCE(SUM(amount), 0) AS total_amount FROM expenses e WHERE ${whereSql}`)
    .get(...params) as { count: number; total_amount: number };

  const expenses = db
    .prepare(
      `SELECT e.*, u.full_name AS created_by_name
       FROM expenses e
       LEFT JOIN users u ON u.id = e.created_by
       WHERE ${whereSql}
       ORDER BY e.expense_date DESC, e.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  res.json({
    summary: {
      total_count: summary.count,
      total_amount: summary.total_amount,
    },
    expenses,
    pagination: {
      page,
      limit,
      total: summary.count,
      total_pages: Math.max(1, Math.ceil(summary.count / limit)),
    },
  });
});

router.post('/', (req: AuthenticatedRequest, res) => {
  const db = getDb();
  const expenseDate = cleanString(req.body?.expense_date, 20);
  const category = cleanString(req.body?.category, 50);
  const amount = parsePositiveInt(req.body?.amount, false);
  const description = cleanString(req.body?.description, 300);
  const receiptBase64 = typeof req.body?.receipt_image === 'string' ? req.body.receipt_image : '';

  if (!isValidDateYMD(expenseDate)) {
    res.status(400).json({ error: 'Tanggal pengeluaran wajib berformat YYYY-MM-DD.' });
    return;
  }
  if (!VALID_EXPENSE_CATEGORIES.has(category)) {
    res.status(400).json({ error: 'Kategori pengeluaran tidak valid.' });
    return;
  }
  if (amount === null) {
    res.status(400).json({ error: 'Nominal pengeluaran harus lebih dari Rp 0.' });
    return;
  }

  let receiptPath: string | null = null;
  if (receiptBase64) {
    const saved = saveBase64Image(receiptBase64, 'receipts');
    if ('error' in saved) {
      res.status(400).json({ error: saved.error });
      return;
    }
    receiptPath = saved.relativePath;
  }

  const result = db
    .prepare(
      `INSERT INTO expenses (expense_date, category, amount, description, receipt_path, created_by)
       VALUES (?, ?, ?, ?, ?, ?)`
    )
    .run(expenseDate, category, amount, description, receiptPath, req.user!.id);

  const created = db.prepare('SELECT * FROM expenses WHERE id = ?').get(Number(result.lastInsertRowid));
  res.status(201).json({ expense: created });
});

router.put('/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID pengeluaran tidak valid.' });
    return;
  }

  const existing = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id) as
    | { id: number; receipt_path: string | null }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Data pengeluaran tidak ditemukan.' });
    return;
  }

  const expenseDate = cleanString(req.body?.expense_date, 20);
  const category = cleanString(req.body?.category, 50);
  const amount = parsePositiveInt(req.body?.amount, false);
  const description = cleanString(req.body?.description, 300);
  const receiptBase64 = typeof req.body?.receipt_image === 'string' ? req.body.receipt_image : '';
  const removeReceipt = req.body?.remove_receipt === true;

  if (!isValidDateYMD(expenseDate)) {
    res.status(400).json({ error: 'Tanggal pengeluaran tidak valid.' });
    return;
  }
  if (!VALID_EXPENSE_CATEGORIES.has(category)) {
    res.status(400).json({ error: 'Kategori pengeluaran tidak valid.' });
    return;
  }
  if (amount === null) {
    res.status(400).json({ error: 'Nominal pengeluaran harus lebih dari Rp 0.' });
    return;
  }

  let receiptPath = removeReceipt ? null : existing.receipt_path;
  if (receiptBase64) {
    const saved = saveBase64Image(receiptBase64, 'receipts');
    if ('error' in saved) {
      res.status(400).json({ error: saved.error });
      return;
    }
    receiptPath = saved.relativePath;
  }

  db.prepare(
    `UPDATE expenses
     SET expense_date = ?, category = ?, amount = ?, description = ?, receipt_path = ?, updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(expenseDate, category, amount, description, receiptPath, id);

  const updated = db.prepare('SELECT * FROM expenses WHERE id = ?').get(id);
  res.json({ expense: updated });
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID pengeluaran tidak valid.' });
    return;
  }
  const existing = db.prepare('SELECT id FROM expenses WHERE id = ?').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Data pengeluaran tidak ditemukan.' });
    return;
  }
  db.prepare('DELETE FROM expenses WHERE id = ?').run(id);
  res.json({ ok: true });
});

export default router;
