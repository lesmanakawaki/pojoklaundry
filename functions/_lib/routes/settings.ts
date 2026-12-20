import { extractBearerToken } from '../auth.ts';
import { buildInstallerKitZipBytes, buildInstallerWorkflowYaml } from '../installer-kit.ts';
import { AuthUser, D1Database, D1PreparedStatement, Env, jsonResponse } from '../types.ts';
import { cleanString } from '../validation.ts';
import { deleteImageFromR2, saveImageToR2 } from '../r2.ts';

function decodeBase64ToText(raw: string): string {
  const cleaned = raw.includes(',') ? raw.split(',').pop() || '' : raw;
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

export async function handleSettingsRoutes(
  method: string,
  segments: string[],
  request: Request,
  url: URL,
  db: D1Database,
  env: Env,
  currentUser: AuthUser | null
): Promise<Response | null> {
  // Public settings subset
  if (method === 'GET' && segments.length === 1 && segments[0] === 'public') {
    const settings = await db
      .prepare('SELECT business_name, tagline, logo_path FROM business_settings WHERE id = 1')
      .first();
    return jsonResponse({ settings });
  }

  if (!currentUser) {
    return jsonResponse({ error: 'Sesi login tidak valid atau telah berakhir. Silakan login kembali.' }, 401);
  }

  // GET /api/settings
  if (method === 'GET' && segments.length === 0) {
    const settings = await db.prepare('SELECT * FROM business_settings WHERE id = 1').first();
    return jsonResponse({ settings });
  }

  // Admin-only routes below
  if (currentUser.role !== 'admin') {
    return jsonResponse({ error: 'Akses ditolak. Fitur ini khusus Admin.' }, 403);
  }

  // PUT /api/settings
  if (method === 'PUT' && segments.length === 0) {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const existing = await db
      .prepare('SELECT * FROM business_settings WHERE id = 1')
      .first<{ logo_path: string | null }>();

    const businessName = cleanString(body?.business_name, 120) || 'Pojok Laundry Mbak Yun';
    const tagline = cleanString(body?.tagline, 150) || 'Bersih, Wangi, Harga Bersahabat';
    const address = cleanString(body?.address, 300);
    const whatsapp = cleanString(body?.whatsapp, 30);
    const description = cleanString(body?.description, 500);
    const operatingHours = cleanString(body?.operating_hours, 120);
    const invoicePrefix =
      cleanString(body?.invoice_prefix, 12)
        .replace(/[^A-Za-z0-9]/g, '')
        .toUpperCase() || 'PLMY';
    const dateFormat = cleanString(body?.date_format, 30) || 'dd MMM yyyy';
    const currencyCode = cleanString(body?.currency_code, 10) || 'IDR';
    const defaultPaperSize = ['58mm', '80mm', 'A5'].includes(String(body?.default_paper_size))
      ? String(body.default_paper_size)
      : '80mm';
    const invoiceFooterNote = cleanString(body?.invoice_footer_note, 300);

    let logoPath = body?.remove_logo === true ? null : existing?.logo_path ?? null;
    let uploadedLogoPath: string | null = null;
    if (typeof body?.logo_image === 'string' && body.logo_image.length > 0) {
      try {
        uploadedLogoPath = await saveImageToR2(env, body.logo_image, 'logos');
        logoPath = `/api/files/${uploadedLogoPath.slice(3)}`;
      } catch (err) {
        return jsonResponse({ error: err instanceof Error ? err.message : 'Gagal menyimpan logo ke R2.' }, 400);
      }
    }

    await db
      .prepare(
        `UPDATE business_settings
         SET business_name = ?, tagline = ?, logo_path = ?, address = ?, whatsapp = ?,
             description = ?, operating_hours = ?, invoice_prefix = ?, date_format = ?,
             currency_code = ?, default_paper_size = ?, invoice_footer_note = ?,
             updated_at = datetime('now', '+7 hours')
         WHERE id = 1`
      )
      .bind(
        businessName,
        tagline,
        logoPath,
        address,
        whatsapp,
        description,
        operatingHours,
        invoicePrefix,
        dateFormat,
        currencyCode,
        defaultPaperSize,
        invoiceFooterNote
      )
      .run();

    if ((body?.remove_logo === true || uploadedLogoPath) && existing?.logo_path) {
      await deleteImageFromR2(env, existing.logo_path);
    }
    const updated = await db.prepare('SELECT * FROM business_settings WHERE id = 1').first();
    return jsonResponse({ settings: updated });
  }

  // GET /api/settings/backup (JSON backup of all D1 tables)
  if (method === 'GET' && segments.length === 1 && segments[0] === 'backup') {
    const [
      users,
      customers,
      services,
      transactions,
      transaction_items,
      payments,
      expenses,
      order_status_history,
      business_settings,
    ] = await Promise.all([
      db.prepare('SELECT * FROM users ORDER BY id ASC').all(),
      db.prepare('SELECT * FROM customers ORDER BY id ASC').all(),
      db.prepare('SELECT * FROM services ORDER BY id ASC').all(),
      db.prepare('SELECT * FROM transactions ORDER BY id ASC').all(),
      db.prepare('SELECT * FROM transaction_items ORDER BY id ASC').all(),
      db.prepare('SELECT * FROM payments ORDER BY id ASC').all(),
      db.prepare('SELECT * FROM expenses ORDER BY id ASC').all(),
      db.prepare('SELECT * FROM order_status_history ORDER BY id ASC').all(),
      db.prepare('SELECT * FROM business_settings ORDER BY id ASC').all(),
    ]);

    const payload = {
      format: 'pojok-laundry-d1-backup-v1',
      exported_at: new Date().toISOString(),
      tables: {
        users: users.results,
        customers: customers.results,
        services: services.results,
        transactions: transactions.results,
        transaction_items: transaction_items.results,
        payments: payments.results,
        expenses: expenses.results,
        order_status_history: order_status_history.results,
        business_settings: business_settings.results,
      },
    };

    const stamp = new Date().toISOString().slice(0, 10);
    return new Response(JSON.stringify(payload, null, 2), {
      status: 200,
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="pojok-laundry-backup-${stamp}.json"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  // POST /api/settings/restore
  if (method === 'POST' && segments.length === 1 && segments[0] === 'restore') {
    const body = (await request.json().catch(() => ({}))) as Record<string, unknown>;
    const rawBackup = typeof body?.database_base64 === 'string' ? body.database_base64 : '';
    if (!rawBackup) {
      return jsonResponse({ error: 'File backup database wajib dipilih.' }, 400);
    }

    let decodedText = '';
    try {
      decodedText = decodeBase64ToText(rawBackup);
    } catch {
      return jsonResponse({ error: 'Gagal membaca isi file backup.' }, 400);
    }

    if (decodedText.startsWith('SQLite format 3')) {
      return jsonResponse(
        {
          error:
            'Mode Cloudflare D1 menggunakan file backup format .json (bukan .db biner). Unduh backup terbaru melalui tombol Download Backup Database terlebih dahulu.',
        },
        400
      );
    }

    let parsed: {
      format?: string;
      tables?: Record<string, Array<Record<string, unknown>>>;
    };
    try {
      parsed = JSON.parse(decodedText);
    } catch {
      return jsonResponse({ error: 'Format file backup JSON tidak valid.' }, 400);
    }

    if (parsed?.format !== 'pojok-laundry-d1-backup-v1' || !parsed?.tables) {
      return jsonResponse({ error: 'Struktur file backup tidak dikenali.' }, 400);
    }

    const t = parsed.tables;
    const required = [
      'users',
      'customers',
      'services',
      'transactions',
      'transaction_items',
      'payments',
      'expenses',
      'order_status_history',
      'business_settings',
    ];
    for (const tableName of required) {
      if (!Array.isArray(t[tableName])) {
        return jsonResponse({ error: `Tabel ${tableName} tidak ditemukan di file backup.` }, 400);
      }
    }

    const statements: D1PreparedStatement[] = [
      db.prepare('DELETE FROM order_status_history'),
      db.prepare('DELETE FROM payments'),
      db.prepare('DELETE FROM transaction_items'),
      db.prepare('DELETE FROM transactions'),
      db.prepare('DELETE FROM expenses'),
      db.prepare('DELETE FROM services'),
      db.prepare('DELETE FROM customers'),
      db.prepare('DELETE FROM sessions'),
      db.prepare('DELETE FROM users'),
      db.prepare('DELETE FROM business_settings'),
    ];

    for (const r of t.users) {
      statements.push(
        db
          .prepare(
            `INSERT INTO users (id, username, full_name, role, password_hash, is_active, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(r.id, r.username, r.full_name, r.role, r.password_hash, r.is_active, r.created_at, r.updated_at)
      );
    }
    for (const r of t.customers) {
      statements.push(
        db
          .prepare(
            `INSERT INTO customers (id, name, whatsapp, address, notes, deleted_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(r.id, r.name, r.whatsapp ?? '', r.address ?? '', r.notes ?? '', r.deleted_at ?? null, r.created_at, r.updated_at)
      );
    }
    for (const r of t.services) {
      statements.push(
        db
          .prepare(
            `INSERT INTO services (id, name, category, price_integer, unit, estimated_hours, is_active, deleted_at, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            r.id,
            r.name,
            r.category,
            r.price_integer,
            r.unit ?? 'kg',
            r.estimated_hours ?? 48,
            r.is_active ?? 1,
            r.deleted_at ?? null,
            r.created_at,
            r.updated_at
          )
      );
    }
    for (const r of t.transactions) {
      statements.push(
        db
          .prepare(
            `INSERT INTO transactions (
              id, invoice_code, idempotency_key, customer_id, customer_name_snapshot,
              customer_whatsapp_snapshot, customer_address_snapshot, subtotal, discount, extra_fee,
              total_amount, paid_amount, remaining_amount, change_amount, payment_status, order_status,
              entry_date, estimated_completion_date, completed_date, notes, cancel_reason, created_by,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            r.id,
            r.invoice_code,
            r.idempotency_key ?? null,
            r.customer_id,
            r.customer_name_snapshot,
            r.customer_whatsapp_snapshot ?? '',
            r.customer_address_snapshot ?? '',
            r.subtotal,
            r.discount ?? 0,
            r.extra_fee ?? 0,
            r.total_amount,
            r.paid_amount ?? 0,
            r.remaining_amount ?? 0,
            r.change_amount ?? 0,
            r.payment_status,
            r.order_status,
            r.entry_date,
            r.estimated_completion_date,
            r.completed_date ?? null,
            r.notes ?? '',
            r.cancel_reason ?? null,
            r.created_by ?? null,
            r.created_at,
            r.updated_at
          )
      );
    }
    for (const r of t.transaction_items) {
      statements.push(
        db
          .prepare(
            `INSERT INTO transaction_items (
              id, transaction_id, service_id, service_name_snapshot, category_snapshot,
              unit_snapshot, quantity, unit_price, line_total, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            r.id,
            r.transaction_id,
            r.service_id,
            r.service_name_snapshot,
            r.category_snapshot,
            r.unit_snapshot,
            r.quantity,
            r.unit_price,
            r.line_total,
            r.created_at,
            r.updated_at
          )
      );
    }
    for (const r of t.payments) {
      statements.push(
        db
          .prepare(
            `INSERT INTO payments (
              id, transaction_id, amount, cash_received, change_amount,
              payment_method, payment_type, notes, paid_at, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            r.id,
            r.transaction_id,
            r.amount,
            r.cash_received ?? 0,
            r.change_amount ?? 0,
            r.payment_method,
            r.payment_type,
            r.notes ?? '',
            r.paid_at,
            r.created_by ?? null,
            r.created_at,
            r.updated_at
          )
      );
    }
    for (const r of t.expenses) {
      statements.push(
        db
          .prepare(
            `INSERT INTO expenses (
              id, expense_date, category, amount, description, receipt_path, created_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            r.id,
            r.expense_date,
            r.category,
            r.amount,
            r.description ?? '',
            r.receipt_path ?? null,
            r.created_by ?? null,
            r.created_at,
            r.updated_at
          )
      );
    }
    for (const r of t.order_status_history) {
      statements.push(
        db
          .prepare(
            `INSERT INTO order_status_history (
              id, transaction_id, previous_status, new_status, note, changed_by, created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            r.id,
            r.transaction_id,
            r.previous_status ?? null,
            r.new_status,
            r.note ?? '',
            r.changed_by ?? null,
            r.created_at,
            r.updated_at
          )
      );
    }
    for (const r of t.business_settings) {
      statements.push(
        db
          .prepare(
            `INSERT INTO business_settings (
              id, business_name, tagline, logo_path, address, whatsapp, description, operating_hours,
              invoice_prefix, date_format, currency_code, default_paper_size, invoice_footer_note,
              created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
          )
          .bind(
            r.id ?? 1,
            r.business_name,
            r.tagline,
            r.logo_path ?? null,
            r.address ?? '',
            r.whatsapp ?? '',
            r.description ?? '',
            r.operating_hours ?? '',
            r.invoice_prefix ?? 'PLMY',
            r.date_format ?? 'dd MMM yyyy',
            r.currency_code ?? 'IDR',
            r.default_paper_size ?? '80mm',
            r.invoice_footer_note ?? '',
            r.created_at,
            r.updated_at
          )
      );
    }

    const bearer = extractBearerToken(request);
    const currentSessionId = bearer && bearer.includes('.') ? bearer.slice(0, bearer.lastIndexOf('.')) : '';
    const hasCurrentUserInBackup = t.users.some((u) => Number(u.id) === currentUser.id && Number(u.is_active ?? 1) === 1);
    if (currentSessionId && hasCurrentUserInBackup) {
      const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();
      statements.push(
        db
          .prepare('INSERT OR IGNORE INTO sessions (id, user_id, expires_at) VALUES (?, ?, ?)')
          .bind(currentSessionId, currentUser.id, expiresAt)
      );
    }

    await db.batch(statements);
    return jsonResponse({ ok: true, message: 'Database D1 berhasil dipulihkan dari file backup.' });
  }

  // GET /api/settings/installer-workflow
  if (method === 'GET' && segments.length === 1 && segments[0] === 'installer-workflow') {
    return new Response(buildInstallerWorkflowYaml(), {
      status: 200,
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-store',
      },
    });
  }

  // GET /api/settings/export-installer-kit
  if (method === 'GET' && segments.length === 1 && segments[0] === 'export-installer-kit') {
    const rawUrl = (url.searchParams.get('url') || '').trim();
    let targetUrl = url.origin + '/';
    let targetHost = url.hostname;

    if (rawUrl) {
      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        return jsonResponse({ error: 'Format URL server tidak valid.' }, 400);
      }
      if (parsed.protocol !== 'https:' || /['"\\<>\s]/.test(parsed.href)) {
        return jsonResponse({ error: 'URL server harus menggunakan HTTPS yang valid.' }, 400);
      }
      targetUrl = parsed.origin + '/';
      targetHost = parsed.hostname;
    }

    let iconPng = new Uint8Array(0);
    let iconIco = new Uint8Array(0);
    if (env.ASSETS) {
      const pngRes = await env.ASSETS.fetch(new URL('/pwa-512x512.png', url.origin).toString()).catch(() => null);
      if (pngRes?.ok) {
        iconPng = new Uint8Array(await pngRes.arrayBuffer());
      }
      const icoRes = await env.ASSETS.fetch(new URL('/app-icon.ico', url.origin).toString()).catch(() => null);
      if (icoRes?.ok) {
        iconIco = new Uint8Array(await icoRes.arrayBuffer());
      }
    }
    if (iconIco.length === 0) {
      iconIco = iconPng;
    }

    const zipped = buildInstallerKitZipBytes(targetUrl, targetHost, iconPng, iconIco);
    const stamp = new Date().toISOString().slice(0, 10);
    const copyBytes = new Uint8Array(zipped.length);
    copyBytes.set(zipped);

    return new Response(copyBytes.buffer, {
      status: 200,
      headers: {
        'Content-Type': 'application/zip',
        'Content-Disposition': `attachment; filename="pojok-laundry-installer-kit-${stamp}.zip"`,
        'Cache-Control': 'no-store',
      },
    });
  }

  // GET /api/settings/export-source
  if (method === 'GET' && segments.length === 1 && segments[0] === 'export-source') {
    return jsonResponse(
      {
        error:
          'Aplikasi ini sudah berjalan di Cloudflare Pages dari repository GitHub Anda. Untuk mengunduh ulang kode sumber, buka repository GitHub Anda lalu klik Code -> Download ZIP.',
      },
      400
    );
  }

  return null;
}
