import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, ok, badRequest, notFound, conflict } from '../lib/http.js';
import { requireAuth } from '../middleware/auth.js';
import {
  CYCLES,
  createSubscription,
  generateOrderForSubscription,
  nextRunDate,
  serializeSubscription,
  SUBSCRIPTION_QUERY,
  todayStr,
} from '../services/subscription.js';

const router = Router();

/** GET /api/subscriptions/plans 可订阅商品与周期选项 */
router.get(
  '/plans',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT p.*, c.name AS category_name FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE p.status = 'on' AND p.subscribable = 1
         ORDER BY p.price ASC`,
      )
      .all();
    ok(res, {
      cycles: Object.entries(CYCLES).map(([value, conf]) => ({ value, label: conf.label, days: conf.days })),
      products: rows.map((r) => ({
        id: r.id,
        name: r.name,
        subtitle: r.subtitle,
        spec: r.spec,
        coverImage: r.cover_image,
        price: r.price,
        stock: r.stock,
        categoryName: r.category_name,
        // 按周期估算每月饮用成本，方便用户比较
        monthlyEstimate: Math.round((r.price * (30 / 7)) * 10) / 10,
      })),
    });
  }),
);

/** GET /api/subscriptions 我的订阅列表 */
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = db
      .prepare(`${SUBSCRIPTION_QUERY} WHERE s.user_id = ? ORDER BY s.id DESC`)
      .all(req.user.id);
    ok(res, rows.map(serializeSubscription));
  }),
);

/** POST /api/subscriptions 创建订阅 */
router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sub = createSubscription(req.user.id, req.body || {});
    const db = getDb();
    const row = db.prepare(`${SUBSCRIPTION_QUERY} WHERE s.id = ?`).get(sub.id);
    ok(res, serializeSubscription(row));
  }),
);

/** POST /api/subscriptions/:id/pause 暂停 */
router.post(
  '/:id/pause',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const sub = db
      .prepare('SELECT * FROM subscriptions WHERE id = ? AND user_id = ?')
      .get(Number(req.params.id), req.user.id);
    if (!sub) throw notFound('订阅计划不存在');
    if (sub.status === 'cancelled') throw badRequest('已取消的订阅不能暂停');
    if (sub.status === 'paused') return ok(res, { status: 'paused', alreadyPaused: true });
    db.prepare("UPDATE subscriptions SET status = 'paused' WHERE id = ?").run(sub.id);
    return ok(res, { status: 'paused' });
  }),
);

/** POST /api/subscriptions/:id/resume 恢复 */
router.post(
  '/:id/resume',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const sub = db
      .prepare('SELECT * FROM subscriptions WHERE id = ? AND user_id = ?')
      .get(Number(req.params.id), req.user.id);
    if (!sub) throw notFound('订阅计划不存在');
    if (sub.status === 'cancelled') throw badRequest('已取消的订阅不能恢复');
    if (sub.status === 'active') return ok(res, { status: 'active', alreadyActive: true });
    // 恢复时若下次配送日期已过，顺延到未来，避免一恢复就补发一堆订单
    const nextDate = sub.next_run_date >= todayStr() ? sub.next_run_date : nextRunDate(todayStr(), sub.cycle);
    db.prepare("UPDATE subscriptions SET status = 'active', next_run_date = ? WHERE id = ?").run(nextDate, sub.id);
    return ok(res, { status: 'active', nextRunDate: nextDate });
  }),
);

/** POST /api/subscriptions/:id/cancel 取消 */
router.post(
  '/:id/cancel',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const sub = db
      .prepare('SELECT * FROM subscriptions WHERE id = ? AND user_id = ?')
      .get(Number(req.params.id), req.user.id);
    if (!sub) throw notFound('订阅计划不存在');
    if (sub.status === 'cancelled') return ok(res, { status: 'cancelled', alreadyCancelled: true });
    db.prepare("UPDATE subscriptions SET status = 'cancelled' WHERE id = ?").run(sub.id);
    return ok(res, { status: 'cancelled' });
  }),
);

/** POST /api/subscriptions/:id/deliver-now 立即配送一期（用户主动催送） */
router.post(
  '/:id/deliver-now',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const sub = db
      .prepare('SELECT * FROM subscriptions WHERE id = ? AND user_id = ?')
      .get(Number(req.params.id), req.user.id);
    if (!sub) throw notFound('订阅计划不存在');
    if (sub.status !== 'active') throw conflict('只有进行中的订阅可以立即配送', 'SUB_NOT_ACTIVE');
    const order = generateOrderForSubscription(sub.id, { runDate: todayStr() });
    return ok(res, order);
  }),
);

export default router;