import { deleteImageFromR2, saveImageToR2 } from '../r2.ts';
import { formatWibDateTime, formatWibYMD, getWibShiftedDate } from '../db.ts';
import { AuthUser, D1Database, D1PreparedStatement, Env, jsonResponse } from '../types.ts';
import {
  cleanString,
  isValidDateYMD,
  normalizeWhatsapp,
  parsePositiveInt,
  parsePositiveNumber,
} from '../validation.ts';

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

async function getTransactionDetailById(db: D1Database, id: number) {
  const transaction = await db
    .prepare(
      `SELECT t.*, u.full_name AS created_by_name
       FROM transactions t
       LEFT JOIN users u ON u.id = t.created_by
       WHERE t.id = ?`
    )
    .bind(id)
    .first();

  if (!transaction) return null;

  const [itemsRes, paymentsRes, historyRes] = await Promise.all([
    db.prepare('SELECT * FROM transaction_items WHERE transaction_id = ? ORDER BY id ASC').bind(id).all(),
    db
      .prepare(
        `SELECT p.*, u.full_name AS created_by_name
         FROM payments p
         LEFT JOIN users u ON u.id = p.created_by
         WHERE p.transaction_id = ?
         ORDER BY p.id ASC`
      )
      .bind(id)
      .all(),
    db
      .prepare(
        `SELECT h.*, u.full_name AS changed_by_name
         FROM order_status_history h
         LEFT JOIN users u ON u.id = h.changed_by
         WHERE h.transaction_id = ?
         ORDER BY h.id ASC`
      )
      .bind(id)
      .all(),
  ]);

  return {
    transaction,
    items: itemsRes.results,
    payments: paymentsRes.results,
    status_history: historyRes.results,
  };
}

