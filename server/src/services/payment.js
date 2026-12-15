/**
 * 支付服务：本地 mock 模式与微信支付 APIv3（JSAPI / APP / H5）。
 * 所有真实支付都必须在验签、解密、核对商户号/AppID/金额之后才能标记订单已支付。
 */
import crypto from 'node:crypto';
import config from '../config.js';
import { ApiError, badRequest, conflict, notFound } from '../lib/http.js';
import { getDb } from '../db/index.js';
import { markPaidByOrderNo } from './order.js';
import {
  buildAppPayParams,
  buildAuthorization,
  buildJsapiPayParams,
  decryptResource,
  verifyWechatSignature,
} from './wechat-pay.js';

const WX = config.wechat;
const REQUEST_TIMEOUT_MS = 15000;
const CERT_TTL_MS = 6 * 60 * 60 * 1000;

let configuredVerifyKeys = null;
let fetchedCerts = new Map();
let fetchedAt = 0;
let certFetchPromise = null;

function normalizeSerial(value) {
  return String(value || '').replace(/[^0-9a-fA-F]/g, '').toUpperCase();
}

function ensureWechatReady() {
  if (config.paymentMode !== 'wechat') {
    throw new ApiError(400, '当前不是微信支付模式', 'PAYMENT_MODE_NOT_WECHAT');
  }
  if (!WX.appId || !WX.mchId || !WX.serialNo || !WX.privateKey || !WX.apiV3Key || !WX.notifyUrl) {
    throw new ApiError(503, '微信支付尚未配置完整', 'PAYMENT_NOT_CONFIGURED');
  }
}

function loadConfiguredVerifyKeys() {
  if (configuredVerifyKeys) return configuredVerifyKeys;
  const map = new Map();
  if (WX.publicKeyPath) {
    const key = crypto.createPublicKey(WX.publicKeyPath);
    if (!WX.publicKeyId) {
      throw new ApiError(503, '已配置微信支付公钥但缺少 WX_PUBLIC_KEY_ID', 'PAYMENT_NOT_CONFIGURED');
    }
    map.set(String(WX.publicKeyId).toUpperCase(), key);
  }
  if (WX.platformCertPath) {
    const cert = new crypto.X509Certificate(WX.platformCertPath);
    map.set(normalizeSerial(cert.serialNumber), cert.publicKey);
  }
  configuredVerifyKeys = { map, hasPublicKey: Boolean(WX.publicKeyPath) };
  return configuredVerifyKeys;
}

function getWechatAuth(method, urlPath, body) {
  return buildAuthorization({
    method,
    urlPath,
    body,
    mchId: WX.mchId,
    serialNo: WX.serialNo,
    privateKey: WX.privateKey,
  });
}

/** 调用微信支付 API；网络错误与网关错误统一转换为 502，不把底层信息直接暴露给前端 */
async function wechatRequest(method, urlPath, payload) {
  const body = payload === undefined ? '' : JSON.stringify(payload);
  let res;
  try {
    res = await fetch(`${WX.apiBase}${urlPath}`, {
      method,
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'User-Agent': 'water-sales/1.0',
        Authorization: getWechatAuth(method, urlPath, body),
      },
      body: method === 'GET' ? undefined : body,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    console.error('[wechat-pay] 网络请求失败:', err.message);
    throw new ApiError(502, '支付服务暂时不可用，请稍后重试', 'PAYMENT_GATEWAY_UNAVAILABLE');
  }
  const text = await res.text();
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    console.error('[wechat-pay] 网关返回错误:', res.status, data?.code || '', data?.message || text.slice(0, 200));
    throw new ApiError(502, '支付服务暂时不可用，请稍后重试', 'PAYMENT_GATEWAY_ERROR');
  }
  return data || {};
}

function certMatches(keyEntry, serial) {
  if (!keyEntry) return false;
  return String(serial || '').toUpperCase() === String(keyEntry.serial || '').toUpperCase();
}

function loadFxiedPlatformCert() {
  if (!WX.platformCertPath) return null;
  const cert = new crypto.X509Certificate(WX.platformCertPath);
  return { serial: normalizeSerial(cert.serialNumber), key: cert.publicKey };
}

