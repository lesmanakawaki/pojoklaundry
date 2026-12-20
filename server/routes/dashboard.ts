import { Router } from 'express';
import { getDb } from '../db/database.ts';
import { requireAuth } from '../middleware/auth.ts';

const router = Router();
router.use(requireAuth);

router.get('/', (_req, res) => {
  const db = getDb();

  const todayTx = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM transactions
       WHERE date(entry_date) = date('now', 'localtime') AND order_status != 'Dibatalkan'`
    )
    .get() as { count: number };

  const todayRevenue = db
    .prepare(
      `SELECT COALESCE(SUM(p.amount), 0) AS total
       FROM payments p
       JOIN transactions t ON t.id = p.transaction_id
       WHERE date(p.paid_at) = date('now', 'localtime') AND t.order_status != 'Dibatalkan'`
    )
    .get() as { total: number };

  const monthRevenue = db
    .prepare(
      `SELECT COALESCE(SUM(p.amount), 0) AS total
       FROM payments p
       JOIN transactions t ON t.id = p.transaction_id
       WHERE strftime('%Y-%m', p.paid_at) = strftime('%Y-%m', 'now', 'localtime')
         AND t.order_status != 'Dibatalkan'`
    )
    .get() as { total: number };

  const incomingToday = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM transactions
       WHERE date(entry_date) = date('now', 'localtime') AND order_status != 'Dibatalkan'`
    )
    .get() as { count: number };

  const inProcess = db
    .prepare(
      `SELECT COUNT(*) AS count
       FROM transactions
       WHERE order_status IN ('Menunggu', 'Diproses', 'Dicuci', 'Dikeringkan', 'Disetrika')`
    )
    .get() as { count: number };

  const readyPickup = db
    .prepare(`SELECT COUNT(*) AS count FROM transactions WHERE order_status = 'Siap Diambil'`)
    .get() as { count: number };

  const pickedUp = db
    .prepare(`SELECT COUNT(*) AS count FROM transactions WHERE order_status = 'Sudah Diambil'`)
    .get() as { count: number };

  const totalCustomers = db
    .prepare(`SELECT COUNT(*) AS count FROM customers WHERE deleted_at IS NULL`)
    .get() as { count: number };

  // Daily chart (last 14 days including today)
  const dailyRows = db
    .prepare(
      `WITH RECURSIVE dates(d) AS (
        SELECT date('now', 'localtime', '-13 days')
        UNION ALL
        SELECT date(d, '+1 day') FROM dates WHERE d < date('now', 'localtime')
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
          SELECT COUNT(*)
          FROM transactions t2
          WHERE date(t2.entry_date) = dates.d AND t2.order_status != 'Dibatalkan'
        ), 0) AS order_count
      FROM dates`
    )
    .all();

  // Monthly chart (last 6 months including current month)
  const monthlyRows = db
    .prepare(
      `WITH RECURSIVE months(m) AS (
        SELECT date('now', 'localtime', 'start of month', '-5 months')
        UNION ALL
        SELECT date(m, '+1 month') FROM months WHERE m < date('now', 'localtime', 'start of month')
      )
      SELECT
        strftime('%Y-%m', months.m) AS month,
        COALESCE((
          SELECT SUM(p.amount)
          FROM payments p
          JOIN transactions t ON t.id = p.transaction_id
          WHERE strftime('%Y-%m', p.paid_at) = strftime('%Y-%m', months.m)
            AND t.order_status != 'Dibatalkan'
        ), 0) AS revenue,
        COALESCE((
          SELECT COUNT(*)
          FROM transactions t2
          WHERE strftime('%Y-%m', t2.entry_date) = strftime('%Y-%m', months.m)
            AND t2.order_status != 'Dibatalkan'
        ), 0) AS order_count
      FROM months`
    )
    .all();

  const recentTransactions = db
    .prepare(
      `SELECT id, invoice_code, customer_id, customer_name_snapshot, customer_whatsapp_snapshot,
              total_amount, paid_amount, remaining_amount, payment_status, order_status,
              entry_date, estimated_completion_date
       FROM transactions
       ORDER BY id DESC
       LIMIT 8`
    )
    .all();

  const urgentOrders = db
    .prepare(
      `SELECT id, invoice_code, customer_name_snapshot, customer_whatsapp_snapshot,
              order_status, payment_status, total_amount, remaining_amount,
              entry_date, estimated_completion_date
       FROM transactions
       WHERE order_status NOT IN ('Siap Diambil', 'Sudah Diambil', 'Dibatalkan')
       ORDER BY datetime(estimated_completion_date) ASC
       LIMIT 8`
    )
    .all();

  const overdueOrders = db
    .prepare(
      `SELECT id, invoice_code, customer_name_snapshot, customer_whatsapp_snapshot,
              order_status, entry_date, estimated_completion_date
       FROM transactions
       WHERE order_status NOT IN ('Siap Diambil', 'Sudah Diambil', 'Dibatalkan')
         AND datetime(estimated_completion_date) < datetime('now', 'localtime')
       ORDER BY datetime(estimated_completion_date) ASC`
    )
    .all();

  res.json({
    summary: {
      today_transactions: todayTx.count,
      today_revenue: todayRevenue.total,
      incoming_laundry: incomingToday.count,
      in_process_count: inProcess.count,
      ready_pickup_count: readyPickup.count,
      picked_up_count: pickedUp.count,
      total_customers: totalCustomers.count,
      month_revenue: monthRevenue.total,
    },
    daily_chart: dailyRows,
    monthly_chart: monthlyRows,
    recent_transactions: recentTransactions,
    urgent_orders: urgentOrders,
    overdue_orders: overdueOrders,
  });
});

export default router;
