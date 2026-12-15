import { getDb, transaction } from '../db/index.js';
import { badRequest, conflict, notFound, ApiError, generateOrderNo } from '../lib/http.js';
import config from '../config.js';

/** 满 79 元免配送费，否则 8 元配送费（单位：分） */
export const FREE_SHIPPING_THRESHOLD = 7900;
export const SHIPPING_FEE = 800;

export const PAID_STATUSES = ['paid', 'shipped', 'completed'];

export function calcShipping(totalAmount) {
  return totalAmount >= FREE_SHIPPING_THRESHOLD ? 0 : SHIPPING_FEE;
}

function productRow(tx, productId) {
  const row = tx
    .prepare('SELECT id, name, spec, cover_image, price, stock, status, subscribable FROM products WHERE id = ?')
    .get(productId);
  if (!row) throw notFound(`商品 ${productId} 不存在`);
  if (row.status !== 'on') throw badRequest(`商品「${row.name}」已下架`);
  return row;
}

/** 订单号冲突时重试，避免同一秒高并发下极小概率撞号直接返回 500 */
function uniqueOrderNo(tx, prefix) {
  for (let i = 0; i < 8; i += 1) {
    const orderNo = generateOrderNo(prefix);
    const exists = tx.prepare('SELECT id FROM orders WHERE order_no = ?').get(orderNo);
    if (!exists) return orderNo;
  }
  throw new ApiError(500, '订单号生成失败，请重试', 'ORDER_NO_EXHAUSTED');
}

/** 回补订单库存并写流水。调用前必须确认订单只会从「未取消」进入「取消」一次。 */
export function restoreOrderStock(tx, order) {
  const items = tx.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(order.id);
  const restore = tx.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
  const logStock = tx.prepare(
    "INSERT INTO stock_logs (product_id, change, reason, ref_no) VALUES (?, ?, 'order_cancelled', ?)",
  );
  for (const it of items) {
    restore.run(it.quantity, it.product_id);
    logStock.run(it.product_id, it.quantity, order.order_no);
  }
}

/**
 * 创建订单核心流程（单事务）：
 * 1. 校验并锁定商品与库存
 * 2. 扣减库存 + 写库存流水
 * 3. 生成订单主表与明细（商品信息快照）
 */