async function refreshPlatformCertificates() {
  if (certFetchPromise) return certFetchPromise;
  certFetchPromise = (async () => {
    const data = await wechatRequest('GET', '/v3/certificates');
    const map = new Map();
    for (const item of data?.data || []) {
      const enc = item?.encrypt_certificate;
      if (!enc) continue;
      const pem = decryptResource({
        apiV3Key: WX.apiV3Key,
        ciphertext: enc.ciphertext,
        nonce: enc.nonce,
        associatedData: enc.associated_data,
      });
      const cert = new crypto.X509Certificate(pem);
      map.set(normalizeSerial(item.serial_no || cert.serialNumber), cert.publicKey);
    }
    if (map.size === 0) throw new Error('微信支付平台证书列表为空');
    fetchedCerts = map;
    fetchedAt = Date.now();
  })();
  try {
    await certFetchPromise;
  } finally {
    certFetchPromise = null;
  }
}

/** 根据回调头的 Wechatpay-Serial 找对应验签公钥，必要时拉取平台证书 */
async function resolveVerifyKey(serial) {
  const fixed = loadConfiguredVerifyKeys();
  if (WX.publicKeyPath && String(serial || '').toUpperCase() === String(WX.publicKeyId || '').toUpperCase()) {
    return fixed.map.get(String(WX.publicKeyId).toUpperCase());
  }
  const fixedCert = loadFxiedPlatformCert();
  if (fixedCert && certMatches(fixedCert, serial)) return fixedCert.key;

  let key = fetchedCerts.get(normalizeSerial(serial));
  if (!key || Date.now() - fetchedAt > CERT_TTL_MS) {
    await refreshPlatformCertificates();
    key = fetchedCerts.get(normalizeSerial(serial));
  }
  return key || null;
}

/**
 * 发起支付：返回前端调起支付所需参数。
 * 只有 mock 模式可以直接支付；微信模式一律先统一下单，再等回调确认。
 */
export async function createPayment(order, user, { channel = 'h5', clientIp = '127.0.0.1' } = {}) {
  if (order.status !== 'pending') {
    return { mode: config.paymentMode, alreadyPaid: ['paid', 'shipped', 'completed'].includes(order.status), status: order.status };
  }
  if (config.paymentMode === 'mock') {
    return {
      mode: 'mock',
      paymentMode: 'mock',
      payUrl: `/api/orders/${order.id}/pay`,
      payExpiresAt: order.expire_at || null,
    };
  }
  ensureWechatReady();

  const common = {
    mchid: WX.mchId,
    description: `清泉功能水订单 ${order.order_no}`,
    out_trade_no: order.order_no,
    notify_url: WX.notifyUrl,
    amount: { total: order.pay_amount, currency: 'CNY' },
  };
  if (order.expire_at) common.time_expire = `${order.expire_at.replace(' ', 'T')}Z`;

  if (channel === 'miniprogram') {
    if (!user?.openid) {
      throw new ApiError(409, '请先绑定微信或使用微信登录后再支付', 'WECHAT_OPENID_REQUIRED');
    }
    const data = await wechatRequest('POST', '/v3/pay/transactions/jsapi', {
      ...common,
      appid: WX.appId,
      payer: { openid: user.openid },
    });
    if (!data.prepay_id) throw new ApiError(502, '微信支付下单未返回预支付单号', 'PAYMENT_GATEWAY_ERROR');
    return {
      mode: 'wechat',
      paymentMode: 'wechat',
      channel: 'miniprogram',
      prepayId: data.prepay_id,
      payParams: buildJsapiPayParams({
        appId: WX.appId,
        prepayId: data.prepay_id,
        privateKey: WX.privateKey,
      }),
    };
  }

  if (channel === 'app') {
    const data = await wechatRequest('POST', '/v3/pay/transactions/app', {
      ...common,
      appid: WX.appAppId,
    });
    if (!data.prepay_id) throw new ApiError(502, '微信支付下单未返回预支付单号', 'PAYMENT_GATEWAY_ERROR');
    return {
      mode: 'wechat',
      paymentMode: 'wechat',
      channel: 'app',
      prepayId: data.prepay_id,
      appParams: buildAppPayParams({
        appId: WX.appAppId,
        mchId: WX.mchId,
        prepayId: data.prepay_id,
        privateKey: WX.privateKey,
      }),
    };
  }

  if (channel === 'h5' || channel === 'web') {
    const data = await wechatRequest('POST', '/v3/pay/transactions/h5', {
      ...common,
      appid: WX.h5AppId,
      scene_info: {
        payer_client_ip: String(clientIp || '127.0.0.1').slice(0, 64),
        h5_info: { type: 'Wap' },
      },
    });
    if (!data.h5_url) throw new ApiError(502, '微信支付下单未返回支付链接', 'PAYMENT_GATEWAY_ERROR');
    return { mode: 'wechat', paymentMode: 'wechat', channel: 'h5', h5Url: data.h5_url };
  }

  throw badRequest('不支持的支付端类型');
}

