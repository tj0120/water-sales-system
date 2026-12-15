import { Router } from 'express';
import { getDb, transaction } from '../db/index.js';
import { asyncHandler, ok, badRequest, notFound, parsePaging, parseJson } from '../lib/http.js';
import { requireAdmin } from '../middleware/auth.js';
import { shipOrder } from '../services/order.js';

const router = Router();
router.use(requireAdmin);

/* ------------------------------ 数据看板 ------------------------------ */

/** GET /api/admin/dashboard 运营总览 */
router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const salesRow = db
      .prepare(
        `SELECT COUNT(*) AS order_count, COALESCE(SUM(pay_amount), 0) AS gmv
         FROM orders WHERE status IN ('paid','shipped','completed')`,
      )
      .get();
    const todaySales = db
      .prepare(
        `SELECT COUNT(*) AS order_count, COALESCE(SUM(pay_amount), 0) AS gmv
         FROM orders WHERE status IN ('paid','shipped','completed') AND date(created_at) = date('now','localtime')`,
      )
      .get();
    const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
    const activeSubs = db.prepare("SELECT COUNT(*) AS c FROM subscriptions WHERE status = 'active'").get().c;
    const pendingShip = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status = 'paid'").get().c;
    const lowStock = db
      .prepare("SELECT COUNT(*) AS c FROM products WHERE status = 'on' AND stock <= 20")
      .get().c;
    const statusBuckets = db
      .prepare('SELECT status, COUNT(*) AS c FROM orders GROUP BY status')
      .all();
    const trend = db
      .prepare(
        `SELECT date(created_at,'localtime') AS day,
                COUNT(*) AS orders,
                COALESCE(SUM(CASE WHEN status IN ('paid','shipped','completed') THEN pay_amount ELSE 0 END),0) AS gmv
         FROM orders
         WHERE created_at >= datetime('now','-6 days','localtime')
         GROUP BY day ORDER BY day ASC`,
      )
      .all();
    const topProducts = db
      .prepare(
        `SELECT oi.product_name AS name, SUM(oi.quantity) AS qty, SUM(oi.price * oi.quantity) AS amount
         FROM order_items oi JOIN orders o ON o.id = oi.order_id
         WHERE o.status IN ('paid','shipped','completed')
         GROUP BY oi.product_name ORDER BY qty DESC LIMIT 5`,
      )
      .all();

    ok(res, {
      gmv: salesRow.gmv,
      orderCount: salesRow.order_count,
      todayGmv: todaySales.gmv,
      todayOrderCount: todaySales.order_count,
      userCount,
      activeSubscriptions: activeSubs,
      pendingShipment: pendingShip,
      lowStockCount: lowStock,
      statusBuckets: statusBuckets.reduce((acc, r) => ({ ...acc, [r.status]: r.c }), {}),
      trend,
      topProducts,
    });
  }),
);

/* ------------------------------ 商品管理 ------------------------------ */

function serializeAdminProduct(row) {
  return {
    id: row.id,
    categoryId: row.category_id,
    categoryName: row.category_name,
    name: row.name,
    subtitle: row.subtitle,
    description: row.description,
    tags: parseJson(row.tags, []),
    spec: row.spec,
    coverImage: row.cover_image,
    images: parseJson(row.images, []),
    price: row.price,
    originPrice: row.origin_price,
    stock: row.stock,
    subscribable: Boolean(row.subscribable),
    status: row.status,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    salesCount: row.sales_count || 0,
  };
}

/** GET /api/admin/products 商品列表（含下架） */
router.get(
  '/products',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePaging(req.query, 20, 100);
    const { keyword, status, categoryId } = req.query;
    const where = ['1=1'];
    const params = [];
    if (keyword) {
      where.push('p.name LIKE ?');
      params.push(`%${keyword}%`);
    }
    if (status) {
      where.push('p.status = ?');
      params.push(status);
    }
    if (categoryId) {
      where.push('p.category_id = ?');
      params.push(Number(categoryId));
    }
    const whereSql = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS c FROM products p WHERE ${whereSql}`).get(...params).c;
    const rows = db
      .prepare(
        `SELECT p.*, c.name AS category_name,
                (SELECT COALESCE(SUM(oi.quantity),0) FROM order_items oi
                 JOIN orders o ON o.id = oi.order_id
                 WHERE oi.product_id = p.id AND o.status IN ('paid','shipped','completed')) AS sales_count
         FROM products p JOIN categories c ON c.id = p.category_id
         WHERE ${whereSql} ORDER BY p.id DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, offset);
    ok(res, { list: rows.map(serializeAdminProduct), total, page, pageSize });
  }),
);

