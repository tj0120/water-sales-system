import { Router } from 'express';
import { getDb } from '../db/index.js';
import {
  asyncHandler,
  ok,
  badRequest,
  notFound,
  parsePaging,
} from '../lib/http.js';
import { requireAuth } from '../middleware/auth.js';
import { createOrder, markPaid, cancelOrder, completeOrder, calcShipping, FREE_SHIPPING_THRESHOLD } from '../services/order.js';
import { loadCart } from './cart.js';
import config from '../config.js';

const router = Router();

const STATUS_TEXT = {
  pending: '待支付',
  paid: '待发货',
  shipped: '待收货',
  completed: '已完成',
  cancelled: '已取消',
};

function serializeOrder(row, items) {
  return {
    id: row.id,
    orderNo: row.order_no,
    orderType: row.order_type,
    subscriptionId: row.subscription_id,
    totalAmount: row.total_amount,
    shippingFee: row.shipping_fee,
    payAmount: row.pay_amount,
    status: row.status,
    statusText: STATUS_TEXT[row.status] || row.status,
    receiver: row.receiver,
    receiverPhone: row.receiver_phone,
    addressText: row.address_text,
    remark: row.remark,
    channel: row.channel,
    paidAt: row.paid_at,
    shippedAt: row.shipped_at,
    completedAt: row.completed_at,
    cancelledAt: row.cancelled_at,
    createdAt: row.created_at,
    items: (items || []).map((i) => ({
      productId: i.product_id,
      name: i.product_name,
      spec: i.spec,
      coverImage: i.cover_image,
      price: i.price,
      quantity: i.quantity,
      subtotal: i.price * i.quantity,
    })),
  };
}

function attachItems(db, orders) {
  if (orders.length === 0) return [];
  const ids = orders.map((o) => o.id);
  const placeholders = ids.map(() => '?').join(',');
  const items = db
    .prepare(`SELECT * FROM order_items WHERE order_id IN (${placeholders})`)
    .all(...ids);
  const grouped = new Map();
  for (const it of items) {
    if (!grouped.has(it.order_id)) grouped.set(it.order_id, []);
    grouped.get(it.order_id).push(it);
  }
  return orders.map((o) => serializeOrder(o, grouped.get(o.id) || []));
}

/** GET /api/orders/preview 结算页预览：按购物车或指定商品计算金额 */
router.get(
  '/preview',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const cart = loadCart(req.user.id);
    if (cart.items.length === 0) throw badRequest('购物车为空');
    const invalid = cart.items.filter((i) => i.offShelf || !i.available);
    const address = db
      .prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC LIMIT 1')
      .get(req.user.id);
    const shippingFee = calcShipping(cart.totalAmount);
    ok(res, {
      items: cart.items,
      invalidCount: invalid.length,
      totalAmount: cart.totalAmount,
      shippingFee,
      payAmount: cart.totalAmount + shippingFee,
      freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
      defaultAddress: address
        ? {
            id: address.id,
            receiver: address.receiver,
            phone: address.phone,
            fullAddress: `${address.province}${address.city}${address.district}${address.detail}`,
          }
        : null,
    });
  }),
);

/** POST /api/orders 提交订单（从购物车或直接购买） */
router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { addressId, remark, items, fromCart, channel } = req.body || {};
    const db = getDb();

    let orderItems = items;
    if (fromCart) {
      const cart = loadCart(req.user.id);
      if (cart.items.length === 0) throw badRequest('购物车为空');
      orderItems = cart.items
        .filter((i) => !i.offShelf && i.available)
        .map((i) => ({ productId: i.productId, quantity: i.quantity }));
    }

    const result = createOrder({
      userId: req.user.id,
      items: orderItems,
      addressId,
      remark,
      channel: channel || req.user.channel || 'h5',
    });

    if (fromCart) {
      db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
    }

    ok(res, {
      ...result,
      // 演示环境的模拟收银台地址；真实接入需替换为支付网关返回参数
      payUrl: config.paymentMode === 'mock' ? `/api/orders/${result.orderId}/pay` : null,
      paymentMode: config.paymentMode,
    });
  }),
);

/** GET /api/orders 我的订单列表，支持状态筛选 */
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { page, pageSize, offset } = parsePaging(req.query);
    const status = req.query.status;
    const where = ['user_id = ?'];
    const params = [req.user.id];
    if (status && status !== 'all') {
      where.push('status = ?');
      params.push(status);
    }
    const whereSql = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS c FROM orders WHERE ${whereSql}`).get(...params).c;
    const rows = db
      .prepare(`SELECT * FROM orders WHERE ${whereSql} ORDER BY id DESC LIMIT ? OFFSET ?`)
      .all(...params, pageSize, offset);
    ok(res, { list: attachItems(db, rows), total, page, pageSize, hasMore: offset + rows.length < total });
  }),
);

/** GET /api/orders/:id 订单详情 */
router.get(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const row = db
      .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
      .get(Number(req.params.id), req.user.id);
    if (!row) throw notFound('订单不存在');
    const items = db.prepare('SELECT * FROM order_items WHERE order_id = ?').all(row.id);
    ok(res, serializeOrder(row, items));
  }),
);

/** POST /api/orders/:id/pay 模拟支付成功回调 */
router.post(
  '/:id/pay',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = markPaid(Number(req.params.id), req.user.id);
    ok(res, { ...result, paidAt: new Date().toISOString() });
  }),
);

/** POST /api/orders/:id/cancel 取消订单 */
router.post(
  '/:id/cancel',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = cancelOrder(Number(req.params.id), req.user.id, req.body?.reason);
    ok(res, result);
  }),
);

/** POST /api/orders/:id/complete 确认收货 */
router.post(
  '/:id/complete',
  requireAuth,
  asyncHandler(async (req, res) => {
    const result = completeOrder(Number(req.params.id), req.user.id);
    ok(res, result);
  }),
);

export default router;
export { serializeOrder, attachItems, STATUS_TEXT };