import { D1Database } from './types.ts';

const SCHEMA_STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS app_meta (
    key TEXT PRIMARY KEY,
    value TEXT NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    full_name TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'kasir')),
    password_hash TEXT NOT NULL,
    is_active INTEGER NOT NULL DEFAULT 1,
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours'))
  )`,
  `CREATE TABLE IF NOT EXISTS sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    expires_at TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
  )`,
  `CREATE TABLE IF NOT EXISTS customers (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    whatsapp TEXT NOT NULL DEFAULT '',
    address TEXT NOT NULL DEFAULT '',
    notes TEXT NOT NULL DEFAULT '',
    deleted_at TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours'))
  )`,
  `CREATE TABLE IF NOT EXISTS services (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    category TEXT NOT NULL CHECK (category IN ('Laundry Kiloan', 'Laundry Satuan', 'Layanan Tambahan')),
    price_integer INTEGER NOT NULL CHECK (price_integer >= 0),
    unit TEXT NOT NULL DEFAULT 'kg',
    estimated_hours INTEGER NOT NULL DEFAULT 48 CHECK (estimated_hours >= 0),
    is_active INTEGER NOT NULL DEFAULT 1,
    deleted_at TEXT DEFAULT NULL,
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours'))
  )`,
  `CREATE TABLE IF NOT EXISTS transactions (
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
    entry_date TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    estimated_completion_date TEXT NOT NULL,
    completed_date TEXT DEFAULT NULL,
    notes TEXT NOT NULL DEFAULT '',
    cancel_reason TEXT DEFAULT NULL,
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    FOREIGN KEY (customer_id) REFERENCES customers(id) ON DELETE RESTRICT,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS transaction_items (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL,
    service_id INTEGER NOT NULL,
    service_name_snapshot TEXT NOT NULL,
    category_snapshot TEXT NOT NULL,
    unit_snapshot TEXT NOT NULL,
    quantity REAL NOT NULL CHECK (quantity > 0),
    unit_price INTEGER NOT NULL CHECK (unit_price >= 0),
    line_total INTEGER NOT NULL CHECK (line_total >= 0),
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
    FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE RESTRICT
  )`,
  `CREATE TABLE IF NOT EXISTS payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL,
    amount INTEGER NOT NULL CHECK (amount > 0),
    cash_received INTEGER NOT NULL DEFAULT 0 CHECK (cash_received >= 0),
    change_amount INTEGER NOT NULL DEFAULT 0 CHECK (change_amount >= 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('Tunai', 'Transfer Bank', 'QRIS', 'Lainnya')),
    payment_type TEXT NOT NULL CHECK (payment_type IN ('DP', 'Sebagian', 'Pelunasan', 'Penuh')),
    notes TEXT NOT NULL DEFAULT '',
    paid_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    created_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS expenses (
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
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS order_status_history (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    transaction_id INTEGER NOT NULL,
    previous_status TEXT DEFAULT NULL,
    new_status TEXT NOT NULL,
    note TEXT NOT NULL DEFAULT '',
    changed_by INTEGER,
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    FOREIGN KEY (transaction_id) REFERENCES transactions(id) ON DELETE CASCADE,
    FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE SET NULL
  )`,
  `CREATE TABLE IF NOT EXISTS business_settings (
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
    created_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours')),
    updated_at TEXT NOT NULL DEFAULT (datetime('now', '+7 hours'))
  )`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_entry_date ON transactions(entry_date)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_order_status ON transactions(order_status)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_payment_status ON transactions(payment_status)`,
  `CREATE INDEX IF NOT EXISTS idx_transactions_customer_id ON transactions(customer_id)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_paid_at ON payments(paid_at)`,
  `CREATE INDEX IF NOT EXISTS idx_payments_transaction_id ON payments(transaction_id)`,
  `CREATE INDEX IF NOT EXISTS idx_expenses_date ON expenses(expense_date)`,
  `CREATE INDEX IF NOT EXISTS idx_customers_deleted_at ON customers(deleted_at)`,
  `CREATE INDEX IF NOT EXISTS idx_services_deleted_at ON services(deleted_at)`,
  `INSERT OR IGNORE INTO business_settings (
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
  )`,
  `INSERT OR IGNORE INTO services (id, name, category, price_integer, unit, estimated_hours, is_active) VALUES
    (1, 'Cuci Setrika', 'Laundry Kiloan', 6000, 'kg', 48, 1),
    (2, 'Cuci Kering', 'Laundry Kiloan', 4000, 'kg', 24, 1),
    (3, 'Setrika', 'Laundry Kiloan', 4000, 'kg', 24, 1),
    (4, 'Bed Cover Besar', 'Laundry Satuan', 25000, 'pcs', 72, 1),
    (5, 'Selimut Tebal', 'Laundry Satuan', 18000, 'pcs', 48, 1),
    (6, 'Cuci Sepatu', 'Laundry Satuan', 20000, 'pasang', 72, 1),
    (7, 'Layanan Express 1 Hari', 'Layanan Tambahan', 3000, 'kg', 24, 1),
    (8, 'Pewangi Ekstra Premium', 'Layanan Tambahan', 2000, 'paket', 0, 1)`,
];

const initializedDbs = new WeakMap<D1Database, Promise<void>>();

export async function ensureD1Initialized(db: D1Database): Promise<void> {
  const existing = initializedDbs.get(db);
  if (existing) {
    return existing;
  }

  const initPromise = (async () => {
    const check = await db
      .prepare(`SELECT COUNT(*) AS cnt FROM sqlite_master WHERE type = 'table' AND name = 'app_meta'`)
      .first<{ cnt: number }>();

    if (!check || Number(check.cnt) === 0) {
      await db.batch(SCHEMA_STATEMENTS.map((sql) => db.prepare(sql)));
    } else {
      // Ensure initial business_settings row exists even if user ran an empty migration
      const settingsRow = await db
        .prepare('SELECT COUNT(*) AS cnt FROM business_settings')
        .first<{ cnt: number }>();
      if (!settingsRow || Number(settingsRow.cnt) === 0) {
        await db.batch(SCHEMA_STATEMENTS.slice(-2).map((sql) => db.prepare(sql)));
      }
    }
  })();

  initializedDbs.set(db, initPromise);
  try {
    await initPromise;
  } catch (err) {
    initializedDbs.delete(db);
    throw err;
  }
}

const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export function getWibShiftedDate(base: Date = new Date()): Date {
  return new Date(base.getTime() + WIB_OFFSET_MS);
}

export function formatWibYMD(base: Date = new Date()): string {
  const d = getWibShiftedDate(base);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function formatWibDateTime(base: Date = new Date()): string {
  const d = getWibShiftedDate(base);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}