function pickProductPayload(body, { partial = false } = {}) {
  const out = {};
  const map = {
    categoryId: 'category_id',
    name: 'name',
    subtitle: 'subtitle',
    description: 'description',
    spec: 'spec',
    coverImage: 'cover_image',
    price: 'price',
    originPrice: 'origin_price',
    stock: 'stock',
    sortOrder: 'sort_order',
    status: 'status',
  };
  for (const [key, column] of Object.entries(map)) {
    if (body[key] !== undefined) out[column] = body[key];
  }
  if (body.tags !== undefined) out.tags = JSON.stringify(Array.isArray(body.tags) ? body.tags : []);
  if (body.images !== undefined) out.images = JSON.stringify(Array.isArray(body.images) ? body.images : []);
  if (body.subscribable !== undefined) out.subscribable = body.subscribable ? 1 : 0;

  if (!partial) {
    if (!out.name || String(out.name).trim() === '') throw badRequest('商品名称必填');
    if (!Number.isInteger(Number(out.price)) || Number(out.price) < 0) throw badRequest('售价必须是非负整数（单位：分）');
    if (!Number.isInteger(Number(out.category_id))) throw badRequest('请选择商品分类');
    out.name = String(out.name).trim();
    out.price = Number(out.price);
    out.stock = Number.isInteger(Number(out.stock)) ? Number(out.stock) : 0;
    out.origin_price = Number(out.origin_price) || 0;
    out.status = out.status === 'off' ? 'off' : 'on';
    out.subscribable = out.subscribable ?? 0;
  }
  return out;
}

/** POST /api/admin/products 新建商品 */
router.post(
  '/products',
  asyncHandler(async (req, res) => {
    const data = pickProductPayload(req.body || {});
    const db = getDb();
    const category = db.prepare('SELECT id FROM categories WHERE id = ?').get(data.category_id);
    if (!category) throw badRequest('分类不存在');
    const columns = Object.keys(data);
    const placeholders = columns.map(() => '?').join(',');
    const info = db
      .prepare(`INSERT INTO products (${columns.join(',')}) VALUES (${placeholders})`)
      .run(...columns.map((c) => data[c]));
    const row = db
      .prepare('SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?')
      .get(info.lastInsertRowid);
    ok(res, serializeAdminProduct(row));
  }),
);

/** PUT /api/admin/products/:id 编辑商品（只更新传入字段） */
router.put(
  '/products/:id',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const db = getDb();
    const existing = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!existing) throw notFound('商品不存在');
    const data = pickProductPayload(req.body || {}, { partial: true });
    if (data.price !== undefined && (!Number.isInteger(Number(data.price)) || Number(data.price) < 0)) {
      throw badRequest('售价必须是非负整数（单位：分）');
    }
    if (data.stock !== undefined && (!Number.isInteger(Number(data.stock)) || Number(data.stock) < 0)) {
      throw badRequest('库存必须是非负整数');
    }
    const columns = Object.keys(data);
    if (columns.length > 0) {
      const setSql = columns.map((c) => `${c} = ?`).join(', ');
      db.prepare(`UPDATE products SET ${setSql} WHERE id = ?`).run(...columns.map((c) => data[c]), id);
    }
    const row = db
      .prepare('SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?')
      .get(id);
    ok(res, serializeAdminProduct(row));
  }),
);

/** POST /api/admin/products/:id/stock 调整库存并记流水 */
router.post(
  '/products/:id/stock',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const delta = Number(req.body?.change);
    if (!Number.isInteger(delta) || delta === 0) throw badRequest('调整数量必须是非零整数');
    const db = getDb();
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!product) throw notFound('商品不存在');
    if (product.stock + delta < 0) throw badRequest('调整后库存不能为负数');
    transaction((tx) => {
      tx.prepare('UPDATE products SET stock = stock + ? WHERE id = ?').run(delta, id);
      tx.prepare(
        "INSERT INTO stock_logs (product_id, change, reason, ref_no) VALUES (?, ?, 'admin_adjust', ?)",
      ).run(id, delta, String(req.body?.refNo || '').slice(0, 40));
    });
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    ok(res, { id: row.id, stock: row.stock });
  }),
);

/** DELETE /api/admin/products/:id 下架（软删除，保留历史订单关联） */
router.delete(
  '/products/:id',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const info = db.prepare("UPDATE products SET status = 'off' WHERE id = ?").run(Number(req.params.id));
    if (info.changes === 0) throw notFound('商品不存在');
    ok(res, { offShelf: true });
  }),
);