export function createOrder({
  userId,
  items,
  addressId,
  remark = '',
  channel = 'h5',
  orderType = 'normal',
  subscriptionId = null,
}) {
  if (!Array.isArray(items) || items.length === 0) throw badRequest('订单商品不能为空');

  return transaction((tx) => {
    const address = tx
      .prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?')
      .get(Number(addressId), userId);
    if (!address) throw badRequest('请选择有效的收货地址');

    // 合并同商品行，避免重复行导致库存校验失真
    const merged = new Map();
    for (const item of items) {
      const pid = Number(item.productId);
      const qty = Number(item.quantity);
      if (!Number.isInteger(pid) || pid <= 0) throw badRequest('商品参数错误');
      if (!Number.isInteger(qty) || qty <= 0) throw badRequest('商品数量错误');
      if (qty > 999) throw badRequest('单个商品数量不能超过 999');
      merged.set(pid, (merged.get(pid) || 0) + qty);
    }

    const lines = [];
    let totalAmount = 0;
    for (const [pid, qty] of merged) {
      const product = productRow(tx, pid);
      if (product.stock < qty) {
        throw badRequest(`「${product.name}」库存不足，当前仅剩 ${product.stock} 件`);
      }
      lines.push({ product, qty });
      totalAmount += product.price * qty;
    }

    const shippingFee = calcShipping(totalAmount);
    const payAmount = totalAmount + shippingFee;
    const orderNo = uniqueOrderNo(tx, orderType === 'subscription' ? 'S' : 'W');
    const addressText = `${address.province}${address.city}${address.district}${address.detail}`;

    const info = tx
      .prepare(
        `INSERT INTO orders
          (order_no, user_id, order_type, subscription_id, total_amount, shipping_fee, pay_amount,
           status, receiver, receiver_phone, address_text, remark, channel, expire_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?, datetime('now', ?))`,
      )
      .run(
        orderNo,
        userId,
        orderType,
        subscriptionId,
        totalAmount,
        shippingFee,
        payAmount,
        address.receiver,
        address.phone,
        addressText,
        String(remark || '').slice(0, 200),
        channel,
        `+${config.orderExpireMinutes} minutes`,
      );

    const orderId = info.lastInsertRowid;
    const insertItem = tx.prepare(
      `INSERT INTO order_items (order_id, product_id, product_name, spec, cover_image, price, quantity)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    );
    const deductStock = tx.prepare('UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?');
    const logStock = tx.prepare(
      "INSERT INTO stock_logs (product_id, change, reason, ref_no) VALUES (?, ?, 'order_created', ?)",
    );

    for (const { product, qty } of lines) {
      insertItem.run(orderId, product.id, product.name, product.spec, product.cover_image, product.price, qty);
      const changed = deductStock.run(qty, product.id, qty);
      // 并发下库存可能被抢占，以条件更新结果为准
      if (changed.changes === 0) throw badRequest(`「${product.name}」库存不足，请调整数量后重试`);
      logStock.run(product.id, -qty, orderNo);
    }

    return {
      orderId,
      orderNo,
      totalAmount,
      shippingFee,
      payAmount,
      status: 'pending',
      expireAt: tx.prepare('SELECT expire_at FROM orders WHERE id = ?').get(orderId).expire_at,
    };
  });
}

/** 事务内标记订单已支付，供用户支付、后台确认、微信回调复用 */
export function markPaidTx(tx, order, { transactionId = '', paidVia = 'mock' } = {}) {
  if (['paid', 'shipped', 'completed'].includes(order.status)) {
    return {
      orderNo: order.order_no,
      status: order.status,
      alreadyPaid: true,
      paidVia: order.paid_via || paidVia,
      transactionId: order.transaction_id || transactionId,
    };
  }
  if (order.status !== 'pending') throw conflict(`订单状态为 ${order.status}，无法支付`, 'ORDER_NOT_PAYABLE');

  const txn = String(transactionId || '').slice(0, 64);
  if (txn) {
    const used = tx.prepare('SELECT id FROM orders WHERE transaction_id = ? AND id <> ?').get(txn, order.id);
    if (used) throw conflict('支付交易号已被其他订单使用', 'TRANSACTION_ID_CONFLICT');
  }
  tx.prepare(
    `UPDATE orders
       SET status = 'paid', paid_at = datetime('now'), paid_via = ?,
           transaction_id = CASE WHEN ? = '' THEN transaction_id ELSE ? END
     WHERE id = ? AND status = 'pending'`,
  ).run(paidVia, txn, txn, order.id);
  return {
    orderNo: order.order_no,
    status: 'paid',
    alreadyPaid: false,
    paidVia,
    transactionId: txn || order.transaction_id || null,
  };
}

/** 支付成功：仅允许 pending -> paid；重复调用幂等 */
export function markPaid(orderId, userId, options = {}) {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, userId);
    if (!order) throw notFound('订单不存在');
    return markPaidTx(tx, order, options);
  });
}

/** 微信回调没有用户态，按商户订单号定位并做同样幂等的状态迁移 */
export function markPaidByOrderNo(orderNo, options = {}) {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE order_no = ?').get(orderNo);
    if (!order) throw notFound('订单不存在');
    return markPaidTx(tx, order, options);
  });
}

/** 取消订单：pending 可直接取消；paid 仅在模拟支付模式可取消并记为已退款 */
export function cancelOrder(orderId, userId, reason = '') {
  const cleanReason = String(reason || '').trim().slice(0, 200);
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, userId);
    if (!order) throw notFound('订单不存在');
    if (order.status === 'cancelled') {
      return {
        orderNo: order.order_no,
        status: 'cancelled',
        alreadyCancelled: true,
        refundStatus: order.refund_status || '',
      };
    }
    if (order.status === 'shipped' || order.status === 'completed') {
      throw badRequest('已发货或已完成的订单不能直接取消，请申请退款');
    }
    if (order.status === 'paid' && order.paid_via === 'wechat') {
      throw conflict('微信支付订单请在订单详情申请退款', 'REFUND_REQUIRED');
    }

    restoreOrderStock(tx, order);
    const wasPaid = order.status === 'paid';
    tx.prepare(
      `UPDATE orders
         SET status = 'cancelled', cancelled_at = datetime('now'), cancel_reason = ?,
             refund_status = CASE WHEN ? = 1 THEN 'refunded' ELSE refund_status END,
             refund_amount = CASE WHEN ? = 1 THEN pay_amount ELSE refund_amount END,
             refund_reason = CASE WHEN ? = 1 THEN ? ELSE refund_reason END,
             refunded_at = CASE WHEN ? = 1 THEN datetime('now') ELSE refunded_at END
       WHERE id = ?`,
    ).run(cleanReason, wasPaid ? 1 : 0, wasPaid ? 1 : 0, wasPaid ? 1 : 0, cleanReason, wasPaid ? 1 : 0, orderId);
    return {
      orderNo: order.order_no,
      status: 'cancelled',
      refundStatus: wasPaid ? 'refunded' : order.refund_status || '',
    };
  });
}

/**
 * 超时关闭单个待支付订单。状态条件更新，重复调用不会重复回补库存。
 */
export function expireOrder(orderId, reason = '支付超时自动取消') {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) throw notFound('订单不存在');
    if (order.status !== 'pending') {
      return { orderId: order.id, orderNo: order.order_no, skipped: true, status: order.status };
    }
    restoreOrderStock(tx, order);
    tx.prepare(
      `UPDATE orders SET status = 'cancelled', cancelled_at = datetime('now'), cancel_reason = ?
       WHERE id = ? AND status = 'pending'`,
    ).run(String(reason).slice(0, 200), order.id);
    return { orderId: order.id, orderNo: order.order_no, status: 'cancelled', expired: true };
  });
}

/** 扫描并关闭所有超过支付截止时间的待支付订单 */
export function expirePendingOrders({ limit = config.orderExpiryBatchSize } = {}) {
  const db = getDb();
  const max = Math.max(1, Math.min(1000, Number(limit) || config.orderExpiryBatchSize));
  const due = db
    .prepare(
      `SELECT id FROM orders
       WHERE status = 'pending'
         AND COALESCE(expire_at, datetime(created_at, ?)) <= datetime('now')
       ORDER BY COALESCE(expire_at, created_at) ASC LIMIT ?`,
    )
    .all(`+${config.orderExpireMinutes} minutes`, max);

  const expired = [];
  const failed = [];
  for (const row of due) {
    try {
      const result = expireOrder(row.id);
      if (result.expired) expired.push(result);
    } catch (err) {
      failed.push({ orderId: row.id, reason: err.message });
    }
  }
  return { checked: due.length, expired, failed };
}

/** 发货（客服/后台操作） */
export function shipOrder(orderId) {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) throw notFound('订单不存在');
    if (order.status !== 'paid') throw new ApiError(400, `订单状态为 ${order.status}，无法发货`, 'INVALID_STATUS');
    if (['requested', 'processing', 'failed'].includes(order.refund_status)) {
      throw conflict('该订单有退款申请正在处理，暂时不能发货', 'ORDER_REFUND_PENDING');
    }
    tx.prepare("UPDATE orders SET status = 'shipped', shipped_at = datetime('now') WHERE id = ?").run(orderId);
    return { orderNo: order.order_no, status: 'shipped' };
  });
}

/** 确认收货 */
export function completeOrder(orderId, userId) {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, userId);
    if (!order) throw notFound('订单不存在');
    if (order.status !== 'shipped') throw badRequest('只有已发货订单可确认收货');
    tx.prepare("UPDATE orders SET status = 'completed', completed_at = datetime('now') WHERE id = ?").run(orderId);
    return { orderNo: order.order_no, status: 'completed' };
  });
}