export async function handleTransactionsRoutes(
  method: string,
  segments: string[],
  request: Request,
  url: URL,
  db: D1Database,
  currentUser: AuthUser
): Promise<Response | null> {
  // GET /api/transactions
  if (method === 'GET' && segments.length === 0) {
    const search = cleanString(url.searchParams.get('search'), 100);
    const orderStatus = cleanString(url.searchParams.get('order_status'), 40);
    const paymentStatus = cleanString(url.searchParams.get('payment_status'), 40);
    const dateFrom = cleanString(url.searchParams.get('date_from'), 20);
    const dateTo = cleanString(url.searchParams.get('date_to'), 20);
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 15));
    const offset = (page - 1) * limit;

    const whereClauses: string[] = ['1=1'];
    const params: Array<string | number> = [];

    if (search) {
      whereClauses.push(
        '(t.invoice_code LIKE ? OR t.customer_name_snapshot LIKE ? OR t.customer_whatsapp_snapshot LIKE ?)'
      );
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
    const countRow = await db
      .prepare(`SELECT COUNT(*) AS total FROM transactions t WHERE ${whereSql}`)
      .bind(...params)
      .first<{ total: number }>();

    const rows = await db
      .prepare(
        `SELECT t.*,
                (SELECT GROUP_CONCAT(ti.service_name_snapshot || ' (' || ti.quantity || ' ' || ti.unit_snapshot || ')', ', ')
                 FROM transaction_items ti WHERE ti.transaction_id = t.id) AS items_summary
         FROM transactions t
         WHERE ${whereSql}
         ORDER BY t.id DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all();

    const total = Number(countRow?.total ?? 0);
    return jsonResponse({
      transactions: rows.results,
      pagination: {
        page,
        limit,
        total,
        total_pages: Math.max(1, Math.ceil(total / limit)),
      },
    });
  }

  // POST /api/transactions/bulk-delete
  if (method === 'POST' && segments.length === 1 && segments[0] === 'bulk-delete') {
    if (currentUser.role !== 'admin') {
      return jsonResponse({ error: 'Akses ditolak. Fitur ini khusus Admin.' }, 403);
    }
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const rawIds = Array.isArray(body?.ids) ? body.ids : [];
    const ids = Array.from(
      new Set(rawIds.map((v) => Number(v)).filter((n) => Number.isInteger(n) && n > 0))
    ).slice(0, 100);

    if (ids.length === 0) {
      return jsonResponse({ error: 'Pilih minimal 1 data transaksi untuk dihapus.' }, 400);
    }

    const placeholders = ids.map(() => '?').join(', ');
    const batchResults = await db.batch([
      db.prepare(`DELETE FROM transaction_items WHERE transaction_id IN (${placeholders})`).bind(...ids),
      db.prepare(`DELETE FROM payments WHERE transaction_id IN (${placeholders})`).bind(...ids),
      db.prepare(`DELETE FROM order_status_history WHERE transaction_id IN (${placeholders})`).bind(...ids),
      db.prepare(`DELETE FROM transactions WHERE id IN (${placeholders})`).bind(...ids),
    ]);

    const deletedCount = Number(batchResults[3]?.meta?.changes ?? 0);
    return jsonResponse({ ok: true, deleted_count: deletedCount });
  }

  // GET /api/transactions/:id
  if (method === 'GET' && segments.length === 1) {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID transaksi tidak valid.' }, 400);
    }
    const detail = await getTransactionDetailById(db, id);
    if (!detail) {
      return jsonResponse({ error: 'Transaksi tidak ditemukan.' }, 404);
    }
    return jsonResponse(detail);
  }

  // POST /api/transactions
  if (method === 'POST' && segments.length === 0) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const idempotencyKey = cleanString(body?.idempotency_key, 100);

    if (idempotencyKey) {
      const existing = await db
        .prepare('SELECT id FROM transactions WHERE idempotency_key = ?')
        .bind(idempotencyKey)
        .first<{ id: number }>();
      if (existing) {
        const detail = await getTransactionDetailById(db, existing.id);
        return jsonResponse({ ...detail, duplicatePrevented: true }, 200);
      }
    }

    const rawItems = Array.isArray(body?.items) ? (body.items as Array<Record<string, unknown>>) : [];
    if (rawItems.length === 0) {
      return jsonResponse({ error: 'Pilih minimal 1 layanan laundry.' }, 400);
    }

    const discount = parsePositiveInt(body?.discount ?? 0, true);
    const extraFee = parsePositiveInt(body?.extra_fee ?? 0, true);
    if (discount === null || extraFee === null) {
      return jsonResponse({ error: 'Diskon dan biaya tambahan harus berupa bilangan bulat >= 0.' }, 400);
    }

    const paymentStatusInput = cleanString(body?.payment_status, 30) || 'Belum Bayar';
    if (!['Belum Bayar', 'DP', 'Lunas'].includes(paymentStatusInput)) {
      return jsonResponse({ error: 'Status pembayaran tidak valid.' }, 400);
    }

    const paymentMethod = cleanString(body?.payment_method, 30) || 'Tunai';
    if (!VALID_PAYMENT_METHODS.has(paymentMethod)) {
      return jsonResponse({ error: 'Metode pembayaran tidak valid.' }, 400);
    }

    const notes = cleanString(body?.notes, 500);
    const estimatedHoursInput = parsePositiveInt(body?.estimated_hours ?? 48, true);
    const customEstimatedDate = cleanString(body?.estimated_completion_date, 30);

    // 1. Validate & resolve items BEFORE any DB writes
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
        return jsonResponse({ error: 'Berat atau jumlah item harus lebih dari 0.' }, 400);
      }

      const svc = await db
        .prepare('SELECT id, name, category, price_integer, unit, estimated_hours FROM services WHERE id = ? AND deleted_at IS NULL')
        .bind(serviceId)
        .first<{
          id: number;
          name: string;
          category: string;
          price_integer: number;
          unit: string;
          estimated_hours: number;
        }>();

      if (!svc) {
        return jsonResponse({ error: 'Layanan tidak ditemukan.' }, 400);
      }

      const customPrice =
        item?.unit_price !== undefined && item?.unit_price !== null
          ? parsePositiveInt(item.unit_price, true)
          : svc.price_integer;

      if (customPrice === null) {
        return jsonResponse({ error: 'Harga satuan layanan tidak valid.' }, 400);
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
      return jsonResponse({ error: 'Diskon tidak boleh melebihi total tagihan.' }, 400);
    }

    const totalAmount = Math.max(0, subtotal - discount + extraFee);

    // 2. Validate payment math BEFORE any DB writes
    let paidAmount = 0;
    let cashReceived = parsePositiveInt(body?.cash_received ?? 0, true) ?? 0;
    let changeAmount = 0;
    let finalPaymentStatus: 'Belum Bayar' | 'DP' | 'Lunas' = 'Belum Bayar';
    let paymentType: 'DP' | 'Penuh' | null = null;

    if (paymentStatusInput === 'Lunas') {
      paidAmount = totalAmount;
      if (paymentMethod === 'Tunai') {
        if (cashReceived < totalAmount) {
          return jsonResponse(
            { error: 'Uang diterima kurang dari total tagihan untuk pembayaran Lunas.' },
            400
          );
        }
        changeAmount = cashReceived - totalAmount;
      } else {
        cashReceived = totalAmount;
        changeAmount = 0;
      }
      finalPaymentStatus = 'Lunas';
      if (paidAmount > 0) paymentType = 'Penuh';
    } else if (paymentStatusInput === 'DP') {
      const dpAmount = parsePositiveInt(body?.paid_amount, false);
      if (dpAmount === null) {
        return jsonResponse({ error: 'Nominal DP harus lebih dari Rp 0.' }, 400);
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
            return jsonResponse({ error: 'Uang diterima kurang dari nominal DP.' }, 400);
          }
          cashReceived = received;
          changeAmount = received - dpAmount;
        } else {
          cashReceived = dpAmount;
        }
      }
    } else {
      paidAmount = 0;
      cashReceived = 0;
      changeAmount = 0;
      finalPaymentStatus = totalAmount === 0 ? 'Lunas' : 'Belum Bayar';
    }

    const remainingAmount = Math.max(0, totalAmount - paidAmount);

    // 3. Resolve or create customer
    let customerId = Number(body?.customer_id) || 0;
    let customerName = '';
    let customerWhatsapp = '';
    let customerAddress = '';

    if (customerId > 0) {
      const cust = await db
        .prepare('SELECT id, name, whatsapp, address FROM customers WHERE id = ? AND deleted_at IS NULL')
        .bind(customerId)
        .first<{ id: number; name: string; whatsapp: string; address: string }>();
      if (!cust) {
        return jsonResponse({ error: 'Pelanggan yang dipilih tidak ditemukan.' }, 400);
      }
      customerName = cust.name;
      customerWhatsapp = cust.whatsapp;
      customerAddress = cust.address;
    } else {
      const newCust = (body?.new_customer || {}) as Record<string, unknown>;
      const name = cleanString(newCust?.name, 120);
      const whatsapp = normalizeWhatsapp(newCust?.whatsapp);
      const address = cleanString(newCust?.address, 300);
      if (!name || name.length < 2) {
        return jsonResponse(
          { error: 'Pilih pelanggan atau isi nama pelanggan baru minimal 2 karakter.' },
          400
        );
      }
      const custRes = await db
        .prepare('INSERT INTO customers (name, whatsapp, address, notes) VALUES (?, ?, ?, ?)')
        .bind(name, whatsapp, address, '')
        .run();
      customerId = Number(custRes.meta.last_row_id);
      customerName = name;
      customerWhatsapp = whatsapp;
      customerAddress = address;
    }

    // 4. Generate invoice code & WIB dates
    const settings = await db
      .prepare('SELECT invoice_prefix FROM business_settings WHERE id = 1')
      .first<{ invoice_prefix: string }>();
    const prefix = (settings?.invoice_prefix || 'PLMY').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'PLMY';
    const now = new Date();
    const wib = getWibShiftedDate(now);
    const ymd = `${wib.getUTCFullYear()}${String(wib.getUTCMonth() + 1).padStart(2, '0')}${String(wib.getUTCDate()).padStart(2, '0')}`;
    const codePattern = `${prefix}-${ymd}-%`;
    const lastInvoice = await db
      .prepare('SELECT invoice_code FROM transactions WHERE invoice_code LIKE ? ORDER BY id DESC LIMIT 1')
      .bind(codePattern)
      .first<{ invoice_code: string }>();

    let seq = 1;
    if (lastInvoice?.invoice_code) {
      const lastPart = lastInvoice.invoice_code.split('-').pop();
      const parsedSeq = Number(lastPart);
      if (Number.isInteger(parsedSeq) && parsedSeq > 0) {
        seq = parsedSeq + 1;
      }
    }

    const entryDateStr = formatWibDateTime(now);
    let estimatedCompletionStr = '';
    if (customEstimatedDate) {
      const parsedEst = new Date(customEstimatedDate);
      if (!Number.isNaN(parsedEst.getTime())) {
        estimatedCompletionStr = formatWibDateTime(parsedEst);
      }
    }
    if (!estimatedCompletionStr) {
      const hoursToAdd = estimatedHoursInput && estimatedHoursInput > 0 ? estimatedHoursInput : maxServiceHours || 48;
      const estDate = new Date(now.getTime() + hoursToAdd * 60 * 60 * 1000);
      estimatedCompletionStr = formatWibDateTime(estDate);
    }

    let txId = 0;
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const invoiceCode = `${prefix}-${ymd}-${String(seq + attempt).padStart(4, '0')}`;
      try {
        const txResult = await db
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
          .bind(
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
            currentUser.id
          )
          .run();

        txId = Number(txResult.meta.last_row_id);
        break;
      } catch (err) {
        const msg = err instanceof Error ? err.message : '';
        if (msg.includes('UNIQUE constraint failed') && msg.includes('invoice_code') && attempt < 4) {
          continue;
        }
        if (msg.includes('UNIQUE constraint failed') && msg.includes('idempotency_key') && idempotencyKey) {
          const existing = await db
            .prepare('SELECT id FROM transactions WHERE idempotency_key = ?')
            .bind(idempotencyKey)
            .first<{ id: number }>();
          if (existing) {
            const detail = await getTransactionDetailById(db, existing.id);
            return jsonResponse({ ...detail, duplicatePrevented: true }, 200);
          }
        }
        throw err;
      }
    }

    if (!txId) {
      return jsonResponse({ error: 'Gagal menyimpan transaksi.' }, 500);
    }

    const childStatements: D1PreparedStatement[] = preparedItems.map((item) =>
      db
        .prepare(
          `INSERT INTO transaction_items (
            transaction_id, service_id, service_name_snapshot, category_snapshot,
            unit_snapshot, quantity, unit_price, line_total
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          txId,
          item.service_id,
          item.service_name_snapshot,
          item.category_snapshot,
          item.unit_snapshot,
          item.quantity,
          item.unit_price,
          item.line_total
        )
    );

    if (paidAmount > 0 && paymentType) {
      childStatements.push(
        db
          .prepare(
            `INSERT INTO payments (
              transaction_id, amount, cash_received, change_amount,
              payment_method, payment_type, notes, paid_at, created_by
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            txId,
            paidAmount,
            cashReceived,
            changeAmount,
            paymentMethod,
            paymentType,
            paymentType === 'DP' ? 'Pembayaran uang muka (DP)' : 'Pembayaran lunas di kasir',
            entryDateStr,
            currentUser.id
          )
      );
    }

    childStatements.push(
      db
        .prepare(
          `INSERT INTO order_status_history (transaction_id, previous_status, new_status, note, changed_by)
           VALUES (?, NULL, 'Menunggu', 'Pesanan masuk di kasir', ?)`
        )
        .bind(txId, currentUser.id)
    );

    try {
      await db.batch(childStatements);
    } catch (err) {
      await db.prepare('DELETE FROM transactions WHERE id = ?').bind(txId).run().catch(() => {});
      throw err;
    }

    const detail = await getTransactionDetailById(db, txId);
    return jsonResponse(detail, 201);
  }

  // PATCH /api/transactions/:id/status
  if (method === 'PATCH' && segments.length === 2 && segments[1] === 'status') {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID transaksi tidak valid.' }, 400);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const newStatus = cleanString(body?.order_status, 40);
    const note = cleanString(body?.note, 300);

    if (!(VALID_ORDER_STATUSES as readonly string[]).includes(newStatus) || newStatus === 'Dibatalkan') {
      return jsonResponse(
        { error: 'Status pesanan tidak valid. Gunakan fitur pembatalan khusus untuk membatalkan pesanan.' },
        400
      );
    }

    const existing = await db
      .prepare('SELECT id, order_status, completed_date FROM transactions WHERE id = ?')
      .bind(id)
      .first<{ id: number; order_status: string; completed_date: string | null }>();

    if (!existing) {
      return jsonResponse({ error: 'Transaksi tidak ditemukan.' }, 404);
    }
    if (existing.order_status === 'Dibatalkan') {
      return jsonResponse({ error: 'Pesanan yang sudah dibatalkan tidak dapat diubah statusnya.' }, 400);
    }
    if (existing.order_status === newStatus) {
      return jsonResponse(await getTransactionDetailById(db, id));
    }

    const setCompleted =
      newStatus === 'Siap Diambil' || newStatus === 'Sudah Diambil'
        ? existing.completed_date || formatWibDateTime(new Date())
        : existing.completed_date;

    await db.batch([
      db
        .prepare(
          `UPDATE transactions
           SET order_status = ?, completed_date = ?, updated_at = datetime('now', '+7 hours')
           WHERE id = ?`
        )
        .bind(newStatus, setCompleted, id),
      db
        .prepare(
          `INSERT INTO order_status_history (transaction_id, previous_status, new_status, note, changed_by)
           VALUES (?, ?, ?, ?, ?)`
        )
        .bind(id, existing.order_status, newStatus, note || `Status diperbarui ke ${newStatus}`, currentUser.id),
    ]);

    return jsonResponse(await getTransactionDetailById(db, id));
  }

  // POST /api/transactions/:id/cancel
  if (method === 'POST' && segments.length === 2 && segments[1] === 'cancel') {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID transaksi tidak valid.' }, 400);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const reason = cleanString(body?.reason, 300);
    if (!reason || reason.length < 3) {
      return jsonResponse({ error: 'Alasan pembatalan wajib diisi minimal 3 karakter.' }, 400);
    }

    const existing = await db
      .prepare('SELECT id, order_status FROM transactions WHERE id = ?')
      .bind(id)
      .first<{ id: number; order_status: string }>();

    if (!existing) {
      return jsonResponse({ error: 'Transaksi tidak ditemukan.' }, 404);
    }
    if (existing.order_status === 'Dibatalkan') {
      return jsonResponse({ error: 'Transaksi ini sudah dibatalkan sebelumnya.' }, 400);
    }
    if (existing.order_status === 'Sudah Diambil') {
      return jsonResponse({ error: 'Transaksi yang sudah diambil pelanggan tidak dapat dibatalkan.' }, 400);
    }

    await db.batch([
      db
        .prepare(
          `UPDATE transactions
           SET order_status = 'Dibatalkan', remaining_amount = 0, cancel_reason = ?, updated_at = datetime('now', '+7 hours')
           WHERE id = ?`
        )
        .bind(reason, id),
      db
        .prepare(
          `INSERT INTO order_status_history (transaction_id, previous_status, new_status, note, changed_by)
           VALUES (?, ?, 'Dibatalkan', ?, ?)`
        )
        .bind(id, existing.order_status, `Dibatalkan: ${reason}`, currentUser.id),
    ]);

    return jsonResponse(await getTransactionDetailById(db, id));
  }

  // DELETE /api/transactions/:id
  if (method === 'DELETE' && segments.length === 1) {
    if (currentUser.role !== 'admin') {
      return jsonResponse({ error: 'Akses ditolak. Fitur ini khusus Admin.' }, 403);
    }
    const id = Number(segments[0]);
    if (!Number.isInteger(id) || id <= 0) {
      return jsonResponse({ error: 'ID transaksi tidak valid.' }, 400);
    }

    const batchResults = await db.batch([
      db.prepare('DELETE FROM transaction_items WHERE transaction_id = ?').bind(id),
      db.prepare('DELETE FROM payments WHERE transaction_id = ?').bind(id),
      db.prepare('DELETE FROM order_status_history WHERE transaction_id = ?').bind(id),
      db.prepare('DELETE FROM transactions WHERE id = ?').bind(id),
    ]);

    if (Number(batchResults[3]?.meta?.changes ?? 0) === 0) {
      return jsonResponse({ error: 'Transaksi tidak ditemukan.' }, 404);
    }
    return jsonResponse({ ok: true, id });
  }

  return null;
}

export async function handlePaymentsRoutes(
  method: string,
  segments: string[],
  request: Request,
  url: URL,
  db: D1Database,
  currentUser: AuthUser,
  env: Env
): Promise<Response | null> {
  if (method === 'GET' && segments.length === 0) {
    const search = cleanString(url.searchParams.get('search'), 100);
    const paymentMethod = cleanString(url.searchParams.get('payment_method') || url.searchParams.get('method'), 30);
    const dateFrom = cleanString(url.searchParams.get('date_from'), 20);
    const dateTo = cleanString(url.searchParams.get('date_to'), 20);
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const offset = (page - 1) * limit;

    const whereClauses: string[] = ['1=1'];
    const params: Array<string | number> = [];
    if (search) {
      whereClauses.push('(t.invoice_code LIKE ? OR t.customer_name_snapshot LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (paymentMethod && VALID_PAYMENT_METHODS.has(paymentMethod)) {
      whereClauses.push('p.payment_method = ?');
      params.push(paymentMethod);
    }
    if (dateFrom && isValidDateYMD(dateFrom)) {
      whereClauses.push('date(p.paid_at) >= ?');
      params.push(dateFrom);
    }
    if (dateTo && isValidDateYMD(dateTo)) {
      whereClauses.push('date(p.paid_at) <= ?');
      params.push(dateTo);
    }

    const whereSql = whereClauses.join(' AND ');
    const receivableWhere: string[] = ["t.remaining_amount > 0", "t.order_status != 'Dibatalkan'"];
    const receivableParams: Array<string | number> = [];
    if (search) {
      receivableWhere.push('(t.invoice_code LIKE ? OR t.customer_name_snapshot LIKE ?)');
      receivableParams.push(`%${search}%`, `%${search}%`);
    }
    const receivableWhereSql = receivableWhere.join(' AND ');

    const [paymentSummary, paymentRows, receivableSummary, receivableRows] = await Promise.all([
      db.prepare(
        `SELECT COUNT(*) AS total_count,
                COALESCE(SUM(CASE WHEN t.order_status != 'Dibatalkan' THEN p.amount ELSE 0 END), 0) AS total_collected
         FROM payments p
         JOIN transactions t ON t.id = p.transaction_id
         WHERE ${whereSql}`
      ).bind(...params).first<{ total_count: number; total_collected: number }>(),
      db.prepare(
        `SELECT p.*, t.invoice_code, t.customer_name_snapshot, t.customer_whatsapp_snapshot,
                t.total_amount, t.paid_amount, t.remaining_amount, t.payment_status, t.order_status,
                u.full_name AS created_by_name
         FROM payments p
         JOIN transactions t ON t.id = p.transaction_id
         LEFT JOIN users u ON u.id = p.created_by
         WHERE ${whereSql}
         ORDER BY p.id DESC
         LIMIT ? OFFSET ?`
      ).bind(...params, limit, offset).all(),
      db.prepare(
        `SELECT COUNT(*) AS unpaid_orders_count,
                COALESCE(SUM(t.remaining_amount), 0) AS total_receivables
         FROM transactions t
         WHERE ${receivableWhereSql}`
      ).bind(...receivableParams).first<{ unpaid_orders_count: number; total_receivables: number }>(),
      db.prepare(
        `SELECT t.*
         FROM transactions t
         WHERE ${receivableWhereSql}
         ORDER BY t.estimated_completion_date ASC, t.id DESC`
      ).bind(...receivableParams).all(),
    ]);

    const totalCount = Number(paymentSummary?.total_count ?? 0);
    return jsonResponse({
      payments: paymentRows.results,
      receivables: receivableRows.results,
      summary: {
        total_receivables: Number(receivableSummary?.total_receivables ?? 0),
        unpaid_orders_count: Number(receivableSummary?.unpaid_orders_count ?? 0),
        total_collected: Number(paymentSummary?.total_collected ?? 0),
      },
      pagination: {
        page,
        limit,
        total: totalCount,
        total_pages: Math.max(1, Math.ceil(totalCount / limit)),
      },
    });
  }

  if (method === 'POST' && segments.length === 0) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const transactionId = Number(body?.transaction_id);
    const amountInput = parsePositiveInt(body?.amount, false);
    const paymentMethod = cleanString(body?.payment_method, 30) || 'Tunai';
    const notes = cleanString(body?.notes, 300);
    const cashReceivedInput = parsePositiveInt(body?.cash_received ?? 0, true) ?? 0;

    if (!Number.isInteger(transactionId)) {
      return jsonResponse({ error: 'ID transaksi tidak valid.' }, 400);
    }
    if (amountInput === null) {
      return jsonResponse({ error: 'Nominal pembayaran harus lebih dari Rp 0.' }, 400);
    }
    if (!VALID_PAYMENT_METHODS.has(paymentMethod)) {
      return jsonResponse({ error: 'Metode pembayaran tidak valid.' }, 400);
    }

    const tx = await db
      .prepare('SELECT id, total_amount, paid_amount, remaining_amount, payment_status, order_status FROM transactions WHERE id = ?')
      .bind(transactionId)
      .first<{
        id: number;
        total_amount: number;
        paid_amount: number;
        remaining_amount: number;
        payment_status: string;
        order_status: string;
      }>();

    if (!tx) {
      return jsonResponse({ error: 'Transaksi tidak ditemukan.' }, 404);
    }
    if (tx.order_status === 'Dibatalkan') {
      return jsonResponse({ error: 'Tidak dapat mencatat pembayaran untuk pesanan yang dibatalkan.' }, 400);
    }
    if (tx.remaining_amount <= 0 || tx.payment_status === 'Lunas') {
      return jsonResponse({ error: 'Transaksi ini sudah Lunas.' }, 400);
    }

    const appliedAmount = Math.min(amountInput, tx.remaining_amount);
    let cashReceived = appliedAmount;
    let changeAmount = 0;

    if (paymentMethod === 'Tunai') {
      const received = cashReceivedInput > 0 ? cashReceivedInput : amountInput;
      if (received < appliedAmount) {
        return jsonResponse({ error: 'Uang diterima tidak boleh kurang dari nominal pembayaran.' }, 400);
      }
      cashReceived = received;
      changeAmount = received - appliedAmount;
    }

    const newPaidAmount = tx.paid_amount + appliedAmount;
    const newRemainingAmount = Math.max(0, tx.total_amount - newPaidAmount);
    const newPaymentStatus = newRemainingAmount === 0 ? 'Lunas' : 'DP';
    const paymentType = newRemainingAmount === 0 ? 'Pelunasan' : tx.paid_amount === 0 ? 'DP' : 'Sebagian';
    const paidAt = formatWibDateTime(new Date());

    await db.batch([
      db
        .prepare(
          `INSERT INTO payments (
            transaction_id, amount, cash_received, change_amount,
            payment_method, payment_type, notes, paid_at, created_by
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          tx.id,
          appliedAmount,
          cashReceived,
          changeAmount,
          paymentMethod,
          paymentType,
          notes || (paymentType === 'Pelunasan' ? 'Pelunasan sisa tagihan' : 'Pembayaran cicilan/DP'),
          paidAt,
          currentUser.id
        ),
      db
        .prepare(
          `UPDATE transactions
           SET paid_amount = ?, remaining_amount = ?, change_amount = ?, payment_status = ?, updated_at = datetime('now', '+7 hours')
           WHERE id = ?`
        )
        .bind(newPaidAmount, newRemainingAmount, changeAmount, newPaymentStatus, tx.id),
    ]);

    const updatedTx = await db.prepare('SELECT * FROM transactions WHERE id = ?').bind(tx.id).first();
    const paymentsList = await db
      .prepare('SELECT * FROM payments WHERE transaction_id = ? ORDER BY id ASC')
      .bind(tx.id)
      .all();

    return jsonResponse({ transaction: updatedTx, payments: paymentsList.results }, 201);
  }

  return null;
}

