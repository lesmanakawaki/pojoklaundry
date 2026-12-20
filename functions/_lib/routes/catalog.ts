import { formatWibYMD, getWibShiftedDate } from '../db.ts';
import { D1Database, jsonResponse } from '../types.ts';
import { cleanString, normalizeWhatsapp, parsePositiveInt } from '../validation.ts';

const VALID_CATEGORIES = new Set(['Laundry Kiloan', 'Laundry Satuan', 'Layanan Tambahan']);

export async function handleDashboardRoute(db: D1Database): Promise<Response> {
  // All date boundaries use WIB (UTC+7), matching the local SQLite backend.
  const now = new Date();
  const wib = getWibShiftedDate(now);
  const today = formatWibYMD(now);
  const monthPrefix = `${wib.getUTCFullYear()}-${String(wib.getUTCMonth() + 1).padStart(2, '0')}`;
  const nowWibSql = wib.toISOString().slice(0, 19).replace('T', ' ');

  const start14Wib = new Date(wib.getTime());
  start14Wib.setUTCDate(start14Wib.getUTCDate() - 13);
  const start14 = `${start14Wib.getUTCFullYear()}-${String(start14Wib.getUTCMonth() + 1).padStart(2, '0')}-${String(start14Wib.getUTCDate()).padStart(2, '0')}`;

  const start6MonthsWib = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth() - 5, 1));
  const start6Months = `${start6MonthsWib.getUTCFullYear()}-${String(start6MonthsWib.getUTCMonth() + 1).padStart(2, '0')}-01`;

  const [
    todayTx,
    todayRevenue,
    monthRevenue,
    incomingToday,
    inProcess,
    readyPickup,
    pickedUp,
    totalCustomers,
    dailyRows,
    monthlyRows,
    recentTransactions,
    urgentOrders,
    overdueOrders,
  ] = await Promise.all([
    db.prepare(
      `SELECT COUNT(*) AS count FROM transactions
       WHERE date(entry_date) = ? AND order_status != 'Dibatalkan'`
    ).bind(today).first<{ count: number }>(),
    db.prepare(
      `SELECT COALESCE(SUM(p.amount), 0) AS total
       FROM payments p JOIN transactions t ON t.id = p.transaction_id
       WHERE date(p.paid_at) = ? AND t.order_status != 'Dibatalkan'`
    ).bind(today).first<{ total: number }>(),
    db.prepare(
      `SELECT COALESCE(SUM(p.amount), 0) AS total
       FROM payments p JOIN transactions t ON t.id = p.transaction_id
       WHERE strftime('%Y-%m', p.paid_at) = ? AND t.order_status != 'Dibatalkan'`
    ).bind(monthPrefix).first<{ total: number }>(),
    db.prepare(
      `SELECT COUNT(*) AS count FROM transactions
       WHERE date(entry_date) = ? AND order_status != 'Dibatalkan'`
    ).bind(today).first<{ count: number }>(),
    db.prepare(
      `SELECT COUNT(*) AS count FROM transactions
       WHERE order_status IN ('Menunggu', 'Diproses', 'Dicuci', 'Dikeringkan', 'Disetrika')`
    ).first<{ count: number }>(),
    db.prepare(
      `SELECT COUNT(*) AS count FROM transactions WHERE order_status = 'Siap Diambil'`
    ).first<{ count: number }>(),
    db.prepare(
      `SELECT COUNT(*) AS count FROM transactions WHERE order_status = 'Sudah Diambil'`
    ).first<{ count: number }>(),
    db.prepare(
      `SELECT COUNT(*) AS count FROM customers WHERE deleted_at IS NULL`
    ).first<{ count: number }>(),
    db.prepare(
      `WITH RECURSIVE dates(d) AS (
         SELECT ? UNION ALL SELECT date(d, '+1 day') FROM dates WHERE d < ?
       )
       SELECT dates.d AS date,
         COALESCE((SELECT SUM(p.amount) FROM payments p
           JOIN transactions t ON t.id = p.transaction_id
           WHERE date(p.paid_at) = dates.d AND t.order_status != 'Dibatalkan'), 0) AS revenue,
         COALESCE((SELECT COUNT(*) FROM transactions t2
           WHERE date(t2.entry_date) = dates.d AND t2.order_status != 'Dibatalkan'), 0) AS order_count
       FROM dates ORDER BY dates.d`
    ).bind(start14, today).all(),
    db.prepare(
      `WITH RECURSIVE months(m) AS (
         SELECT ? UNION ALL SELECT date(m, '+1 month') FROM months
         WHERE m < date(?, 'start of month')
       )
       SELECT strftime('%Y-%m', months.m) AS month,
         COALESCE((SELECT SUM(p.amount) FROM payments p
           JOIN transactions t ON t.id = p.transaction_id
           WHERE strftime('%Y-%m', p.paid_at) = strftime('%Y-%m', months.m)
             AND t.order_status != 'Dibatalkan'), 0) AS revenue,
         COALESCE((SELECT COUNT(*) FROM transactions t2
           WHERE strftime('%Y-%m', t2.entry_date) = strftime('%Y-%m', months.m)
             AND t2.order_status != 'Dibatalkan'), 0) AS order_count
       FROM months ORDER BY months.m`
    ).bind(start6Months, today).all(),
    db.prepare(
      `SELECT id, invoice_code, customer_id, customer_name_snapshot, customer_whatsapp_snapshot,
              customer_address_snapshot, subtotal, discount, extra_fee, total_amount, paid_amount,
              remaining_amount, change_amount, payment_status, order_status, entry_date,
              estimated_completion_date, completed_date, notes
       FROM transactions ORDER BY id DESC LIMIT 8`
    ).all(),
    db.prepare(
      `SELECT id, invoice_code, customer_id, customer_name_snapshot, customer_whatsapp_snapshot,
              customer_address_snapshot, total_amount, paid_amount, remaining_amount,
              payment_status, order_status, entry_date, estimated_completion_date
       FROM transactions
       WHERE order_status NOT IN ('Siap Diambil', 'Sudah Diambil', 'Dibatalkan')
       ORDER BY datetime(estimated_completion_date) ASC LIMIT 8`
    ).all(),
    db.prepare(
      `SELECT id, invoice_code, customer_id, customer_name_snapshot, customer_whatsapp_snapshot,
              customer_address_snapshot, total_amount, paid_amount, remaining_amount,
              payment_status, order_status, entry_date, estimated_completion_date
       FROM transactions
       WHERE order_status NOT IN ('Siap Diambil', 'Sudah Diambil', 'Dibatalkan')
         AND datetime(estimated_completion_date) < datetime(?)
       ORDER BY datetime(estimated_completion_date) ASC`
    ).bind(nowWibSql).all(),
  ]);

  return jsonResponse({
    summary: {
      today_transactions: Number(todayTx?.count ?? 0),
      today_revenue: Number(todayRevenue?.total ?? 0),
      incoming_laundry: Number(incomingToday?.count ?? 0),
      in_process_count: Number(inProcess?.count ?? 0),
      ready_pickup_count: Number(readyPickup?.count ?? 0),
      picked_up_count: Number(pickedUp?.count ?? 0),
      total_customers: Number(totalCustomers?.count ?? 0),
      month_revenue: Number(monthRevenue?.total ?? 0),
    },
    daily_chart: dailyRows.results.map((row: any) => ({
      date: String(row.date), revenue: Number(row.revenue ?? 0), order_count: Number(row.order_count ?? 0),
    })),
    monthly_chart: monthlyRows.results.map((row: any) => ({
      month: String(row.month), revenue: Number(row.revenue ?? 0), order_count: Number(row.order_count ?? 0),
    })),
    recent_transactions: recentTransactions.results,
    urgent_orders: urgentOrders.results,
    overdue_orders: overdueOrders.results,
  });
}

