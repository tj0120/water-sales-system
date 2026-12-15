import { Router } from 'express';
import { parseWechatNotification, settleWechatTransaction } from '../services/payment.js';
import { autoRefundLateOrder, settleWechatRefund } from '../services/refund.js';

const router = Router();

function ackSuccess(res) {
  // 微信支付 APIv3 约定：处理成功返回 200/204 且无需应答报文；失败才需返回 FAIL JSON
  return res.status(204).end();
}

function ackFail(res, err) {
  const status = err?.status >= 400 && err?.status < 600 ? err.status : 500;
  return res.status(status >= 500 ? 500 : status).json({ code: 'FAIL', message: '失败' });
}

/**
 * 微信支付结果通知。必须先验签再解密，核对商户号/AppID/金额后幂等入账。
 * 微信要求 2xx 才算接收成功，非 2xx 会按策略重试。
 */
router.post('/wechat/notify', async (req, res) => {
  try {
    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const notification = await parseWechatNotification(req.headers, rawBody);
    if (notification.eventType === 'TRANSACTION.SUCCESS') {
      const result = await settleWechatTransaction(notification.data);
      // 已关闭订单的迟到支付：先记账进入 processing，再发起（或重试）微信退款。
      // 若之后任一步失败，回调返回非 2xx，微信重试时会从同一状态继续，不会卡死。
      if (result?.needAutoRefund) await autoRefundLateOrder(result.orderId);
    }
    return ackSuccess(res);
  } catch (err) {
    console.error('[wechat-notify] 处理失败:', err.message);
    return ackFail(res, err);
  }
});

/** 微信退款结果通知；退款成功最终状态以这里为准（模拟支付则同步完成） */
router.post('/wechat/refund-notify', async (req, res) => {
  try {
    const rawBody = req.rawBody || JSON.stringify(req.body || {});
    const notification = await parseWechatNotification(req.headers, rawBody);
    if (notification.eventType.startsWith('REFUND.')) {
      settleWechatRefund(notification.data);
    }
    return ackSuccess(res);
  } catch (err) {
    console.error('[wechat-refund-notify] 处理失败:', err.message);
    return ackFail(res, err);
  }
});

export default router;