/** 发起微信退款；退款结果以回调/主动查询为准，不能仅凭 HTTP 200 就认为用户已到账 */
export async function createWechatRefund(order) {
  ensureWechatReady();
  const refundNotifyUrl =
    process.env.WX_REFUND_NOTIFY_URL ||
    (WX.notifyUrl.includes('/wechat/notify')
      ? WX.notifyUrl.replace('/wechat/notify', '/wechat/refund-notify')
      : '');
  const payload = {
    out_trade_no: order.order_no,
    out_refund_no: `R${order.order_no}`,
    reason: String(order.refund_reason || '用户申请退款').slice(0, 80),
    amount: { refund: order.pay_amount, total: order.pay_amount, currency: 'CNY' },
  };
  if (refundNotifyUrl) payload.notify_url = refundNotifyUrl;
  const data = await wechatRequest('POST', '/v3/refund/domestic/refunds', payload);
  return { refundId: data.refund_id || '', status: data.status || 'PROCESSING' };
}

/**
 * 验签并解密支付/退款回调。验签失败直接抛 401，由回调路由按微信规范返回失败。
 */
export async function parseWechatNotification(headers, rawBody) {
  ensureWechatReady();
  const h = headers || {};
  const timestamp = h['wechatpay-timestamp'];
  const nonce = h['wechatpay-nonce'];
  const signature = h['wechatpay-signature'];
  const serial = h['wechatpay-serial'];
  if (!timestamp || !nonce || !signature || !serial) {
    throw new ApiError(401, '缺少微信支付签名头', 'WECHAT_SIGNATURE_INVALID');
  }
  let body = rawBody;
  if (Buffer.isBuffer(body)) body = body.toString('utf8');
  if (typeof body !== 'string') body = JSON.stringify(body || {});
  const key = await resolveVerifyKey(serial);
  if (!key || !verifyWechatSignature({ timestamp, nonce, body, signature, publicKey: key })) {
    throw new ApiError(401, '微信支付回调验签失败', 'WECHAT_SIGNATURE_INVALID');
  }
  let envelope;
  try {
    envelope = JSON.parse(body);
  } catch {
    throw new ApiError(400, '微信支付回调报文不是合法 JSON', 'WECHAT_NOTIFY_INVALID');
  }
  if (!envelope?.resource || envelope.resource.algorithm !== 'AEAD_AES_256_GCM') {
    throw new ApiError(400, '微信支付回调 resource 缺失或算法不支持', 'WECHAT_NOTIFY_INVALID');
  }
  let plain;
  try {
    plain = decryptResource({
      apiV3Key: WX.apiV3Key,
      ciphertext: envelope.resource.ciphertext,
      nonce: envelope.resource.nonce,
      associatedData: envelope.resource.associated_data,
    });
  } catch (err) {
    console.error('[wechat-pay] 回调解密失败:', err.message);
    throw new ApiError(400, '微信支付回调解密失败', 'WECHAT_NOTIFY_INVALID');
  }
  return { id: envelope.id || '', eventType: envelope.event_type || '', data: JSON.parse(plain) };
}

/**
 * 处理支付成功交易：核对商户、金额后幂等入账。
 * 对已关闭订单的迟到支付不静默吞掉，进入自动退款状态，避免“钱收了单没了”。
 */