export async function handleCustomersRoutes(
  method: string,
  segments: string[],
  request: Request,
  url: URL,
  db: D1Database
): Promise<Response | null> {
  // GET /api/customers
  if (method === 'GET' && segments.length === 0) {
    const search = cleanString(url.searchParams.get('search'), 100);
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const offset = (page - 1) * limit;

    let whereSql = 'c.deleted_at IS NULL';
    const params: Array<string | number> = [];

    if (search) {
      whereSql += ' AND (c.name LIKE ? OR c.whatsapp LIKE ? OR c.address LIKE ?)';
      const like = `%${search}%`;
      params.push(like, like, like);
    }

    const countRow = await db
      .prepare(`SELECT COUNT(*) AS total FROM customers c WHERE ${whereSql}`)
      .bind(...params)
      .first<{ total: number }>();

    const rows = await db
      .prepare(
        `SELECT c.id, c.name, c.whatsapp, c.address, c.notes, c.created_at,
                COUNT(t.id) AS total_transactions,
                COALESCE(SUM(CASE WHEN t.order_status != 'Dibatalkan' THEN t.paid_amount ELSE 0 END), 0) AS total_paid,
                COALESCE(SUM(CASE WHEN t.order_status != 'Dibatalkan' THEN t.remaining_amount ELSE 0 END), 0) AS total_unpaid
         FROM customers c
         LEFT JOIN transactions t ON t.customer_id = c.id
         WHERE ${whereSql}
         GROUP BY c.id
         ORDER BY c.id DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all();

    const total = Number(countRow?.total ?? 0);
    return jsonResponse({
      customers: rows.results,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  }

  // GET /api/customers/all
  if (method === 'GET' && segments.length === 1 && segments[0] === 'all') {
    const rows = await db
      .prepare(
        'SELECT id, name, whatsapp, address FROM customers WHERE deleted_at IS NULL ORDER BY name COLLATE NOCASE ASC'
      )
      .all();
    return jsonResponse({ customers: rows.results });
  }

  // GET /api/customers/:id
  if (method === 'GET' && segments.length === 1) {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID pelanggan tidak valid.' }, 400);
    }

    const customer = await db
      .prepare('SELECT id, name, whatsapp, address, notes, created_at FROM customers WHERE id = ? AND deleted_at IS NULL')
      .bind(id)
      .first();

    if (!customer) {
      return jsonResponse({ error: 'Pelanggan tidak ditemukan.' }, 404);
    }

    const transactions = await db
      .prepare(
        `SELECT id, invoice_code, total_amount, paid_amount, remaining_amount, payment_status, order_status, entry_date, estimated_completion_date
         FROM transactions
         WHERE customer_id = ?
         ORDER BY id DESC`
      )
      .bind(id)
      .all();

    return jsonResponse({ customer, transactions: transactions.results });
  }

  // POST /api/customers
  if (method === 'POST' && segments.length === 0) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const name = cleanString(body?.name, 120);
    const whatsapp = normalizeWhatsapp(body?.whatsapp);
    const address = cleanString(body?.address, 300);
    const notes = cleanString(body?.notes, 300);

    if (!name || name.length < 2) {
      return jsonResponse({ error: 'Nama pelanggan minimal 2 karakter.' }, 400);
    }

    const result = await db
      .prepare('INSERT INTO customers (name, whatsapp, address, notes) VALUES (?, ?, ?, ?)')
      .bind(name, whatsapp, address, notes)
      .run();

    const created = await db
      .prepare('SELECT * FROM customers WHERE id = ?')
      .bind(Number(result.meta.last_row_id))
      .first();
    return jsonResponse({ customer: created }, 201);
  }

  // PUT /api/customers/:id
  if (method === 'PUT' && segments.length === 1) {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID pelanggan tidak valid.' }, 400);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const name = cleanString(body?.name, 120);
    const whatsapp = normalizeWhatsapp(body?.whatsapp);
    const address = cleanString(body?.address, 300);
    const notes = cleanString(body?.notes, 300);

    if (!name || name.length < 2) {
      return jsonResponse({ error: 'Nama pelanggan minimal 2 karakter.' }, 400);
    }

    const existing = await db
      .prepare('SELECT id FROM customers WHERE id = ? AND deleted_at IS NULL')
      .bind(id)
      .first();
    if (!existing) {
      return jsonResponse({ error: 'Pelanggan tidak ditemukan.' }, 404);
    }

    await db
      .prepare(
        `UPDATE customers
         SET name = ?, whatsapp = ?, address = ?, notes = ?, updated_at = datetime('now', '+7 hours')
         WHERE id = ?`
      )
      .bind(name, whatsapp, address, notes, id)
      .run();

    const updated = await db.prepare('SELECT * FROM customers WHERE id = ?').bind(id).first();
    return jsonResponse({ customer: updated });
  }

  // DELETE /api/customers/:id
  if (method === 'DELETE' && segments.length === 1) {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID pelanggan tidak valid.' }, 400);
    }

    const existing = await db
      .prepare('SELECT id FROM customers WHERE id = ? AND deleted_at IS NULL')
      .bind(id)
      .first();
    if (!existing) {
      return jsonResponse({ error: 'Pelanggan tidak ditemukan.' }, 404);
    }

    const txCount = await db
      .prepare('SELECT COUNT(*) AS count FROM transactions WHERE customer_id = ?')
      .bind(id)
      .first<{ count: number }>();

    if (Number(txCount?.count ?? 0) > 0) {
      await db
        .prepare(`UPDATE customers SET deleted_at = datetime('now', '+7 hours'), updated_at = datetime('now', '+7 hours') WHERE id = ?`)
        .bind(id)
        .run();
    } else {
      await db.prepare('DELETE FROM customers WHERE id = ?').bind(id).run();
    }

    return jsonResponse({ ok: true });
  }

  return null;
}

export async function handleServicesRoutes(
  method: string,
  segments: string[],
  request: Request,
  url: URL,
  db: D1Database
): Promise<Response | null> {
  // GET /api/services
  if (method === 'GET' && segments.length === 0) {
    const activeOnly = url.searchParams.get('active_only') === 'true';
    const category = cleanString(url.searchParams.get('category'), 50);
    const search = cleanString(url.searchParams.get('search'), 100);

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

    const services = await db
      .prepare(
        `SELECT id, name, category, price_integer, unit, estimated_hours, is_active, created_at, updated_at
         FROM services
         WHERE ${whereClauses.join(' AND ')}
         ORDER BY
           CASE category WHEN 'Laundry Kiloan' THEN 1 WHEN 'Laundry Satuan' THEN 2 ELSE 3 END,
           id ASC`
      )
      .bind(...params)
      .all();

    return jsonResponse({ services: services.results });
  }

  // POST /api/services
  if (method === 'POST' && segments.length === 0) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const name = cleanString(body?.name, 120);
    const category = cleanString(body?.category, 50);
    const priceInteger = parsePositiveInt(body?.price_integer, true);
    const unit = cleanString(body?.unit, 20) || 'kg';
    const estimatedHours = parsePositiveInt(body?.estimated_hours ?? 24, true);

    if (!name || name.length < 2) {
      return jsonResponse({ error: 'Nama layanan wajib diisi.' }, 400);
    }
    if (!VALID_CATEGORIES.has(category)) {
      return jsonResponse({ error: 'Kategori layanan tidak valid.' }, 400);
    }
    if (priceInteger === null) {
      return jsonResponse({ error: 'Harga layanan harus berupa bilangan bulat >= 0.' }, 400);
    }
    if (estimatedHours === null) {
      return jsonResponse({ error: 'Estimasi waktu harus berupa bilangan bulat >= 0.' }, 400);
    }

    const result = await db
      .prepare(
        `INSERT INTO services (name, category, price_integer, unit, estimated_hours, is_active)
         VALUES (?, ?, ?, ?, ?, 1)`
      )
      .bind(name, category, priceInteger, unit, estimatedHours)
      .run();

    const created = await db
      .prepare('SELECT * FROM services WHERE id = ?')
      .bind(Number(result.meta.last_row_id))
      .first();
    return jsonResponse({ service: created }, 201);
  }

  // PUT /api/services/:id
  if (method === 'PUT' && segments.length === 1) {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID layanan tidak valid.' }, 400);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const name = cleanString(body?.name, 120);
    const category = cleanString(body?.category, 50);
    const priceInteger = parsePositiveInt(body?.price_integer, true);
    const unit = cleanString(body?.unit, 20) || 'kg';
    const estimatedHours = parsePositiveInt(body?.estimated_hours ?? 24, true);
    const isActive = body?.is_active === false || body?.is_active === 0 ? 0 : 1;

    if (!name || name.length < 2) {
      return jsonResponse({ error: 'Nama layanan wajib diisi.' }, 400);
    }
    if (!VALID_CATEGORIES.has(category)) {
      return jsonResponse({ error: 'Kategori layanan tidak valid.' }, 400);
    }
    if (priceInteger === null || estimatedHours === null) {
      return jsonResponse({ error: 'Harga dan estimasi jam harus valid.' }, 400);
    }

    const existing = await db
      .prepare('SELECT id FROM services WHERE id = ? AND deleted_at IS NULL')
      .bind(id)
      .first();
    if (!existing) {
      return jsonResponse({ error: 'Layanan tidak ditemukan.' }, 404);
    }

    await db
      .prepare(
        `UPDATE services
         SET name = ?, category = ?, price_integer = ?, unit = ?, estimated_hours = ?, is_active = ?, updated_at = datetime('now', '+7 hours')
         WHERE id = ?`
      )
      .bind(name, category, priceInteger, unit, estimatedHours, isActive, id)
      .run();

    const updated = await db.prepare('SELECT * FROM services WHERE id = ?').bind(id).first();
    return jsonResponse({ service: updated });
  }

  // PATCH /api/services/:id/toggle
  if (method === 'PATCH' && segments.length === 2 && segments[1] === 'toggle') {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID layanan tidak valid.' }, 400);
    }

    const existing = await db
      .prepare('SELECT id, is_active FROM services WHERE id = ? AND deleted_at IS NULL')
      .bind(id)
      .first<{ id: number; is_active: number }>();
    if (!existing) {
      return jsonResponse({ error: 'Layanan tidak ditemukan.' }, 404);
    }

    const nextActive = existing.is_active === 1 ? 0 : 1;
    await db
      .prepare(`UPDATE services SET is_active = ?, updated_at = datetime('now', '+7 hours') WHERE id = ?`)
      .bind(nextActive, id)
      .run();
    return jsonResponse({ id, is_active: nextActive });
  }

  // DELETE /api/services/:id
  if (method === 'DELETE' && segments.length === 1) {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID layanan tidak valid.' }, 400);
    }

    const existing = await db
      .prepare('SELECT id FROM services WHERE id = ? AND deleted_at IS NULL')
      .bind(id)
      .first();
    if (!existing) {
      return jsonResponse({ error: 'Layanan tidak ditemukan.' }, 404);
    }

    const usedCount = await db
      .prepare('SELECT COUNT(*) AS count FROM transaction_items WHERE service_id = ?')
      .bind(id)
      .first<{ count: number }>();

    if (Number(usedCount?.count ?? 0) > 0) {
      await db
        .prepare(`UPDATE services SET deleted_at = datetime('now', '+7 hours'), is_active = 0, updated_at = datetime('now', '+7 hours') WHERE id = ?`)
        .bind(id)
        .run();
    } else {
      await db.prepare('DELETE FROM services WHERE id = ?').bind(id).run();
    }

    return jsonResponse({ ok: true });
  }

  return null;
}
