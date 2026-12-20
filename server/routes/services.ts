import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { requireAuth } from '../middleware/auth.ts';
import { cleanString, parsePositiveInt } from '../utils/validation.ts';

const router = Router();
router.use(requireAuth);

const VALID_CATEGORIES = new Set(['Laundry Kiloan', 'Laundry Satuan', 'Layanan Tambahan']);

router.get('/', (req, res) => {
  const db = getDb();
  const activeOnly = req.query.active_only === 'true';
  const category = cleanString(req.query.category, 50);
  const search = cleanString(req.query.search, 100);

  const whereClauses = ['deleted_at IS NULL'];
  const params: Array<string | number> = [];

  if (activeOnly) {
    whereClauses.push('is_active = 1');
  }
  if (category && VALID_CATEGORIES.has(category)) {
    whereClauses.push('category = ?');
    params.push(category);
  }
  if (search) {
    whereClauses.push('name LIKE ?');
    params.push(`%${search}%`);
  }

  const services = db
    .prepare(
      `SELECT id, name, category, price_integer, unit, estimated_hours, is_active, created_at, updated_at
       FROM services
       WHERE ${whereClauses.join(' AND ')}
       ORDER BY
         CASE category WHEN 'Laundry Kiloan' THEN 1 WHEN 'Laundry Satuan' THEN 2 ELSE 3 END,
         id ASC`
    )
    .all(...params);

  res.json({ services });
});

router.post('/', (req, res) => {
  const db = getDb();
  const name = cleanString(req.body?.name, 120);
  const category = cleanString(req.body?.category, 50);
  const priceInteger = parsePositiveInt(req.body?.price_integer, true);
  const unit = cleanString(req.body?.unit, 20) || 'kg';
  const estimatedHours = parsePositiveInt(req.body?.estimated_hours ?? 24, true);

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Nama layanan wajib diisi.' });
    return;
  }
  if (!VALID_CATEGORIES.has(category)) {
    res.status(400).json({ error: 'Kategori layanan tidak valid.' });
    return;
  }
  if (priceInteger === null) {
    res.status(400).json({ error: 'Harga layanan harus berupa bilangan bulat >= 0.' });
    return;
  }
  if (estimatedHours === null) {
    res.status(400).json({ error: 'Estimasi waktu harus berupa bilangan bulat >= 0.' });
    return;
  }

  const result = db
    .prepare(
      `INSERT INTO services (name, category, price_integer, unit, estimated_hours, is_active)
       VALUES (?, ?, ?, ?, ?, 1)`
    )
    .run(name, category, priceInteger, unit, estimatedHours);

  const created = db.prepare('SELECT * FROM services WHERE id = ?').get(Number(result.lastInsertRowid));
  res.status(201).json({ service: created });
});

router.put('/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID layanan tidak valid.' });
    return;
  }

  const name = cleanString(req.body?.name, 120);
  const category = cleanString(req.body?.category, 50);
  const priceInteger = parsePositiveInt(req.body?.price_integer, true);
  const unit = cleanString(req.body?.unit, 20) || 'kg';
  const estimatedHours = parsePositiveInt(req.body?.estimated_hours ?? 24, true);
  const isActive = req.body?.is_active === false || req.body?.is_active === 0 ? 0 : 1;

  if (!name || name.length < 2) {
    res.status(400).json({ error: 'Nama layanan wajib diisi.' });
    return;
  }
  if (!VALID_CATEGORIES.has(category)) {
    res.status(400).json({ error: 'Kategori layanan tidak valid.' });
    return;
  }
  if (priceInteger === null || estimatedHours === null) {
    res.status(400).json({ error: 'Harga dan estimasi jam harus valid.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM services WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Layanan tidak ditemukan.' });
    return;
  }

  db.prepare(
    `UPDATE services
     SET name = ?, category = ?, price_integer = ?, unit = ?, estimated_hours = ?, is_active = ?, updated_at = datetime('now', 'localtime')
     WHERE id = ?`
  ).run(name, category, priceInteger, unit, estimatedHours, isActive, id);

  const updated = db.prepare('SELECT * FROM services WHERE id = ?').get(id);
  res.json({ service: updated });
});

router.patch('/:id/toggle', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID layanan tidak valid.' });
    return;
  }

  const existing = db.prepare('SELECT id, is_active FROM services WHERE id = ? AND deleted_at IS NULL').get(id) as
    | { id: number; is_active: number }
    | undefined;
  if (!existing) {
    res.status(404).json({ error: 'Layanan tidak ditemukan.' });
    return;
  }

  const nextActive = existing.is_active === 1 ? 0 : 1;
  db.prepare(`UPDATE services SET is_active = ?, updated_at = datetime('now', 'localtime') WHERE id = ?`).run(
    nextActive,
    id
  );
  res.json({ id, is_active: nextActive });
});

router.delete('/:id', (req, res) => {
  const db = getDb();
  const id = Number(req.params.id);
  if (!Number.isInteger(id)) {
    res.status(400).json({ error: 'ID layanan tidak valid.' });
    return;
  }

  const existing = db.prepare('SELECT id FROM services WHERE id = ? AND deleted_at IS NULL').get(id);
  if (!existing) {
    res.status(404).json({ error: 'Layanan tidak ditemukan.' });
    return;
  }

  const usedCount = db
    .prepare('SELECT COUNT(*) AS count FROM transaction_items WHERE service_id = ?')
    .get(id) as { count: number };

  if (usedCount.count > 0) {
    db.prepare(
      `UPDATE services SET deleted_at = datetime('now', 'localtime'), is_active = 0, updated_at = datetime('now', 'localtime') WHERE id = ?`
    ).run(id);
  } else {
    db.prepare('DELETE FROM services WHERE id = ?').run(id);
  }

  res.json({ ok: true });
});

export default router;
