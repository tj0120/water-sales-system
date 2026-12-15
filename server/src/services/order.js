import { getDb, transaction } from '../db/index.js';
import { badRequest, notFound, ApiError, generateOrderNo } from '../lib/http.js';

/** 满 79 元免配送费，否则 8 元配送费（单位：分） */
export const FREE_SHIPPING_THRESHOLD = 7900;
export const SHIPPING_FEE = 800;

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

/**
 * 创建订单核心流程（单事务）：
 * 1. 校验并锁定商品与库存
 * 2. 扣减库存 + 写库存流水
 * 3. 生成订单主表与明细（商品信息快照）
 */
export function createOrder({ userId, items, addressId, remark = '', channel = 'h5', orderType = 'normal', subscriptionId = null }) {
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
    const orderNo = generateOrderNo(orderType === 'subscription' ? 'S' : 'W');
    const addressText = `${address.province}${address.city}${address.district}${address.detail}`;

    const info = tx
      .prepare(
        `INSERT INTO orders
          (order_no, user_id, order_type, subscription_id, total_amount, shipping_fee, pay_amount,
           status, receiver, receiver_phone, address_text, remark, channel)
         VALUES (?, ?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?, ?)`,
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
    };
  });
}

/** 支付成功：仅允许 pending -> paid */
export function markPaid(orderId, userId) {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, userId);
    if (!order) throw notFound('订单不存在');
    if (order.status === 'paid' || order.status === 'shipped' || order.status === 'completed') {
      return { orderNo: order.order_no, status: order.status, alreadyPaid: true };
    }
    if (order.status !== 'pending') throw badRequest(`订单状态为 ${order.status}，无法支付`);
    tx.prepare("UPDATE orders SET status = 'paid', paid_at = datetime('now') WHERE id = ?").run(orderId);
    return { orderNo: order.order_no, status: 'paid', alreadyPaid: false };
  });
}

/** 取消订单：仅 pending/paid 可取消，并回补库存 */
export function cancelOrder(orderId, userId, reason = '') {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(orderId, userId);
    if (!order) throw notFound('订单不存在');
    if (order.status === 'cancelled') return { orderNo: order.order_no, status: 'cancelled', alreadyCancelled: true };
    if (order.status === 'shipped' || order.status === 'completed') {
      throw badRequest('已发货或已完成的订单不能直接取消，请联系客服');
    }
    const items = tx.prepare('SELECT product_id, quantity FROM order_items WHERE order_id = ?').all(orderId);
    const restore = tx.prepare('UPDATE products SET stock = stock + ? WHERE id = ?');
    const logStock = tx.prepare(
      "INSERT INTO stock_logs (product_id, change, reason, ref_no) VALUES (?, ?, 'order_cancelled', ?)",
    );
    for (const it of items) {
      restore.run(it.quantity, it.product_id);
      logStock.run(it.product_id, it.quantity, order.order_no);
    }
    tx.prepare(
      "UPDATE orders SET status = 'cancelled', cancelled_at = datetime('now'), remark = CASE WHEN ? = '' THEN remark ELSE remark || ' | 取消原因: ' || ? END WHERE id = ?",
    ).run(String(reason || ''), String(reason || ''), orderId);
    return { orderNo: order.order_no, status: 'cancelled' };
  });
}

/** 发货（客服/后台操作） */
export function shipOrder(orderId) {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ?').get(orderId);
    if (!order) throw notFound('订单不存在');
    if (order.status !== 'paid') throw new ApiError(400, `订单状态为 ${order.status}，无法发货`, 'INVALID_STATUS');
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