export async function settleWechatTransaction(data) {
  if (data.trade_state !== 'SUCCESS') return { handled: false, reason: 'not_success' };
  const allowedAppIds = new Set([WX.appId, WX.appAppId, WX.h5AppId].filter(Boolean).map(String));
  if (String(data.mchid) !== String(WX.mchId) || !allowedAppIds.has(String(data.appid))) {
    throw new ApiError(400, '回调商户号或 AppID 不匹配', 'WECHAT_MERCHANT_MISMATCH');
  }
  if (!data.out_trade_no) throw new ApiError(400, '回调缺少商户订单号', 'WECHAT_NOTIFY_INVALID');
  const db = getDb();
  const order = db.prepare('SELECT * FROM orders WHERE order_no = ?').get(data.out_trade_no);
  if (!order) throw notFound('回调对应的订单不存在');
  const total = Number(data.amount?.total);
  if (!Number.isInteger(total) || total !== order.pay_amount || data.amount?.currency !== 'CNY') {
    throw new ApiError(400, '回调金额与订单金额不一致', 'WECHAT_AMOUNT_MISMATCH');
  }
  const transactionId = String(data.transaction_id || '');
  if (!transactionId) throw new ApiError(400, '回调缺少微信支付交易号', 'WECHAT_NOTIFY_INVALID');

  if (order.status === 'pending') {
    const result = markPaidByOrderNo(order.order_no, {
      transactionId,
      paidVia: 'wechat',
    });
    return { handled: true, ...result };
  }

  if (['paid', 'shipped', 'completed'].includes(order.status)) {
    if (order.transaction_id && order.transaction_id !== transactionId) {
      throw new ApiError(409, '订单已由另一笔微信交易支付', 'WECHAT_TRANSACTION_CONFLICT');
    }
    if (!order.transaction_id) {
      db.prepare(
        "UPDATE orders SET paid_via = 'wechat', transaction_id = ? WHERE id = ? AND (transaction_id IS NULL OR transaction_id = '')",
      ).run(transactionId, order.id);
    }
    return { handled: true, alreadyPaid: true, orderNo: order.order_no, status: order.status };
  }

  if (order.status === 'cancelled') {
    if (order.refund_status === 'refunded') {
      return { handled: true, alreadyPaid: true, latePaid: true, refundStatus: 'refunded' };
    }
    if (order.transaction_id && order.transaction_id !== transactionId) {
      throw new ApiError(409, '已关闭订单已记录另一笔微信交易', 'WECHAT_TRANSACTION_CONFLICT');
    }
    const used = db.prepare('SELECT id FROM orders WHERE transaction_id = ? AND id <> ?').get(transactionId, order.id);
    if (used) throw new ApiError(409, '微信支付交易号已被其他订单使用', 'WECHAT_TRANSACTION_CONFLICT');
    // processing 且已有 refund_id：说明退款请求已经成功发出，等回调或管理员重试即可
    const alreadyRequested = order.refund_status === 'processing' && Boolean(order.refund_id);
    const update = db.prepare(
      `UPDATE orders
         SET paid_via = 'wechat', transaction_id = ?, paid_at = COALESCE(paid_at, datetime('now')),
             refund_status = 'processing', refund_amount = pay_amount,
             refund_reason = CASE WHEN refund_status = 'requested' THEN refund_reason ELSE '订单关闭后收到支付，自动退款' END,
             refund_requested_at = COALESCE(refund_requested_at, datetime('now'))
       WHERE id = ?`,
    ).run(transactionId, order.id);
    return {
      handled: true,
      latePaid: true,
      refundStatus: 'processing',
      orderNo: order.order_no,
      orderId: order.id,
      // 无 refund_id 的 processing 可能是发起退款前进程中断；支付回调重试时重新发起
      needAutoRefund: !alreadyRequested,
    };
  }

  return { handled: false, reason: 'unknown_status' };
}

/** 仅供单元测试：清理内存缓存，避免测试间串数据 */
export function resetPaymentCaches() {
  configuredVerifyKeys = null;
  fetchedCerts = new Map();
  fetchedAt = 0;
  certFetchPromise = null;
}