export async function handleExpensesRoutes(
  method: string,
  segments: string[],
  request: Request,
  url: URL,
  db: D1Database,
  currentUser: AuthUser,
  env: Env
): Promise<Response | null> {
  if (method === 'GET' && segments.length === 0) {
    const search = cleanString(url.searchParams.get('search'), 100);
    const category = cleanString(url.searchParams.get('category'), 60);
    const dateFrom = cleanString(url.searchParams.get('date_from'), 20);
    const dateTo = cleanString(url.searchParams.get('date_to'), 20);
    const page = Math.max(1, Number(url.searchParams.get('page')) || 1);
    const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit')) || 20));
    const offset = (page - 1) * limit;

    const whereClauses: string[] = ['1=1'];
    const params: Array<string | number> = [];

    if (search) {
      whereClauses.push('(e.description LIKE ? OR e.category LIKE ?)');
      params.push(`%${search}%`, `%${search}%`);
    }
    if (category && VALID_EXPENSE_CATEGORIES.has(category)) {
      whereClauses.push('e.category = ?');
      params.push(category);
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
    const summary = await db
      .prepare(`SELECT COUNT(*) AS total_count, COALESCE(SUM(amount), 0) AS total_amount FROM expenses e WHERE ${whereSql}`)
      .bind(...params)
      .first<{ total_count: number; total_amount: number }>();

    const rows = await db
      .prepare(
        `SELECT e.*, u.full_name AS created_by_name
         FROM expenses e
         LEFT JOIN users u ON u.id = e.created_by
         WHERE ${whereSql}
         ORDER BY e.expense_date DESC, e.id DESC
         LIMIT ? OFFSET ?`
      )
      .bind(...params, limit, offset)
      .all();

    const totalCount = Number(summary?.total_count ?? 0);
    return jsonResponse({
      expenses: rows.results,
      summary: {
        total_count: totalCount,
        total_amount: Number(summary?.total_amount ?? 0),
      },
      pagination: {
        page,
        limit,
        total: totalCount,
        total_pages: Math.max(1, Math.ceil(totalCount / limit)),
      },
    });
  }

  if (method === 'POST' && segments.length === 0) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const expenseDate = cleanString(body?.expense_date, 20);
    const category = cleanString(body?.category, 60);
    const amount = parsePositiveInt(body?.amount, false);
    const description = cleanString(body?.description, 400);
    const receiptBase64 = typeof body?.receipt_image === 'string' ? body.receipt_image : '';

    if (!isValidDateYMD(expenseDate)) {
      return jsonResponse({ error: 'Tanggal pengeluaran wajib diisi (YYYY-MM-DD).' }, 400);
    }
    if (!VALID_EXPENSE_CATEGORIES.has(category)) {
      return jsonResponse({ error: 'Kategori pengeluaran tidak valid.' }, 400);
    }
    if (amount === null) {
      return jsonResponse({ error: 'Nominal pengeluaran harus lebih dari Rp 0.' }, 400);
    }

    let receiptPath: string | null = null;
    if (receiptBase64) {
      try {
        const stored = await saveImageToR2(env, receiptBase64, 'receipts');
        receiptPath = `/api/files/${stored.slice(3)}`;
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Gagal menyimpan bukti pengeluaran ke R2.' }, 400);
      }
    }

    const result = await db
      .prepare(
        `INSERT INTO expenses (expense_date, category, amount, description, receipt_path, created_by)
         VALUES (?, ?, ?, ?, ?, ?)`
      )
      .bind(expenseDate, category, amount, description, receiptPath, currentUser.id)
      .run();

    const created = await db
      .prepare('SELECT * FROM expenses WHERE id = ?')
      .bind(Number(result.meta.last_row_id))
      .first();
    return jsonResponse({ expense: created }, 201);
  }

  if (method === 'PUT' && segments.length === 1) {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID pengeluaran tidak valid.' }, 400);
    }

    const existing = await db
      .prepare('SELECT id, receipt_path FROM expenses WHERE id = ?')
      .bind(id)
      .first<{ id: number; receipt_path: string | null }>();
    if (!existing) {
      return jsonResponse({ error: 'Data pengeluaran tidak ditemukan.' }, 404);
    }

    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const expenseDate = cleanString(body?.expense_date, 20);
    const category = cleanString(body?.category, 60);
    const amount = parsePositiveInt(body?.amount, false);
    const description = cleanString(body?.description, 400);
    const receiptBase64 = typeof body?.receipt_image === 'string' ? body.receipt_image : '';
    const removeReceipt = body?.remove_receipt === true;

    if (!isValidDateYMD(expenseDate)) {
      return jsonResponse({ error: 'Tanggal pengeluaran wajib diisi (YYYY-MM-DD).' }, 400);
    }
    if (!VALID_EXPENSE_CATEGORIES.has(category)) {
      return jsonResponse({ error: 'Kategori pengeluaran tidak valid.' }, 400);
    }
    if (amount === null) {
      return jsonResponse({ error: 'Nominal pengeluaran harus lebih dari Rp 0.' }, 400);
    }

    let receiptPath = removeReceipt ? null : existing.receipt_path;
    let uploadedReceiptPath: string | null = null;
    if (receiptBase64) {
      try {
        uploadedReceiptPath = await saveImageToR2(env, receiptBase64, 'receipts');
        receiptPath = `/api/files/${uploadedReceiptPath.slice(3)}`;
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Gagal menyimpan bukti pengeluaran ke R2.' }, 400);
      }
    }

    await db
      .prepare(
        `UPDATE expenses
         SET expense_date = ?, category = ?, amount = ?, description = ?, receipt_path = ?, updated_at = datetime('now', '+7 hours')
         WHERE id = ?`
      )
      .bind(expenseDate, category, amount, description, receiptPath, id)
      .run();

    if ((removeReceipt || uploadedReceiptPath) && existing.receipt_path) {
      await deleteImageFromR2(env, existing.receipt_path);
    }
    const updated = await db.prepare('SELECT * FROM expenses WHERE id = ?').bind(id).first();
    return jsonResponse({ expense: updated });
  }

  if (method === 'DELETE' && segments.length === 1) {
    const id = Number(segments[0]);
    if (!Number.isInteger(id)) {
      return jsonResponse({ error: 'ID pengeluaran tidak valid.' }, 400);
    }

    const existing = await db.prepare('SELECT id, receipt_path FROM expenses WHERE id = ?').bind(id).first<{ id: number; receipt_path: string | null }>();
    if (!existing) {
      return jsonResponse({ error: 'Data pengeluaran tidak ditemukan.' }, 404);
    }

    await db.prepare('DELETE FROM expenses WHERE id = ?').bind(id).run();
    await deleteImageFromR2(env, existing.receipt_path);
    return jsonResponse({ ok: true });
  }

  return null;
}

