import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { requireAuth } from '../middleware/auth.ts';
import { cleanString, normalizeWhatsapp } from '../utils/validation.ts';

const router = Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  const db = getDb();
  const search = cleanString(req.query.search, 100);
  const page = Math.max(1, Number(req.query.page) || 1);
  const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 15));
  const offset = (page - 1) * limit;

  const whereClauses = ['c.deleted_at IS NULL'];
  const params: Array<string | number> = [];

  if (search) {
    whereClauses.push('(c.name LIKE ? OR c.whatsapp LIKE ? OR c.address LIKE ?)');
    const like = `%${search}%`;
    params.push(like, like, like);
  }

  const whereSql = whereClauses.join(' AND ');

  const countRow = db
    .prepare(`SELECT COUNT(*) AS total FROM customers c WHERE ${whereSql}`)
    .get(...params) as { total: number };

  const customers = db
    .prepare(
      `SELECT
        c.id, c.name, c.whatsapp, c.address, c.notes, c.created_at, c.updated_at,
        COALESCE(COUNT(CASE WHEN t.order_status != 'Dibatalkan' THEN t.id END), 0) AS total_transactions,
        COALESCE(SUM(CASE WHEN t.order_status != 'Dibatalkan' THEN t.total_amount ELSE 0 END), 0) AS total_order_value,
        COALESCE(SUM(CASE WHEN t.order_status != 'Dibatalkan' THEN t.paid_amount ELSE 0 END), 0) AS total_spent
       FROM customers c
       LEFT JOIN transactions t ON t.customer_id = c.id
       WHERE ${whereSql}
       GROUP BY c.id
       ORDER BY c.id DESC
       LIMIT ? OFFSET ?`
    )
    .all(...params, limit, offset);

  res.json({
    customers,
    pagination: {
      page,
      limit,
      total: countRow.total,
      total_pages: Math.max(1, Math.ceil(countRow.total / limit)),
    },
  });
});

router.get('/all', (_req, res) => {
  const db = getDb();
  const customers = db
    .prepare(
      `SELECT id, name, whatsapp, address
       FROM customers
       WHERE deleted_at IS NULL
       ORDER BY name ASC`
    )
    .all();
  res.json({ customers });
});

router.get('/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID pelanggan tidak valid.' });
    return;
  }

  const customer = db
    .prepare(
      `SELECT
        c.id, c.name, c.whatsapp, c.address, c.notes, c.created_at, c.updated_at,
        COALESCE(COUNT(CASE WHEN t.order_status != 'Dibatalkan' THEN t.id END), 0) AS total_transactions,
        COALESCE(SUM(CASE WHEN t.order_status != 'Dibatalkan' THEN t.paid_amount ELSE 0 END), 0) AS total_spent,
        COALESCE(SUM(CASE WHEN t.order_status != 'Dibatalkan' THEN t.remaining_amount ELSE 0 END), 0) AS total_receivables
       FROM customers c
       LEFT JOIN transactions t ON t.customer_id = c.id
       WHERE c.id = ? AND c.deleted_at IS NULL
       GROUP BY c.id`
    )
    .get(id);

  if (!customer) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan.' });
    return;
  }

  const transactions = db
    .prepare(
      `SELECT id, invoice_code, total_amount, paid_amount, remaining_amount,
              payment_status, order_status, entry_date, estimated_completion_date
       FROM transactions
       WHERE customer_id = ?
       ORDER BY id DESC`
    )
    .all(id);

  res.json({ customer, transactions });
});

router.post('/', (req, res) => {
  const db = getDb();
  const name = cleanString(req.body?.name, 120);
  const whatsapp = normalizeWhatsapp(req.body?.whatsapp);
  const address = cleanString(req.body?.address, 300);
  const notes = cleanString(req.body?.notes, 300);

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Nama pelanggan wajib diisi minimal 2 karakter.' });
    return;
  }

  const result = db
    .prepare(`INSERT INTO customers (name, whatsapp, address, notes) VALUES (?, ?, ?, ?)`)
    .run(name, whatsapp, address, notes);

  const created = db.prepare('SELECT * FROM customers WHERE id = ?').get(Number(result.lastInsertRowid));
  res.status(201).json({ customer: created });
});

router.put('/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID pelanggan tidak valid.' });
    return;
  }

  const name = cleanString(req.body?.name, 120);
  const whatsapp = normalizeWhatsapp(req.body?.whatsapp);
  const address = cleanString(req.body?.address, 300);
  const notes = cleanString(req.body?.notes, 300);

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Nama pelanggan wajib diisi minimal 2 karakter.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM customers WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan.' });
    return;
  }

  db.prepare(
    `UPDATE customers
     SET name = ?, whatsapp = ?, address = ?, notes = ?, updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(name, whatsapp, address, notes, id);

  const updated = db.prepare('SELECT * FROM customers WHERE id = ?').get(id);
  res.json({ customer: updated });
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID pelanggan tidak valid.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM customers WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Pelanggan tidak ditemukan.' });
    return;
  }

  // Soft delete preserves all historical transactions referencing customer_id
  db.prepare(`UPDATE customers SET deleted_at = datetime('now', 'localtime'), updated_at = datetime('now', 'localtime') WHERE id = ?`).run(
    id
  );
  res.json({ ok: true });
});

export default router;
