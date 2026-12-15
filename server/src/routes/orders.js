import { Router } from 'express';
import config from '../config.js';
import { getDb, transaction } from '../db/index.js';
import {
  asyncHandler,
  ok,
  badRequest,
  conflict,
  notFound,
  parsePaging,
} from '../lib/http.js';
import { requireAuth } from '../middleware/auth.js';
import {
  createOrder,
  markPaid,
  cancelOrder,
  completeOrder,
  expireOrder,
  calcShipping,
  FREE_SHIPPING_THRESHOLD,
  PAID_STATUSES,
} from '../services/order.js';
import { createPayment } from '../services/payment.js';
import { requestRefund, withdrawRefund } from '../services/refund.js';
import { loadCart } from './cart.js';

const router = Router();

const STATUS_TEXT = {
  pending: '待支付',
  paid: '待发货',
  shipped: '待收货',
  completed: '已完成',
  cancelled: '已取消',
};

const REFUND_TEXT = {
  requested: '退款审核中',
  processing: '退款处理中',
  refunded: '已退款',
  rejected: '退款被驳回',
  failed: '退款失败，请联系客服',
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
    statusText:
      row.status === 'cancelled' && row.refund_status === 'refunded'
        ? '已退款'
        : STATUS_TEXT[row.status] || row.status,
    receiver: row.receiver,
    receiverPhone: row.receiver_phone,
    addressText: row.address_text,
    remark: row.remark,
    channel: row.channel,
    payExpiresAt: row.expire_at || null,
    cancelReason: row.cancel_reason || '',
    paymentMode: config.paymentMode,
    paidVia: row.paid_via || '',
    refundStatus: row.refund_status || '',
    refundStatusText: REFUND_TEXT[row.refund_status] || '',
    refundAmount: row.refund_amount || 0,
    refundReason: row.refund_reason || '',
    refundRejectReason: row.refund_reject_reason || '',
    refundRequestedAt: row.refund_requested_at || null,
    refundedAt: row.refunded_at || null,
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

/** 把购物车或立即购买的 items 统一成结算预览（服务端计算价格与配送费） */
function buildPreview(req, directItems) {
  const db = getDb();
  let items;
  if (Array.isArray(directItems)) {
    if (directItems.length === 0) throw badRequest('结算商品不能为空');
    const merged = new Map();
    for (const raw of directItems) {
      const pid = Number(raw?.productId);
      const qty = Number(raw?.quantity);
      if (!Number.isInteger(pid) || pid <= 0) throw badRequest('商品参数错误');
      if (!Number.isInteger(qty) || qty <= 0 || qty > 999) throw badRequest('商品数量错误');
      merged.set(pid, (merged.get(pid) || 0) + qty);
    }
    items = [];
    for (const [pid, qty] of merged) {
      const p = db
        .prepare(
          `SELECT p.*, c.name AS category_name FROM products p
           JOIN categories c ON c.id = p.category_id WHERE p.id = ?`,
        )
        .get(pid);
      if (!p) throw badRequest('商品不存在');
      const available = p.status === 'on' && p.stock >= qty;
      items.push({
        id: null,
        productId: p.id,
        name: p.name,
        subtitle: p.subtitle,
        spec: p.spec,
        coverImage: p.cover_image,
        price: p.price,
        quantity: qty,
        stock: p.stock,
        available,
        offShelf: p.status !== 'on',
        subtotal: p.price * qty,
      });
    }
  } else {
    const cart = loadCart(req.user.id);
    if (cart.items.length === 0) throw badRequest('购物车为空');
    items = cart.items;
  }
  const invalidCount = items.filter((i) => i.offShelf || !i.available).length;
  const totalAmount = items
    .filter((i) => i.available && !i.offShelf)
    .reduce((sum, i) => sum + i.subtotal, 0);
  const shippingFee = calcShipping(totalAmount);
  const address = db
    .prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC LIMIT 1')
    .get(req.user.id);
  return {
    items,
    invalidCount,
    totalAmount,
    shippingFee,
    payAmount: totalAmount + shippingFee,
    freeShippingThreshold: FREE_SHIPPING_THRESHOLD,
    defaultAddress: address
      ? {
          id: address.id,
          receiver: address.receiver,
          phone: address.phone,
          fullAddress: `${address.province}${address.city}${address.district}${address.detail}`,
        }
      : null,
  };
}

/** GET /api/orders/preview 结算页预览：按当前购物车或指定商品计算金额 */
router.get(
  '/preview',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, buildPreview(req, undefined));
  }),
);