/** GET /api/admin/categories 分类列表 */
router.get(
  '/categories',
  asyncHandler(async (req, res) => {
    const db = getDb();
    ok(res, db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC').all());
  }),
);

/* ------------------------------ 订单管理 ------------------------------ */

/** GET /api/admin/orders 全量订单 */
router.get(
  '/orders',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePaging(req.query, 20, 100);
    const { status, keyword, orderType } = req.query;
    const where = ['1=1'];
    const params = [];
    if (status && status !== 'all') {
      where.push('o.status = ?');
      params.push(status);
    }
    if (orderType) {
      where.push('o.order_type = ?');
      params.push(orderType);
    }
    if (keyword) {
      where.push('(o.order_no LIKE ? OR o.receiver LIKE ? OR o.receiver_phone LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    const whereSql = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS c FROM orders o WHERE ${whereSql}`).get(...params).c;
    const rows = db
      .prepare(
        `SELECT o.*, u.nickname AS user_nickname FROM orders o
         JOIN users u ON u.id = o.user_id
         WHERE ${whereSql} ORDER BY o.id DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, offset);
    const ids = rows.map((r) => r.id);
    const items = ids.length
      ? db.prepare(`SELECT * FROM order_items WHERE order_id IN (${ids.map(() => '?').join(',')})`).all(...ids)
      : [];
    const grouped = new Map();
    for (const it of items) {
      if (!grouped.has(it.order_id)) grouped.set(it.order_id, []);
      grouped.get(it.order_id).push(it);
    }
    ok(res, {
      total,
      page,
      pageSize,
      list: rows.map((r) => ({
        id: r.id,
        orderNo: r.order_no,
        orderType: r.order_type,
        status: r.status,
        userNickname: r.user_nickname,
        receiver: r.receiver,
        receiverPhone: r.receiver_phone,
        addressText: r.address_text,
        totalAmount: r.total_amount,
        shippingFee: r.shipping_fee,
        payAmount: r.pay_amount,
        channel: r.channel,
        createdAt: r.created_at,
        paidAt: r.paid_at,
        items: (grouped.get(r.id) || []).map((i) => ({
          name: i.product_name,
          quantity: i.quantity,
          price: i.price,
          spec: i.spec,
        })),
        itemCount: (grouped.get(r.id) || []).reduce((s, i) => s + i.quantity, 0),
      })),
    });
  }),
);

/** POST /api/admin/orders/:id/ship 发货 */
router.post(
  '/orders/:id/ship',
  asyncHandler(async (req, res) => {
    ok(res, shipOrder(Number(req.params.id)));
  }),
);

/* ------------------------------ 订阅管理 ------------------------------ */

/** GET /api/admin/subscriptions 全部订阅 */
router.get(
  '/subscriptions',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePaging(req.query, 20, 100);
    const { status } = req.query;
    const where = ['1=1'];
    const params = [];
    if (status && status !== 'all') {
      where.push('s.status = ?');
      params.push(status);
    }
    const whereSql = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS c FROM subscriptions s WHERE ${whereSql}`).get(...params).c;
    const rows = db
      .prepare(
        `SELECT s.*, p.name AS product_name, p.price, u.nickname AS user_nickname, u.phone AS user_phone
         FROM subscriptions s
         JOIN products p ON p.id = s.product_id
         JOIN users u ON u.id = s.user_id
         WHERE ${whereSql} ORDER BY s.next_run_date ASC LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, offset);
    ok(res, {
      total,
      page,
      pageSize,
      list: rows.map((r) => ({
        id: r.id,
        userNickname: r.user_nickname,
        userPhone: r.user_phone,
        productName: r.product_name,
        quantity: r.quantity,
        cycle: r.cycle,
        price: r.price,
        nextRunDate: r.next_run_date,
        status: r.status,
        deliveredCount: r.delivered_count,
      })),
    });
  }),
);

/* ------------------------------ 用户管理 ------------------------------ */

/** GET /api/admin/users 用户列表 */
router.get(
  '/users',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePaging(req.query, 20, 100);
    const { keyword } = req.query;
    const where = ['1=1'];
    const params = [];
    if (keyword) {
      where.push('(u.phone LIKE ? OR u.nickname LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`);
    }
    const whereSql = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS c FROM users u WHERE ${whereSql}`).get(...params).c;
    const rows = db
      .prepare(
        `SELECT u.id, u.phone, u.nickname, u.role, u.status, u.channel, u.created_at,
                (SELECT COUNT(*) FROM orders o WHERE o.user_id = u.id) AS order_count,
                (SELECT COALESCE(SUM(pay_amount),0) FROM orders o WHERE o.user_id = u.id AND o.status IN ('paid','shipped','completed')) AS total_spent,
                (SELECT COUNT(*) FROM subscriptions s WHERE s.user_id = u.id AND s.status = 'active') AS active_subs
         FROM users u WHERE ${whereSql} ORDER BY u.id DESC LIMIT ? OFFSET ?`,
      )
      .all(...params, pageSize, offset);
    ok(res, {
      total,
      page,
      pageSize,
      list: rows.map((r) => ({
        id: r.id,
        phone: r.phone,
        nickname: r.nickname,
        role: r.role,
        status: r.status,
        channel: r.channel,
        createdAt: r.created_at,
        orderCount: r.order_count,
        totalSpent: r.total_spent,
        activeSubscriptions: r.active_subs,
      })),
    });
  }),
);

/** POST /api/admin/users/:id/status 启用/停用账号 */
router.post(
  '/users/:id/status',
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status === 'disabled' ? 'disabled' : 'active';
    if (id === req.user.id) throw badRequest('不能停用自己的账号');
    const db = getDb();
    const info = db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, id);
    if (info.changes === 0) throw notFound('用户不存在');
    ok(res, { id, status });
  }),
);

export default router;