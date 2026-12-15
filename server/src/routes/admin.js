import { Router } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import config from '../config.js';
import { getDb, transaction } from '../db/index.js';
import { asyncHandler, ok, badRequest, conflict, notFound, parsePaging, parseJson } from '../lib/http.js';
import { writeAudit } from '../lib/audit.js';
import { ROLES } from '../lib/permissions.js';
import { requireStaff } from '../middleware/auth.js';
import { requirePermission } from '../middleware/permission.js';
import { shipOrder, expirePendingOrders } from '../services/order.js';
import { approveRefund, rejectRefund, retryRefund } from '../services/refund.js';

const router = Router();
router.use(requireStaff);

/* ------------------------------ 数据看板 ------------------------------ */

/** GET /api/admin/dashboard 运营总览 */
router.get(
  '/dashboard',
  requirePermission('dashboard:read'),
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
         FROM orders WHERE status IN ('paid','shipped','completed')
           AND date(created_at,'localtime') = date('now','localtime')`,
      )
      .get();
    const userCount = db.prepare('SELECT COUNT(*) AS c FROM users').get().c;
    const activeSubs = db.prepare("SELECT COUNT(*) AS c FROM subscriptions WHERE status = 'active'").get().c;
    const pendingShip = db.prepare("SELECT COUNT(*) AS c FROM orders WHERE status = 'paid'").get().c;
    const pendingRefund = db
      .prepare("SELECT COUNT(*) AS c FROM orders WHERE refund_status IN ('requested','failed')")
      .get().c;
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
         WHERE date(created_at,'localtime') >= date('now','localtime','-6 days')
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
      pendingRefundCount: pendingRefund,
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
  requirePermission('products:read'),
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
  const text = (value) => String(value ?? '').trim();
  const intField = (key, column, label) => {
    if (body[key] === undefined) return;
    const value = Number(body[key]);
    if (body[key] === '' || !Number.isInteger(value) || value < 0) {
      throw badRequest(`${label}必须是非负整数`);
    }
    out[column] = value;
  };
  let out = {};
  if (body.name !== undefined) {
    out.name = text(body.name);
    if (!out.name) throw badRequest('商品名称必填');
  }
  if (body.subtitle !== undefined) out.subtitle = text(body.subtitle).slice(0, 200);
  if (body.description !== undefined) out.description = text(body.description).slice(0, 5000);
  if (body.spec !== undefined) out.spec = text(body.spec).slice(0, 100);
  if (body.coverImage !== undefined) out.cover_image = text(body.coverImage).slice(0, 500);
  intField('categoryId', 'category_id', '分类');
  intField('price', 'price', '售价');
  intField('originPrice', 'origin_price', '划线价');
  intField('stock', 'stock', '库存');
  intField('sortOrder', 'sort_order', '排序');
  if (body.status !== undefined) {
    if (!['on', 'off'].includes(body.status)) throw badRequest('商品状态只能是 on 或 off');
    out.status = body.status;
  }
  if (body.tags !== undefined) {
    if (!Array.isArray(body.tags)) throw badRequest('商品标签必须是数组');
    out.tags = JSON.stringify(body.tags.map((t) => String(t).trim()).filter(Boolean).slice(0, 20));
  }
  if (body.images !== undefined) {
    if (!Array.isArray(body.images)) throw badRequest('商品图片必须是数组');
    out.images = JSON.stringify(body.images.map((t) => String(t).trim()).filter(Boolean).slice(0, 10));
  }
  if (body.subscribable !== undefined) out.subscribable = body.subscribable ? 1 : 0;

  if (!partial) {
    if (!out.name) throw badRequest('商品名称必填');
    if (out.price === undefined) throw badRequest('售价必填');
    if (out.category_id === undefined) throw badRequest('请选择商品分类');
    out = Object.assign(
      {
        subtitle: '',
        description: '',
        tags: '[]',
        spec: '',
        cover_image: '',
        images: '[]',
        origin_price: 0,
        stock: 0,
        subscribable: 0,
        status: 'on',
        sort_order: 0,
      },
      out,
    );
  }
  return out;
}

/** POST /api/admin/products 新建商品 */
router.post(
  '/products',
  requirePermission('products:write'),
  asyncHandler(async (req, res) => {
    const data = pickProductPayload(req.body || {});
    const db = getDb();
    const category = db.prepare('SELECT id FROM categories WHERE id = ?').get(data.category_id);
    if (!category) throw badRequest('分类不存在');
    const info = transaction((tx) => {
      const columns = Object.keys(data);
      const placeholders = columns.map(() => '?').join(',');
      const created = tx
        .prepare(`INSERT INTO products (${columns.join(',')}) VALUES (${placeholders})`)
        .run(...columns.map((c) => data[c]));
      if (data.stock > 0) {
        tx.prepare(
          "INSERT INTO stock_logs (product_id, change, reason, ref_no) VALUES (?, ?, 'admin_adjust', ?)",
        ).run(created.lastInsertRowid, data.stock, '新建商品期初库存');
      }
      return created;
    });
    const row = db
      .prepare('SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?')
      .get(info.lastInsertRowid);
    writeAudit(req, 'product.create', {
      targetType: 'product',
      targetId: row.id,
      detail: { name: row.name, price: row.price, stock: row.stock },
    });
    ok(res, serializeAdminProduct(row));
  }),
);

/** PUT /api/admin/products/:id 编辑商品（只更新传入字段） */
router.put(
  '/products/:id',
  requirePermission('products:write'),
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
    if (data.stock !== undefined) {
      // 库存只能通过增量接口调整，防止“编辑弹窗打开期间的旧库存快照”覆盖实时库存。
      // 兼容旧后台仍回传未变化库存的请求；只要值已变化就拒绝，要求刷新后用调库存接口。
      if (data.stock !== existing.stock) {
        throw conflict('库存已发生变化，请刷新后使用“调库存”按增量调整', 'STOCK_MUST_USE_ADJUST');
      }
      delete data.stock;
    }
    if (data.category_id !== undefined) {
      const category = db.prepare('SELECT id FROM categories WHERE id = ?').get(data.category_id);
      if (!category) throw badRequest('分类不存在');
    }
    transaction((tx) => {
      const columns = Object.keys(data);
      if (columns.length > 0) {
        const setSql = columns.map((c) => `${c} = ?`).join(', ');
        tx.prepare(`UPDATE products SET ${setSql} WHERE id = ?`).run(...columns.map((c) => data[c]), id);
      }
    });
    const row = db
      .prepare('SELECT p.*, c.name AS category_name FROM products p JOIN categories c ON c.id = p.category_id WHERE p.id = ?')
      .get(id);
    writeAudit(req, 'product.update', {
      targetType: 'product',
      targetId: id,
      detail: { fields: Object.keys(req.body || {}) },
    });
    ok(res, serializeAdminProduct(row));
  }),
);

/** POST /api/admin/products/:id/stock 调整库存并记流水 */
router.post(
  '/products/:id/stock',
  requirePermission('products:write'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const delta = Number(req.body?.change);
    if (!Number.isInteger(delta) || delta === 0) throw badRequest('调整数量必须是非零整数');
    const db = getDb();
    const product = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    if (!product) throw notFound('商品不存在');
    if (product.stock + delta < 0) throw badRequest('调整后库存不能为负数');
    const changed = transaction((tx) => {
      const info = tx
        .prepare('UPDATE products SET stock = stock + ? WHERE id = ? AND stock + ? >= 0')
        .run(delta, id, delta);
      if (info.changes === 0) throw badRequest('调整后库存不能为负数');
      tx.prepare(
        "INSERT INTO stock_logs (product_id, change, reason, ref_no) VALUES (?, ?, 'admin_adjust', ?)",
      ).run(id, delta, String(req.body?.refNo || '').slice(0, 40));
      return info.changes;
    });
    if (changed === 0) throw badRequest('调整后库存不能为负数');
    const row = db.prepare('SELECT * FROM products WHERE id = ?').get(id);
    writeAudit(req, 'product.stock_adjust', {
      targetType: 'product',
      targetId: id,
      detail: { change: delta, stockBefore: product.stock, stockAfter: row.stock },
    });
    ok(res, { id: row.id, stock: row.stock });
  }),
);

/** DELETE /api/admin/products/:id 下架（软删除，保留历史订单关联） */
router.delete(
  '/products/:id',
  requirePermission('products:write'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const info = db.prepare("UPDATE products SET status = 'off' WHERE id = ?").run(Number(req.params.id));
    if (info.changes === 0) throw notFound('商品不存在');
    writeAudit(req, 'product.off_shelf', { targetType: 'product', targetId: req.params.id });
    ok(res, { offShelf: true });
  }),
);

/** GET /api/admin/categories 分类列表 */
router.get(
  '/categories',
  requirePermission('products:read'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    ok(res, db.prepare('SELECT * FROM categories ORDER BY sort_order ASC, id ASC').all());
  }),
);

/* ------------------------------ 订单管理 ------------------------------ */

/** GET /api/admin/orders 全量订单 */
router.get(
  '/orders',
  requirePermission('orders:read'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePaging(req.query, 20, 100);
    const { status, keyword, orderType, refundStatus } = req.query;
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
    if (refundStatus) {
      where.push('o.refund_status = ?');
      params.push(refundStatus);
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
        statusText: r.status === 'cancelled' && r.refund_status === 'refunded'
          ? '已退款'
          : { pending: '待支付', paid: '待发货', shipped: '待收货', completed: '已完成', cancelled: '已取消' }[r.status] || r.status,
        userNickname: r.user_nickname,
        subscriptionId: r.subscription_id,
        receiver: r.receiver,
        receiverPhone: r.receiver_phone,
        addressText: r.address_text,
        totalAmount: r.total_amount,
        shippingFee: r.shipping_fee,
        payAmount: r.pay_amount,
        channel: r.channel,
        remark: r.remark,
        paidVia: r.paid_via || '',
        transactionId: r.transaction_id || '',
        payExpiresAt: r.expire_at || null,
        cancelReason: r.cancel_reason || '',
        refundStatus: r.refund_status || '',
        refundAmount: r.refund_amount || 0,
        refundReason: r.refund_reason || '',
        refundRejectReason: r.refund_reject_reason || '',
        refundRequestedAt: r.refund_requested_at || null,
        refundedAt: r.refunded_at || null,
        createdAt: r.created_at,
        paidAt: r.paid_at,
        shippedAt: r.shipped_at,
        completedAt: r.completed_at,
        cancelledAt: r.cancelled_at,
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
  requirePermission('orders:write'),
  asyncHandler(async (req, res) => {
    const result = shipOrder(Number(req.params.id));
    writeAudit(req, 'order.ship', { targetType: 'order', targetId: req.params.id, detail: result });
    ok(res, result);
  }),
);

/** POST /api/admin/orders/expire-now 手动补偿扫描超时未支付订单 */
router.post(
  '/orders/expire-now',
  requirePermission('orders:write'),
  asyncHandler(async (req, res) => {
    const result = expirePendingOrders({ limit: req.body?.limit });
    writeAudit(req, 'order.expire_scan', {
      targetType: 'order',
      detail: { checked: result.checked, expired: result.expired.length, failed: result.failed.length },
    });
    ok(res, {
      checked: result.checked,
      expired: result.expired.length,
      failed: result.failed,
    });
  }),
);

/** POST /api/admin/orders/:id/refund/approve 同意退款 */
router.post(
  '/orders/:id/refund/approve',
  requirePermission('orders:write'),
  asyncHandler(async (req, res) => {
    const result = await approveRefund(Number(req.params.id));
    writeAudit(req, 'order.refund_approve', {
      targetType: 'order',
      targetId: req.params.id,
      detail: result,
    });
    ok(res, result);
  }),
);

/** POST /api/admin/orders/:id/refund/retry 重试/补偿微信退款（幂等 out_refund_no） */
router.post(
  '/orders/:id/refund/retry',
  requirePermission('orders:write'),
  asyncHandler(async (req, res) => {
    const result = await retryRefund(Number(req.params.id));
    writeAudit(req, 'order.refund_retry', {
      targetType: 'order',
      targetId: req.params.id,
      detail: result,
    });
    ok(res, result);
  }),
);

/** POST /api/admin/orders/:id/refund/reject 驳回退款申请 */
router.post(
  '/orders/:id/refund/reject',
  requirePermission('orders:write'),
  asyncHandler(async (req, res) => {
    const result = rejectRefund(Number(req.params.id), req.body?.reason);
    writeAudit(req, 'order.refund_reject', {
      targetType: 'order',
      targetId: req.params.id,
      detail: { reason: String(req.body?.reason || '').slice(0, 200) },
    });
    ok(res, result);
  }),
);

/* ------------------------------ 订阅管理 ------------------------------ */

/** GET /api/admin/subscriptions 全部订阅 */
router.get(
  '/subscriptions',
  requirePermission('subscriptions:read'),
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
  requirePermission('users:read'),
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
  requirePermission('users:write'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const status = req.body?.status;
    if (!['active', 'disabled'].includes(status)) throw badRequest('账号状态只能是 active 或 disabled');
    if (id === req.user.id) throw badRequest('不能停用自己的账号');
    const db = getDb();
    const target = db.prepare('SELECT id, role, status FROM users WHERE id = ?').get(id);
    if (!target) throw notFound('用户不存在');
    if (status === 'disabled' && target.role === 'admin') {
      const admins = db
        .prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND status = 'active'")
        .get().c;
      if (admins <= 1) throw conflict('不能停用最后一个管理员账号', 'LAST_ADMIN');
    }
    const info = db.prepare('UPDATE users SET status = ? WHERE id = ?').run(status, id);
    if (info.changes === 0) throw notFound('用户不存在');
    writeAudit(req, 'user.status', {
      targetType: 'user',
      targetId: id,
      detail: { before: target.status, after: status },
    });
    ok(res, { id, status });
  }),
);

/** POST /api/admin/users/:id/role 调整后台角色（仅管理员） */
router.post(
  '/users/:id/role',
  requirePermission('users:write'),
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const role = String(req.body?.role || '');
    if (!ROLES.includes(role)) throw badRequest(`角色只能是 ${ROLES.join('/')}`);
    if (id === req.user.id) throw badRequest('不能修改自己的角色，请让其他管理员操作');
    const db = getDb();
    const target = db.prepare('SELECT id, role FROM users WHERE id = ?').get(id);
    if (!target) throw notFound('用户不存在');
    if (target.role === 'admin' && role !== 'admin') {
      const admins = db.prepare("SELECT COUNT(*) AS c FROM users WHERE role = 'admin' AND status = 'active'").get().c;
      if (admins <= 1) throw conflict('不能降低最后一个管理员账号的角色', 'LAST_ADMIN');
    }
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, id);
    writeAudit(req, 'user.role_change', {
      targetType: 'user',
      targetId: id,
      detail: { before: target.role, after: role },
    });
    ok(res, { id, role });
  }),
);

/* ------------------------------ 图片上传 ------------------------------ */

const IMAGE_TYPES = {
  'image/png': { ext: 'png', magic: (b) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) },
  'image/jpeg': { ext: 'jpg', magic: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  'image/gif': { ext: 'gif', magic: (b) => ['GIF87a', 'GIF89a'].includes(b.subarray(0, 6).toString('ascii')) },
  'image/webp': {
    ext: 'webp',
    magic: (b) => b.subarray(0, 4).toString('ascii') === 'RIFF' && b.subarray(8, 12).toString('ascii') === 'WEBP',
  },
};

/** 后台商品图片上传：接收 data URL，按魔数校验真实格式后落盘到 /uploads */
router.post(
  '/uploads/image',
  requirePermission('uploads:write'),
  asyncHandler(async (req, res) => {
    let dataUrl = req.body?.dataUrl;
    if (!dataUrl && req.body?.base64) {
      dataUrl = `data:${req.body?.mimeType || 'image/png'};base64,${req.body.base64}`;
    }
    if (typeof dataUrl !== 'string') throw badRequest('请提供 dataUrl 或 base64 图片数据');
    const match = dataUrl.match(/^data:(image\/(?:png|jpeg|gif|webp));base64,([A-Za-z0-9+/=\s]+)$/);
    if (!match) throw badRequest('仅支持 PNG / JPEG / GIF / WebP 的 base64 图片');
    const mime = match[1];
    const buffer = Buffer.from(match[2].replace(/\s+/g, ''), 'base64');
    if (buffer.length === 0) throw badRequest('图片内容为空');
    if (buffer.length > config.uploadMaxBytes) {
      throw badRequest(`图片不能超过 ${Math.round(config.uploadMaxBytes / 1024 / 1024)} MB`);
    }
    const type = IMAGE_TYPES[mime];
    if (!type || !type.magic(buffer)) throw badRequest('图片文件内容与声明格式不符');

    const dir = path.join(config.projectRoot, 'server', 'data', 'uploads');
    fs.mkdirSync(dir, { recursive: true });
    const filename = `img-${Date.now()}-${crypto.randomBytes(6).toString('hex')}.${type.ext}`;
    fs.writeFileSync(path.join(dir, filename), buffer, { flag: 'wx' });
    const url = `/uploads/${filename}`;
    writeAudit(req, 'upload.image', {
      targetType: 'upload',
      targetId: filename,
      detail: { size: buffer.length, mime },
    });
    ok(res, { url, size: buffer.length, mime });
  }),
);

/* ------------------------------ 审计日志 ------------------------------ */

/** GET /api/admin/audit-logs 后台操作审计（仅管理员与只读审计角色） */
router.get(
  '/audit-logs',
  requirePermission('audit:read'),
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePaging(req.query, 20, 100);
    const { action, keyword } = req.query;
    const where = ['1=1'];
    const params = [];
    if (action) {
      where.push('action = ?');
      params.push(String(action));
    }
    if (keyword) {
      where.push('(actor_name LIKE ? OR target_id LIKE ? OR detail LIKE ?)');
      params.push(`%${keyword}%`, `%${keyword}%`, `%${keyword}%`);
    }
    const whereSql = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS c FROM admin_audit_logs WHERE ${whereSql}`).get(...params).c;
    const rows = db
      .prepare(`SELECT * FROM admin_audit_logs WHERE ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...params, pageSize, offset);
    ok(res, {
      total,
      page,
      pageSize,
      list: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        actorName: r.actor_name,
        actorRole: r.actor_role,
        action: r.action,
        targetType: r.target_type,
        targetId: r.target_id,
        detail: parseJson(r.detail, {}),
        ip: r.ip,
        createdAt: r.created_at,
      })),
    });
  }),
);

export default router;
