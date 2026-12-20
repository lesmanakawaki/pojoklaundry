import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { requireAuth } from '../middleware/auth.ts';
import { cleanString, isValidDateYMD } from '../utils/validation.ts';

const router = Router();
router.use(requireAuth);

function toLocalYMD(d: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function resolveDateRange(preset: string, customFrom: string, customTo: string): { from: string; to: string } {
  const now = new Date();
  const today = toLocalYMD(now);

  switch (preset) {
    case 'today':
      return { from: today, to: today };
    case 'yesterday': {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const ymd = toLocalYMD(y);
      return { from: ymd, to: ymd };
    }
    case 'week': {
      const start = new Date(now);
      const day = start.getDay();
      const diff = day === 0 ? 6 : day - 1; // Monday start
      start.setDate(start.getDate() - diff);
      return { from: toLocalYMD(start), to: today };
    }
    case 'month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: toLocalYMD(start), to: today };
    }
    case 'year': {
      const start = new Date(now.getFullYear(), 0, 1);
      return { from: toLocalYMD(start), to: today };
    }
    case 'custom': {
      if (isValidDateYMD(customFrom) && isValidDateYMD(customTo)) {
        return customFrom <= customTo ? { from: customFrom, to: customTo } : { from: customTo, to: customFrom };
      }
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: toLocalYMD(start), to: today };
    }
    default: {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { from: toLocalYMD(start), to: today };
    }
  }
}

router.get('/', (req, res) => {
  const db = getDb();
  const preset = cleanString(req.query.preset, 20) || 'month';
  const customFrom = cleanString(req.query.date_from, 20);
  const customTo = cleanString(req.query.date_to, 20);
  const { from, to } = resolveDateRange(preset, customFrom, customTo);

  // 1. Order value (total_amount of non-cancelled orders entered in range)
  const orderStats = db
    .prepare(
      `SELECT
        COUNT(*) AS total_transactions,
        COALESCE(SUM(total_amount), 0) AS gross_order_value,
        COALESCE(SUM(remaining_amount), 0) AS period_receivables
       FROM transactions
       WHERE date(entry_date) BETWEEN ? AND ?
         AND order_status != 'Dibatalkan'`
    )
    .get(from, to) as {
    total_transactions: number;
    gross_order_value: number;
    period_receivables: number;
  };

  // 2. Total global unpaid receivables across active orders
  const globalReceivables = db
    .prepare(
      `SELECT COALESCE(SUM(remaining_amount), 0) AS total_receivables
       FROM transactions
       WHERE order_status != 'Dibatalkan' AND remaining_amount > 0`
    )
    .get() as { total_receivables: number };

  // 3. Actual payments received in range (never counts unpaid orders as revenue!)
  const paymentStats = db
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
    .get(from, to) as {
    actual_revenue: number;
    total_lunas_payments: number;
    total_dp_payments: number;
  };

  // 4. Total expenses in range
  const expenseStats = db
    .prepare(
      `SELECT COALESCE(SUM(amount), 0) AS total_expenses
       FROM expenses
       WHERE expense_date BETWEEN ? AND ?`
    )
    .get(from, to) as { total_expenses: number };

  const netIncome = paymentStats.actual_revenue - expenseStats.total_expenses;

  // 5. Daily breakdown chart between from..to (capped cleanly using SQLite recursive CTE)
  const series = db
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
    .all(from, to) as Array<{ date: string; revenue: number; expense: number }>;

  const chartSeries = series.map((row) => ({
    ...row,
    net_profit: row.revenue - row.expense,
  }));

  // 6. Top services in period
  const topServices = db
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
    .all(from, to);

  // 7. Top active customers in period
  const topCustomers = db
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
    .all(from, to);

  // 8. Expense breakdown by category
  const expenseByCategory = db
    .prepare(
      `SELECT category, COUNT(*) AS item_count, COALESCE(SUM(amount), 0) AS total_amount
       FROM expenses
       WHERE expense_date BETWEEN ? AND ?
       GROUP BY category
       ORDER BY total_amount DESC`
    )
    .all(from, to);

  // 9. Ledger rows for export (transactions + payments summary)
  const transactionsLedger = db
    .prepare(
      `SELECT
        t.invoice_code, t.entry_date, t.customer_name_snapshot,
        t.total_amount, t.paid_amount, t.remaining_amount,
        t.payment_status, t.order_status
       FROM transactions t
       WHERE date(t.entry_date) BETWEEN ? AND ?
       ORDER BY t.id DESC`
    )
    .all(from, to);

  res.json({
    range: { preset, from, to },
    summary: {
      gross_order_value: orderStats.gross_order_value,
      actual_revenue: paymentStats.actual_revenue,
      total_expenses: expenseStats.total_expenses,
      net_income: netIncome,
      total_transactions: orderStats.total_transactions,
      total_receivables: globalReceivables.total_receivables,
      period_receivables: orderStats.period_receivables,
      total_lunas_payments: paymentStats.total_lunas_payments,
      total_dp_payments: paymentStats.total_dp_payments,
    },
    chart_series: chartSeries,
    top_services: topServices,
    top_customers: topCustomers,
    expense_by_category: expenseByCategory,
    transactions_ledger: transactionsLedger,
  });
});

export default router;
