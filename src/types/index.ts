export type PageKey =
  | 'dashboard'
  | 'kasir'
  | 'pesanan'
  | 'pelanggan'
  | 'layanan'
  | 'transaksi'
  | 'pembayaran'
  | 'pengeluaran'
  | 'laporan'
  | 'pengaturan';

export type OrderStatus =
  | 'Menunggu'
  | 'Diproses'
  | 'Dicuci'
  | 'Dikeringkan'
  | 'Disetrika'
  | 'Siap Diambil'
  | 'Sudah Diambil'
  | 'Dibatalkan';

export type PaymentStatus = 'Belum Bayar' | 'DP' | 'Lunas';
export type PaymentMethod = 'Tunai' | 'Transfer Bank' | 'QRIS' | 'Lainnya';
export type PaperSize = '58mm' | '80mm' | 'A5';

export interface User {
  id: number;
  username: string;
  full_name: string;
  role: 'admin' | 'kasir';
  is_active?: number;
  created_at?: string;
}

export interface BusinessSettings {
  id: number;
  business_name: string;
  tagline: string;
  logo_path: string | null;
  address: string;
  whatsapp: string;
  description: string;
  operating_hours: string;
  invoice_prefix: string;
  date_format: string;
  currency_code: string;
  default_paper_size: PaperSize;
  invoice_footer_note: string;
}

export interface Customer {
  id: number;
  name: string;
  whatsapp: string;
  address: string;
  notes: string;
  created_at: string;
  updated_at: string;
  total_transactions?: number;
  total_order_value?: number;
  total_spent?: number;
  total_receivables?: number;
}

export interface LaundryService {
  id: number;
  name: string;
  category: 'Laundry Kiloan' | 'Laundry Satuan' | 'Layanan Tambahan';
  price_integer: number;
  unit: string;
  estimated_hours: number;
  is_active: number;
  created_at?: string;
  updated_at?: string;
}

export interface TransactionItem {
  id: number;
  transaction_id: number;
  service_id: number;
  service_name_snapshot: string;
  category_snapshot: string;
  unit_snapshot: string;
  quantity: number;
  unit_price: number;
  line_total: number;
}

export interface PaymentRecord {
  id: number;
  transaction_id: number;
  amount: number;
  cash_received: number;
  change_amount: number;
  payment_method: PaymentMethod;
  payment_type: 'DP' | 'Sebagian' | 'Pelunasan' | 'Penuh';
  notes: string;
  paid_at: string;
  created_by_name?: string;
  invoice_code?: string;
  customer_name_snapshot?: string;
  total_amount?: number;
  remaining_amount?: number;
  payment_status?: PaymentStatus;
  order_status?: OrderStatus;
}

export interface OrderStatusHistory {
  id: number;
  transaction_id: number;
  previous_status: string | null;
  new_status: string;
  note: string;
  changed_by_name?: string;
  created_at: string;
}

export interface Transaction {
  id: number;
  invoice_code: string;
  customer_id: number;
  customer_name_snapshot: string;
  customer_whatsapp_snapshot: string;
  customer_address_snapshot: string;
  subtotal: number;
  discount: number;
  extra_fee: number;
  total_amount: number;
  paid_amount: number;
  remaining_amount: number;
  change_amount: number;
  payment_status: PaymentStatus;
  order_status: OrderStatus;
  entry_date: string;
  estimated_completion_date: string;
  completed_date: string | null;
  notes: string;
  cancel_reason?: string | null;
  created_by_name?: string;
  items_summary?: string;
}

export interface TransactionDetail {
  transaction: Transaction;
  items: TransactionItem[];
  payments: PaymentRecord[];
  status_history: OrderStatusHistory[];
}

export interface Expense {
  id: number;
  expense_date: string;
  category:
    | 'Deterjen'
    | 'Pewangi'
    | 'Plastik laundry'
    | 'Listrik'
    | 'Air'
    | 'Transportasi'
    | 'Perawatan mesin'
    | 'Peralatan'
    | 'Pengeluaran lainnya';
  amount: number;
  description: string;
  receipt_path: string | null;
  created_by_name?: string;
  created_at: string;
}

export interface DashboardData {
  summary: {
    today_transactions: number;
    today_revenue: number;
    incoming_laundry: number;
    in_process_count: number;
    ready_pickup_count: number;
    picked_up_count: number;
    total_customers: number;
    month_revenue: number;
  };
  daily_chart: Array<{ date: string; revenue: number; order_count: number }>;
  monthly_chart: Array<{ month: string; revenue: number; order_count: number }>;
  recent_transactions: Transaction[];
  urgent_orders: Transaction[];
  overdue_orders: Transaction[];
}

export interface ReportData {
  range: { preset: string; from: string; to: string };
  summary: {
    gross_order_value: number;
    actual_revenue: number;
    total_expenses: number;
    net_income: number;
    total_transactions: number;
    total_receivables: number;
    period_receivables: number;
    total_lunas_payments: number;
    total_dp_payments: number;
  };
  chart_series: Array<{ date: string; revenue: number; expense: number; net_profit: number }>;
  top_services: Array<{
    service_name: string;
    category: string;
    unit: string;
    order_count: number;
    total_quantity: number;
    total_value: number;
  }>;
  top_customers: Array<{
    customer_id: number;
    customer_name: string;
    whatsapp: string;
    transaction_count: number;
    total_order_value: number;
    total_paid: number;
    total_unpaid: number;
  }>;
  expense_by_category: Array<{
    category: string;
    item_count: number;
    total_amount: number;
  }>;
  transactions_ledger: Array<{
    invoice_code: string;
    entry_date: string;
    customer_name_snapshot: string;
    total_amount: number;
    paid_amount: number;
    remaining_amount: number;
    payment_status: string;
    order_status: string;
  }>;
}