/** POST /api/orders/preview 立即购买结算预览（items 可选；不传则按购物车） */
router.post(
  '/preview',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, buildPreview(req, req.body?.items));
  }),
);

/** POST /api/orders 提交订单（从购物车或直接购买） */
router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { addressId, remark, items, fromCart, channel } = req.body || {};
    const db = getDb();
    const finalChannel = channel || req.user.channel || 'h5';

    let result;
    if (fromCart) {
      // 读取购物车、建订单、扣库存、清空购物车必须在同一个事务里，
      // 否则并发提交或中途失败会出现「扣了库存没清购物车 / 重复下单」。
      result = transaction((tx) => {
        const cart = loadCart(req.user.id);
        if (cart.items.length === 0) throw badRequest('购物车为空');
        if (cart.items.some((i) => i.offShelf || !i.available)) {
          throw badRequest('购物车中存在已下架或库存不足的商品，请先调整后再结算');
        }
        const order = createOrder({
          userId: req.user.id,
          items: cart.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
          addressId,
          remark,
          channel: finalChannel,
        });
        tx.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
        return order;
      });
    } else {
      result = createOrder({
        userId: req.user.id,
        items,
        addressId,
        remark,
        channel: finalChannel,
      });
    }

    ok(res, {
      ...result,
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

/**
 * POST /api/orders/:id/payment
 * 获取支付参数：mock 返回模拟收银台地址；wechat 模式返回 uni.requestPayment 所需参数。
 */
router.post(
  '/:id/payment',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const order = db
      .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
      .get(Number(req.params.id), req.user.id);
    if (!order) throw notFound('订单不存在');
    if (order.status === 'pending' && order.expire_at && order.expire_at <= db.prepare("SELECT datetime('now') AS now").get().now) {
      expireOrder(order.id);
      throw conflict('订单已超时关闭，请重新下单', 'ORDER_EXPIRED');
    }
    if (order.status === 'cancelled') {
      throw conflict(`订单状态为 ${order.status}，无法支付`, 'ORDER_NOT_PAYABLE');
    }
    const requestedChannel = req.body?.channel || req.user.channel || 'h5';
    const channel = ['miniprogram', 'app', 'h5', 'web'].includes(requestedChannel)
      ? requestedChannel
      : 'h5';
    const result = await createPayment(order, req.user, { channel, clientIp: req.ip });
    ok(res, result);
  }),
);

/** POST /api/orders/:id/pay 模拟支付成功（仅 PAYMENT_MODE=mock 可用） */
router.post(
  '/:id/pay',
  requireAuth,
  asyncHandler(async (req, res) => {
    if (config.paymentMode !== 'mock') {
      throw conflict('当前为真实支付模式，请调用 /payment 获取支付参数', 'PAYMENT_MODE_NOT_MOCK');
    }
    const db = getDb();
    const order = db
      .prepare(
        `SELECT *, CASE WHEN expire_at IS NOT NULL AND expire_at <= datetime('now') THEN 1 ELSE 0 END AS expired
         FROM orders WHERE id = ? AND user_id = ?`,
      )
      .get(Number(req.params.id), req.user.id);
    if (!order) throw notFound('订单不存在');
    if (order.status === 'pending' && order.expired) {
      expireOrder(order.id);
      throw conflict('订单已超时关闭，请重新下单', 'ORDER_EXPIRED');
    }
    const result = markPaid(order.id, req.user.id, { paidVia: 'mock' });
    const updated = db.prepare('SELECT paid_at, status FROM orders WHERE id = ?').get(order.id);
    ok(res, { ...result, status: updated.status, paidAt: updated.paid_at });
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

/** POST /api/orders/:id/refund 申请整单退款 */
router.post(
  '/:id/refund',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, requestRefund(Number(req.params.id), req.user.id, req.body?.reason));
  }),
);

/** POST /api/orders/:id/refund/withdraw 撤回尚未审核的退款申请 */
router.post(
  '/:id/refund/withdraw',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, withdrawRefund(Number(req.params.id), req.user.id));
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
export { serializeOrder, attachItems, STATUS_TEXT, REFUND_TEXT, PAID_STATUSES };
