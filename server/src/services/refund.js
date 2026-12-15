/**
 * 退款状态机：
 *   用户申请 requested → 管理员同意 → 模拟支付立即 refunded；微信支付 processing → 回调 refunded
 *   管理员驳回 → rejected；微信退款异常 → failed（可重新审核/重试）
 * 退款完成时只回补一次库存；已超时取消的订单收到迟到支付后只退款，不重复回补库存。
 */
import config from '../config.js';
import { getDb, transaction } from '../db/index.js';
import { ApiError, badRequest, conflict, notFound } from '../lib/http.js';
import { restoreOrderStock } from './order.js';
import { createWechatRefund } from './payment.js';

const REFUNDABLE_STATUSES = ['paid', 'shipped', 'completed'];

function getOrder(orderId) {
  const order = getDb().prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderId));
  if (!order) throw notFound('订单不存在');
  return order;
}

function getOwnOrder(orderId, userId) {
  const order = getDb()
    .prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?')
    .get(Number(orderId), userId);
  if (!order) throw notFound('订单不存在');
  return order;
}

/** 用户申请退款（整单退款）。重复申请幂等。 */
export function requestRefund(orderId, userId, reason = '') {
  const cleanReason = String(reason || '').trim().slice(0, 200);
  if (cleanReason.length < 2) throw badRequest('请填写退款原因（至少 2 个字）');
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(Number(orderId), userId);
    if (!order) throw notFound('订单不存在');
    if (order.refund_status === 'refunded') {
      return { orderNo: order.order_no, refundStatus: 'refunded', alreadyRefunded: true };
    }
    if (['requested', 'processing'].includes(order.refund_status)) {
      return { orderNo: order.order_no, refundStatus: order.refund_status, alreadyRequested: true };
    }
    if (order.status === 'pending') throw badRequest('待支付订单请直接取消，无需申请退款');
    if (!REFUNDABLE_STATUSES.includes(order.status)) {
      throw conflict(`订单状态为 ${order.status}，当前不能申请退款`, 'ORDER_NOT_REFUNDABLE');
    }
    tx.prepare(
      `UPDATE orders
         SET refund_status = 'requested', refund_amount = pay_amount, refund_reason = ?,
             refund_reject_reason = '', refund_requested_at = datetime('now'), refunded_at = NULL
       WHERE id = ?`,
    ).run(cleanReason, order.id);
    return { orderNo: order.order_no, refundStatus: 'requested', alreadyRequested: false };
  });
}

/** 用户在管理员处理前撤回申请 */
export function withdrawRefund(orderId, userId) {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ? AND user_id = ?').get(Number(orderId), userId);
    if (!order) throw notFound('订单不存在');
    if (order.status === 'cancelled' && order.paid_at) throw conflict('订单已关闭，退款正在处理', 'REFUND_NOT_WITHDRAWABLE');
    if (order.refund_status !== 'requested') {
      if (['', 'rejected'].includes(order.refund_status)) return { orderNo: order.order_no, refundStatus: '', alreadyWithdrawn: true };
      throw conflict('当前退款状态不能撤回', 'REFUND_NOT_WITHDRAWABLE');
    }
    tx.prepare(
      `UPDATE orders SET refund_status = '', refund_reason = '', refund_amount = 0,
         refund_requested_at = NULL, refund_reject_reason = '' WHERE id = ?`,
    ).run(order.id);
    return { orderNo: order.order_no, refundStatus: '', withdrawn: true };
  });
}

/** 管理员驳回退款申请 */
export function rejectRefund(orderId, reason = '') {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderId));
    if (!order) throw notFound('订单不存在');
    if (order.refund_status === 'rejected') return { orderNo: order.order_no, refundStatus: 'rejected', alreadyRejected: true };
    if (order.refund_status !== 'requested') {
      throw conflict('当前退款状态不能驳回', 'REFUND_NOT_REVIEWABLE');
    }
    tx.prepare(
      "UPDATE orders SET refund_status = 'rejected', refund_reject_reason = ? WHERE id = ?",
    ).run(String(reason || '').trim().slice(0, 200), order.id);
    return { orderNo: order.order_no, refundStatus: 'rejected' };
  });
}

