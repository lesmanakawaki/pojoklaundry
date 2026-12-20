import Database from 'better-sqlite3';
import fs from 'fs';
import path from 'path';
import { env } from '../config/env.ts';

let dbInstance: Database.Database | null = null;

export function getDb(): Database.Database {
  if (!dbInstance) {
    dbInstance = openAndInitDb(env.DB_PATH);
  }
  return dbInstance;
}

export function reopenDb(): Database.Database {
  if (dbInstance) {
    try {
      dbInstance.close();
    } catch {
      // ignore close errors
    }
    dbInstance = null;
  }
  dbInstance = openAndInitDb(env.DB_PATH);
  return dbInstance;
}

function openAndInitDb(dbPath: string): Database.Database {
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new Database(dbPath);
  db.pragma('foreign_keys = ON');
  db.pragma('journal_mode = WAL');
  db.pragma('busy_timeout = 5000');

  initializeSchema(db);
  seedInitialData(db);

  return db;
}

function initializeSchema(db: Database.Database): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE COLLATE NOCASE,
      full_name TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'kasir')),
      password_hash TEXT NOT NULL,
      is_active INTEGER NOT NULL DEFAULT 1,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS sessions (
      id TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      expires_at TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS customers (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      whatsapp TEXT NOT NULL DEFAULT '',
      address TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS services (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      category TEXT NOT NULL CHECK (category IN ('Laundry Kiloan', 'Laundry Satuan', 'Layanan Tambahan')),
      price_integer INTEGER NOT NULL CHECK (price_integer >= 0),
      unit TEXT NOT NULL DEFAULT 'kg',
      estimated_hours INTEGER NOT NULL DEFAULT 48 CHECK (estimated_hours >= 0),
      is_active INTEGER NOT NULL DEFAULT 1,
      deleted_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE TABLE IF NOT EXISTS transactions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      invoice_code TEXT NOT NULL UNIQUE,
      idempotency_key TEXT UNIQUE,
      customer_id INTEGER NOT NULL,
      customer_name_snapshot TEXT NOT NULL,
      customer_whatsapp_snapshot TEXT NOT NULL DEFAULT '',
      customer_address_snapshot TEXT NOT NULL DEFAULT '',
      subtotal INTEGER NOT NULL CHECK (subtotal >= 0),
      discount INTEGER NOT NULL DEFAULT 0 CHECK (discount >= 0),
      extra_fee INTEGER NOT NULL DEFAULT 0 CHECK (extra_fee >= 0),
      total_amount INTEGER NOT NULL CHECK (total_amount >= 0),
      paid_amount INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
      remaining_amount INTEGER NOT NULL DEFAULT 0 CHECK (remaining_amount >= 0),
      change_amount INTEGER NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
      payment_status TEXT NOT NULL DEFAULT 'Belum Bayar' CHECK (payment_status IN ('Belum Bayar', 'DP', 'Lunas')),
      order_status TEXT NOT NULL DEFAULT 'Menunggu' CHECK (
        order_status IN ('Menunggu', 'Diproses', 'Dicuci', 'Dikeringkan', 'Disetrika', 'Siap Diambil', 'Sudah Diambil', 'Dibatalkan')
      ),
      entry_date TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      estimated_completion_date TEXT NOT NULL,
      completed_date TEXT DEFAULT NULL,
      notes TEXT NOT NULL DEFAULT '',
      cancel_reason TEXT DEFAULT NULL,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS transaction_items (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL,
      service_id INTEGER NOT NULL,
      service_name_snapshot TEXT NOT NULL,
      category_snapshot TEXT NOT NULL,
      unit_snapshot TEXT NOT NULL,
      quantity REAL NOT NULL CHECK (quantity > 0),
      unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
      line_total INTEGER NOT NULL CHECK (line_total >= 0),
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
      FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE RESTRICT
    );

    CREATE TABLE IF NOT EXISTS payments (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL,
      amount INTEGER NOT NULL CHECK (amount > 0),
      cash_received INTEGER NOT NULL DEFAULT 0 CHECK (cash_received >= 0),
      change_amount INTEGER NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
      payment_method TEXT NOT NULL CHECK (payment_method IN ('Tunai', 'Transfer Bank', 'QRIS', 'Lainnya')),
      payment_type TEXT NOT NULL CHECK (payment_type IN ('DP', 'Sebagian', 'Pelunasan', 'Penuh')),
      notes TEXT NOT NULL DEFAULT '',
      paid_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS expenses (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      expense_date TEXT NOT NULL,
      category TEXT NOT NULL CHECK (
        category IN (
          'Deterjen',
          'Pewangi',
          'Plastik laundry',
          'Listrik',
          'Air',
          'Transportasi',
          'Perawatan mesin',
          'Peralatan',
          'Pengeluaran lainnya'
        )
      ),
      amount INTEGER NOT NULL CHECK (amount > 0),
      description TEXT NOT NULL DEFAULT '',
      receipt_path TEXT DEFAULT NULL,
      created_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS order_status_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      transaction_id INTEGER NOT NULL,
      previous_status TEXT DEFAULT NULL,
      new_status TEXT NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      changed_by INTEGER,
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
      FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
    );

    CREATE TABLE IF NOT EXISTS business_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      business_name TEXT NOT NULL DEFAULT 'Pojok Laundry Mbak Yun',
      tagline TEXT NOT NULL DEFAULT 'Bersih, Wangi, Harga Bersahabat',
      logo_path TEXT DEFAULT NULL,
      address TEXT NOT NULL DEFAULT 'Jl. Melati No. 12, Kel. Sukamaju',
      whatsapp TEXT NOT NULL DEFAULT '081234567890',
      description TEXT NOT NULL DEFAULT 'Layanan laundry rumahan bersih, rapi, dan tepat waktu.',
      operating_hours TEXT NOT NULL DEFAULT 'Senin - Minggu, 07.00 - 21.00 WIB',
      invoice_prefix TEXT NOT NULL DEFAULT 'PLMY',
      date_format TEXT NOT NULL DEFAULT 'dd MMM yyyy',
      currency_code TEXT NOT NULL DEFAULT 'IDR',
      default_paper_size TEXT NOT NULL DEFAULT '80mm' CHECK (default_paper_size IN ('58mm', '80mm', 'A5')),
      invoice_footer_note TEXT NOT NULL DEFAULT 'Terima kasih telah mempercayakan cucian Anda kepada kami. Pengambilan harap membawa nota ini.',
      created_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now', 'localtime'))
    );

    CREATE INDEX IF NOT EXISTS idx_transactions_entry_date ON transactions(entry_date);
    CREATE INDEX IF NOT EXISTS idx_transactions_order_status ON transactions(order_status);
    CREATE INDEX IF NOT EXISTS idx_transactions_payment_status ON transactions(payment_status);
    CREATE INDEX IF NOT EXISTS idx_transactions_customer_id ON transactions(customer_id);
    CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at);
    CREATE INDEX IF NOT EXISTS idx_payments_transaction_id ON payments(transaction_id);
    CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date);
    CREATE INDEX IF NOT EXISTS idx_customers_deleted_at ON customers(deleted_at);
    CREATE INDEX IF NOT EXISTS idx_services_deleted_at ON services(deleted_at);
  `);
}

function seedInitialData(db: Database.Database): void {
  const settingsCount = db.prepare('SELECT COUNT(*) AS count FROM business_settings').get() as { count: number };
  if (settingsCount.count === 0) {
    db.prepare(`
      INSERT INTO business_settings (
        id, business_name, tagline, address, whatsapp, description, operating_hours,
        invoice_prefix, date_format, currency_code, default_paper_size, invoice_footer_note
      ) VALUES (
        1,
        'Pojok Laundry Mbak Yun',
        'Bersih, Wangi, Harga Bersahabat',
        'Jl. Melati No. 12, Sukamaju',
        '081234567890',
        'Jasa laundry kiloan dan satuan rumahan dengan hasil bersih, wangi tahan lama, dan rapi.',
        'Senin - Minggu, 07.00 - 21.00 WIB',
        'PLMY',
        'dd MMM yyyy',
        'IDR',
        '80mm',
        'Terima kasih atas kepercayaan Anda. Komplain maksimal 1x24 jam setelah cucian diambil.'
      )
    `).run();
  }

  const servicesCount = db.prepare('SELECT COUNT(*) AS count FROM services').get() as { count: number };
  if (servicesCount.count === 0) {
    const insertService = db.prepare(`
      INSERT INTO services (name, category, price_integer, unit, estimated_hours, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
    `);
    const initialServices: Array<[string, string, number, string, number]> = [
      ['Cuci Setrika', 'Laundry Kiloan', 6000, 'kg', 48],
      ['Cuci Kering', 'Laundry Kiloan', 4000, 'kg', 24],
      ['Setrika', 'Laundry Kiloan', 4000, 'kg', 24],
      ['Bed Cover Besar', 'Laundry Satuan', 25000, 'pcs', 72],
      ['Selimut Tebal', 'Laundry Satuan', 18000, 'pcs', 48],
      ['Cuci Sepatu', 'Laundry Satuan', 20000, 'pasang', 72],
      ['Layanan Express 1 Hari', 'Layanan Tambahan', 3000, 'kg', 24],
      ['Pewangi Ekstra Premium', 'Layanan Tambahan', 2000, 'paket', 0],
    ];
    const seedMany = db.transaction(() => {
      for (const item of initialServices) {
        insertService.run(...item);
      }
    });
    seedMany();
  }
}

export async function createBackupFile(targetPath: string): Promise<void> {
  const db = getDb();
  await db.backup(targetPath);
}

export function validateBackupDatabase(candidatePath: string): boolean {
  let testDb: Database.Database | null = null;
  try {
    testDb = new Database(candidatePath, { readonly: true });
    const integrity = testDb.pragma('integrity_check', { simple: true });
    if (integrity !== 'ok') return false;

    const requiredTables = [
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
    const rows = testDb
      .prepare(`SELECT name FROM sqlite_master WHERE type = 'table'`)
      .all() as Array<{ name: string }>;
    const existing = new Set(rows.map((r) => r.name));
    return requiredTables.every((t) => existing.has(t));
  } catch {
    return false;
  } finally {
    if (testDb) {
      try {
        testDb.close();
      } catch {
        // ignore
      }
    }
  }
}