function fmtUtcYmd(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function resolveWibDateRange(preset: string, customFrom: string, customTo: string): { from: string; to: string } {
  const wib = getWibShiftedDate(new Date());
  const today = formatWibYMD(new Date());

  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = new Date(wib.getTime());
      y.setUTCDate(y.getUTCDate() - 1);
      const ymd = fmtUtcYmd(y);
      return { from: ymd, to: ymd };
    }
    case 'week': {
      const start = new Date(wib.getTime());
      const day = start.getUTCDay();
      const diff = day === 0 ? 6 : day - 1;
      start.setUTCDate(start.getUTCDate() - diff);
      return { from: fmtUtcYmd(start), to: today };
    }
    case 'month': {
      const start = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), 1));
      return { from: fmtUtcYmd(start), to: today };
    }
    case 'year': {
      const start = new Date(Date.UTC(wib.getUTCFullYear(), 0, 1));
      return { from: fmtUtcYmd(start), to: today };
    }
    case 'custom': {
      if (isValidDateYMD(customFrom) && isValidDateYMD(customTo)) {
        return customFrom <= customTo ? { from: customFrom, to: customTo } : { from: customTo, to: customFrom };
      }
      const start = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), 1));
      return { from: fmtUtcYmd(start), to: today };
    }
    default: {
      const start = new Date(Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), 1));
      return { from: fmtUtcYmd(start), to: today };
    }
  }
}