/** 退款成功落账：取消订单、回补库存（仅一次）、字段幂等 */
export function finalizeRefund(orderId, { refundId = '' } = {}) {
  return transaction((tx) => {
    const order = tx.prepare('SELECT * FROM orders WHERE id = ?').get(Number(orderId));
    if (!order) throw notFound('订单不存在');
    if (order.refund_status === 'refunded') {
      return { orderNo: order.order_no, refundStatus: 'refunded', alreadyRefunded: true };
    }
    // 已因超时/取消关闭的订单库存早已回补，迟到支付退款时不能二次回补
    const alreadyCancelled = order.status === 'cancelled';
    if (!alreadyCancelled) restoreOrderStock(tx, order);
    const cancelReason = order.cancel_reason || '退款完成';
    tx.prepare(
      `UPDATE orders
         SET status = 'cancelled', cancelled_at = COALESCE(cancelled_at, datetime('now')),
             cancel_reason = ?, refund_status = 'refunded', refund_amount = pay_amount,
             refund_id = CASE WHEN ? = '' THEN refund_id ELSE ? END, refunded_at = datetime('now')
       WHERE id = ?`,
    ).run(cancelReason, refundId, refundId, order.id);
    return { orderNo: order.order_no, refundStatus: 'refunded' };
  });
}

export function markRefundProcessing(orderId, refundId = '') {
  const db = getDb();
  db.prepare(
    "UPDATE orders SET refund_status = 'processing', refund_id = COALESCE(NULLIF(?, ''), refund_id) WHERE id = ? AND refund_status <> 'refunded'",
  ).run(String(refundId || ''), Number(orderId));
  const row = db.prepare('SELECT refund_status FROM orders WHERE id = ?').get(Number(orderId));
  return { refundStatus: row?.refund_status || 'processing' };
}

export function markRefundFailed(orderId, refundId = '') {
  const db = getDb();
  db.prepare(
    "UPDATE orders SET refund_status = 'failed', refund_id = COALESCE(NULLIF(?, ''), refund_id) WHERE id = ? AND refund_status <> 'refunded'",
  ).run(String(refundId || ''), Number(orderId));
  const row = db.prepare('SELECT refund_status FROM orders WHERE id = ?').get(Number(orderId));
  return { refundStatus: row?.refund_status || 'failed' };
}

/**
 * 调用微信退款并落账。调用前订单应已置 processing，且 order.paid_via 必须是 wechat。
 * 同一订单的 out_refund_no 固定为 R{order_no}，所以网络超时/重复点击由微信侧幂等，
 * 不会重复退款；这里只根据最新状态回写本地记录。
 */
async function submitWechatRefund(order) {
  try {
    const result = await createWechatRefund(order);
    if (result.status === 'SUCCESS') return finalizeRefund(order.id, { refundId: result.refundId });
    if (['CLOSED', 'ABNORMAL'].includes(result.status)) {
      markRefundFailed(order.id, result.refundId);
      const fresh = getOrder(order.id);
      if (fresh.refund_status === 'refunded') {
        return { orderNo: fresh.order_no, refundStatus: 'refunded', alreadyRefunded: true };
      }
      throw new ApiError(502, '微信退款未成功，请稍后重试', 'REFUND_FAILED');
    }
    markRefundProcessing(order.id, result.refundId);
    return { orderNo: order.order_no, refundStatus: 'processing', refundId: result.refundId || '' };
  } catch (err) {
    // 只在仍为 processing 时回退 failed；若回调已先一步把订单置为 refunded，绝不覆盖。
    const current = getOrder(order.id);
    if (current.refund_status === 'processing') markRefundFailed(order.id);
    throw err;
  }
}

/**
 * 管理员同意退款。mock 支付当场完成；微信支付订单（依据 order.paid_via 判断）
 * 调官方退款接口，接口受理后进入 processing，退款成功回调到达后再置为 refunded。
 * 即使当前 PAYMENT_MODE 是 mock，也绝不能把真实微信已付订单“假退款”。
 */
export async function approveRefund(orderId) {
  let order = getOrder(orderId);
  if (order.refund_status === 'refunded') {
    return { orderNo: order.order_no, refundStatus: 'refunded', alreadyRefunded: true };
  }
  if (!['requested', 'failed'].includes(order.refund_status)) {
    throw conflict('当前退款状态不能同意退款', 'REFUND_NOT_REVIEWABLE');
  }
  if (order.paid_via !== 'wechat') {
    return finalizeRefund(order.id);
  }

  // 先占位 processing，避免重复点击并发调用退款接口
  const placeholder = getDb()
    .prepare(
      "UPDATE orders SET refund_status = 'processing' WHERE id = ? AND refund_status IN ('requested','failed')",
    )
    .run(order.id);
  if (placeholder.changes === 0) {
    order = getOrder(order.id);
    if (order.refund_status === 'refunded') return { orderNo: order.order_no, refundStatus: 'refunded', alreadyRefunded: true };
    throw conflict('退款正在处理中，请勿重复操作', 'REFUND_IN_PROGRESS');
  }
  order = getOrder(order.id);
  return submitWechatRefund(order);
}

/**
 * 管理员补偿重试：callback 丢失或进程在发起退款前中断时，允许对处理中/失败订单
 * 再次调用同一 out_refund_no 的退款接口（微信幂等），并据结果落账或修复状态。
 */
export async function retryRefund(orderId) {
  const order = getOrder(orderId);
  if (order.refund_status === 'refunded') {
    return { orderNo: order.order_no, refundStatus: 'refunded', alreadyRefunded: true };
  }
  if (order.paid_via !== 'wechat') {
    throw conflict('只有微信支付订单需要重试微信退款', 'REFUND_NOT_WECHAT');
  }
  if (!['processing', 'failed'].includes(order.refund_status)) {
    throw conflict('当前退款状态不能重试', 'REFUND_NOT_RETRYABLE');
  }
  if (order.refund_status !== 'processing') markRefundProcessing(order.id);
  return submitWechatRefund(getOrder(order.id));
}

/**
 * 已关闭订单收到迟到支付后的自动退款。订单状态已 cancelled（库存已回补），
 * 这里只发起/重试退款并把结果落账；即使进入 processing 后进程崩溃，支付回调重试
 * 仍会因 refund_status=processing 且无 refund_id 再次进入本函数，不会永久卡住。
 */
export async function autoRefundLateOrder(orderId) {
  let order = getOrder(orderId);
  if (order.refund_status === 'refunded') {
    return { orderNo: order.order_no, refundStatus: 'refunded', alreadyRefunded: true };
  }
  if (
    order.status !== 'cancelled' ||
    order.paid_via !== 'wechat' ||
    !order.transaction_id ||
    !['requested', 'processing', 'failed'].includes(order.refund_status)
  ) {
    throw conflict('订单不是待自动退款的迟到支付订单', 'NOT_LATE_PAID_ORDER');
  }
  if (order.refund_status !== 'processing') {
    getDb()
      .prepare("UPDATE orders SET refund_status = 'processing' WHERE id = ? AND refund_status <> 'refunded'")
      .run(order.id);
  }
  return submitWechatRefund(getOrder(order.id));
}

/** 微信退款结果回调处理（已由回调路由完成验签与解密） */
export function settleWechatRefund(data) {
  if (!data.mchid || String(data.mchid) !== String(config.wechat.mchId)) {
    throw new ApiError(400, '退款回调商户号不匹配', 'WECHAT_MERCHANT_MISMATCH');
  }
  if (!data.out_trade_no) throw new ApiError(400, '退款回调缺少商户订单号', 'WECHAT_NOTIFY_INVALID');
  const order = getDb().prepare('SELECT * FROM orders WHERE order_no = ?').get(data.out_trade_no);
  if (!order) throw notFound('退款回调对应的订单不存在');
  if (data.out_refund_no !== `R${order.order_no}`) {
    throw new ApiError(400, '退款回调的退款单号与订单不匹配', 'WECHAT_REFUND_NO_MISMATCH');
  }
  const refundTotal = Number(data.amount?.refund);
  const total = Number(data.amount?.total);
  if (
    !Number.isInteger(refundTotal) ||
    !Number.isInteger(total) ||
    refundTotal !== order.pay_amount ||
    total !== order.pay_amount
  ) {
    throw new ApiError(400, '退款回调金额与订单不一致', 'WECHAT_AMOUNT_MISMATCH');
  }
  const refundId = String(data.refund_id || '');
  if (data.refund_status === 'SUCCESS') {
    if (!refundId) throw new ApiError(400, '退款回调缺少微信退款单号', 'WECHAT_NOTIFY_INVALID');
    return finalizeRefund(order.id, { refundId });
  }
  if (data.refund_status === 'PROCESSING') return markRefundProcessing(order.id, refundId);
  if (['CLOSED', 'ABNORMAL'].includes(data.refund_status)) return markRefundFailed(order.id, refundId);
  return { orderNo: order.order_no, refundStatus: order.refund_status, ignored: true };
}

export { getOwnOrder };