export async function handleReportsRoute(url: URL, db: D1Database): Promise<Response> {
  const preset = cleanString(url.searchParams.get('preset'), 20) || 'month';
  const customFrom = cleanString(url.searchParams.get('date_from'), 20);
  const customTo = cleanString(url.searchParams.get('date_to'), 20);
  const { from, to } = resolveWibDateRange(preset, customFrom, customTo);

  const [
    orderStats,
    globalReceivables,
    paymentStats,
    expenseStats,
    seriesRes,
    topServicesRes,
    topCustomersRes,
    expenseByCategoryRes,
    transactionsLedgerRes,
  ] = await Promise.all([
    db
      .prepare(
        `SELECT
          COUNT(*) AS total_transactions,
          COALESCE(SUM(total_amount), 0) AS gross_order_value,
          COALESCE(SUM(remaining_amount), 0) AS period_receivables
         FROM transactions
         WHERE date(entry_date) BETWEEN ? AND ?
           AND order_status != 'Dibatalkan'`
      )
      .bind(from, to)
      .first<{
        total_transactions: number;
        gross_order_value: number;
        period_receivables: number;
      }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(remaining_amount), 0) AS total_receivables
         FROM transactions
         WHERE order_status != 'Dibatalkan' AND remaining_amount > 0`
      )
      .first<{ total_receivables: number }>(),
    db
      .prepare(
        `SELECT
          COALESCE(SUM(p.amount), 0) AS actual_revenue,
          COALESCE(SUM(CASE WHEN t.payment_status = 'Lunas' THEN p.amount ELSE 0 END), 0) AS total_lunas_payments,
          COALESCE(SUM(CASE WHEN p.payment_type IN ('DP', 'Sebagian') OR t.payment_status = 'DP' THEN p.amount ELSE 0 END), 0) AS total_dp_payments
         FROM payments p
         JOIN transactions t ON t.id = p.transaction_id
         WHERE date(p.paid_at) BETWEEN ? AND ?
           AND t.order_status != 'Dibatalkan'`
      )
      .bind(from, to)
      .first<{
        actual_revenue: number;
        total_lunas_payments: number;
        total_dp_payments: number;
      }>(),
    db
      .prepare(
        `SELECT COALESCE(SUM(amount), 0) AS total_expenses
         FROM expenses
         WHERE expense_date BETWEEN ? AND ?`
      )
      .bind(from, to)
      .first<{ total_expenses: number }>(),
    db
      .prepare(
        `WITH RECURSIVE dates(d) AS (
          SELECT ?
          UNION ALL
          SELECT date(d, '+1 day') FROM dates WHERE d < ?
        )
        SELECT
          dates.d AS date,
          COALESCE((
            SELECT SUM(p.amount)
            FROM payments p
            JOIN transactions t ON t.id = p.transaction_id
            WHERE date(p.paid_at) = dates.d AND t.order_status != 'Dibatalkan'
          ), 0) AS revenue,
          COALESCE((
            SELECT SUM(e.amount)
            FROM expenses e
            WHERE e.expense_date = dates.d
          ), 0) AS expense
        FROM dates`
      )
      .bind(from, to)
      .all<{ date: string; revenue: number; expense: number }>(),
    db
      .prepare(
        `SELECT
          ti.service_name_snapshot AS service_name,
          ti.category_snapshot AS category,
          ti.unit_snapshot AS unit,
          COUNT(DISTINCT ti.transaction_id) AS order_count,
          ROUND(SUM(ti.quantity), 2) AS total_quantity,
          COALESCE(SUM(ti.line_total), 0) AS total_value
         FROM transaction_items ti
         JOIN transactions t ON t.id = ti.transaction_id
         WHERE date(t.entry_date) BETWEEN ? AND ?
           AND t.order_status != 'Dibatalkan'
         GROUP BY ti.service_id, ti.service_name_snapshot, ti.unit_snapshot
         ORDER BY total_value DESC
         LIMIT 10`
      )
      .bind(from, to)
      .all(),
    db
      .prepare(
        `SELECT
          t.customer_id,
          t.customer_name_snapshot AS customer_name,
          t.customer_whatsapp_snapshot AS whatsapp,
          COUNT(*) AS transaction_count,
          COALESCE(SUM(t.total_amount), 0) AS total_order_value,
          COALESCE(SUM(t.paid_amount), 0) AS total_paid,
          COALESCE(SUM(t.remaining_amount), 0) AS total_unpaid
         FROM transactions t
         WHERE date(t.entry_date) BETWEEN ? AND ?
           AND t.order_status != 'Dibatalkan'
         GROUP BY t.customer_id, t.customer_name_snapshot
         ORDER BY total_paid DESC, transaction_count DESC
         LIMIT 10`
      )
      .bind(from, to)
      .all(),
    db
      .prepare(
        `SELECT category, COUNT(*) AS item_count, COALESCE(SUM(amount), 0) AS total_amount
         FROM expenses
         WHERE expense_date BETWEEN ? AND ?
         GROUP BY category
         ORDER BY total_amount DESC`
      )
      .bind(from, to)
      .all(),
    db
      .prepare(
        `SELECT
          t.invoice_code, t.entry_date, t.customer_name_snapshot,
          t.total_amount, t.paid_amount, t.remaining_amount,
          t.payment_status, t.order_status
         FROM transactions t
         WHERE date(t.entry_date) BETWEEN ? AND ?
         ORDER BY t.id DESC`
      )
      .bind(from, to)
      .all(),
  ]);

  const actualRevenue = Number(paymentStats?.actual_revenue ?? 0);
  const totalExpenses = Number(expenseStats?.total_expenses ?? 0);
  const netIncome = actualRevenue - totalExpenses;

  const chartSeries = seriesRes.results.map((row) => ({
    ...row,
    net_profit: Number(row.revenue) - Number(row.expense),
  }));

  return jsonResponse({
    range: { preset, from, to },
    summary: {
      gross_order_value: Number(orderStats?.gross_order_value ?? 0),
      actual_revenue: actualRevenue,
      total_expenses: totalExpenses,
      net_income: netIncome,
      total_transactions: Number(orderStats?.total_transactions ?? 0),
      total_receivables: Number(globalReceivables?.total_receivables ?? 0),
      period_receivables: Number(orderStats?.period_receivables ?? 0),
      total_lunas_payments: Number(paymentStats?.total_lunas_payments ?? 0),
      total_dp_payments: Number(paymentStats?.total_dp_payments ?? 0),
    },
    chart_series: chartSeries,
    top_services: topServicesRes.results,
    top_customers: topCustomersRes.results,
    expense_by_category: expenseByCategoryRes.results,
    transactions_ledger: transactionsLedgerRes.results,
  });
}
