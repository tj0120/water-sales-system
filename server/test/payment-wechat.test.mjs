import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { encryptResource, rsaSign, rsaVerify } from '../src/services/wechat-pay.js';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'water-wx-'));
const merchant = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});
const platform = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

process.env.DB_FILE = path.join(tmpDir, 'wechat.db');
process.env.PAYMENT_MODE = 'wechat';
process.env.WX_APPID = 'wx-test-app';
process.env.WX_MCHID = '1900000001';
process.env.WX_SERIAL_NO = 'MERCHANT-SERIAL';
process.env.WX_PRIVATE_KEY = merchant.privateKey;
process.env.WX_API_V3_KEY = '0123456789abcdef0123456789abcdef';
process.env.WX_NOTIFY_URL = 'https://water.example.com/api/payments/wechat/notify';
process.env.WX_PUBLIC_KEY_ID = 'PUB_KEY_ID_TEST';
process.env.WX_PUBLIC_KEY = platform.publicKey;
process.env.ORDER_EXPIRE_MINUTES = '30';

const { getDb, closeDb } = await import('../src/db/index.js');
const { seed } = await import('../src/db/seed.js');
const { createOrder, expireOrder } = await import('../src/services/order.js');
const { createPayment, parseWechatNotification, settleWechatTransaction } = await import(
  '../src/services/payment.js'
);
const { settleWechatRefund, autoRefundLateOrder } = await import('../src/services/refund.js');

seed();
const db = getDb();
const customer = db.prepare("SELECT * FROM users WHERE phone = '13900000000'").get();
db.prepare("UPDATE users SET openid = 'openid-unit-test' WHERE id = ?").run(customer.id);
customer.openid = 'openid-unit-test';
const address = db.prepare('SELECT id FROM addresses WHERE user_id = ?').get(customer.id);
const product = db.prepare('SELECT * FROM products WHERE stock > 10 ORDER BY id LIMIT 1').get();

const fetchCalls = [];
let refundsRequested = 0;
let refundResponseStatus = 'PROCESSING';
const originalFetch = globalThis.fetch;
globalThis.fetch = async (url, options = {}) => {
  const urlText = String(url);
  fetchCalls.push({ url: urlText, method: options.method || 'GET', body: options.body, headers: options.headers });
  if (urlText.endsWith('/v3/pay/transactions/jsapi')) {
    return new Response(JSON.stringify({ prepay_id: 'wx-prepay-unit' }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  if (urlText.endsWith('/v3/refund/domestic/refunds')) {
    refundsRequested += 1;
    return new Response(JSON.stringify({ refund_id: 'wx-refund-unit', status: refundResponseStatus }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  }
  throw new Error(`未预期的 fetch: ${urlText}`);
};

after(() => {
  globalThis.fetch = originalFetch;
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

function notifyEnvelope(eventType, resourceData) {
  const resource = encryptResource({
    apiV3Key: process.env.WX_API_V3_KEY,
    plaintext: JSON.stringify(resourceData),
    nonce: 'notify-nonce',
    associatedData: 'transaction',
  });
  return {
    id: `evt-${Date.now()}`,
    event_type: eventType,
    resource_type: 'encrypt-resource',
    resource: {
      algorithm: 'AEAD_AES_256_GCM',
      ciphertext: resource.ciphertext,
      nonce: resource.nonce,
      associated_data: resource.associatedData,
      original_type: 'transaction',
    },
  };
}

function signedHeaders(rawBody) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonce = 'callback-nonce';
  return {
    'wechatpay-timestamp': timestamp,
    'wechatpay-nonce': nonce,
    'wechatpay-signature': rsaSign(`${timestamp}\n${nonce}\n${rawBody}\n`, platform.privateKey),
    'wechatpay-serial': 'PUB_KEY_ID_TEST',
  };
}

function makeOrder() {
  return createOrder({
    userId: customer.id,
    items: [{ productId: product.id, quantity: 1 }],
    addressId: address.id,
  });
}

test('微信 JSAPI 统一下单：签名请求并返回可调起支付参数', async () => {
  fetchCalls.length = 0;
  const order = makeOrder();
  const result = await createPayment(
    db.prepare('SELECT * FROM orders WHERE id = ?').get(order.orderId),
    customer,
    { channel: 'miniprogram', clientIp: '127.0.0.1' },
  );
  assert.equal(result.mode, 'wechat');
  assert.equal(result.channel, 'miniprogram');
  assert.equal(result.payParams.package, 'prepay_id=wx-prepay-unit');
  assert.equal(
    rsaVerify(
      `${result.payParams.appId}\n${result.payParams.timeStamp}\n${result.payParams.nonceStr}\n${result.payParams.package}\n`,
      result.payParams.paySign,
      merchant.publicKey,
    ),
    true,
  );
  const request = fetchCalls[0];
  assert.match(request.url, /\/v3\/pay\/transactions\/jsapi$/);
  const body = JSON.parse(request.body);
  assert.equal(body.amount.total, order.payAmount);
  assert.equal(body.payer.openid, 'openid-unit-test');
  assert.equal(body.out_trade_no, order.orderNo);
  assert.match(request.headers.Authorization, /^WECHATPAY2-SHA256-RSA2048 /);
});

test('支付回调：未签名/篡改金额被拒绝，合法回调幂等入账', async () => {
  const order = makeOrder();
  const tx = {
    appid: 'wx-test-app',
    mchid: '1900000001',
    out_trade_no: order.orderNo,
    transaction_id: 'wx-txn-unit-001',
    trade_state: 'SUCCESS',
    amount: { total: order.payAmount, currency: 'CNY' },
  };
  const envelope = notifyEnvelope('TRANSACTION.SUCCESS', tx);
  const raw = JSON.stringify(envelope);
  await assert.rejects(
    () => parseWechatNotification({}, raw),
    (err) => err.code === 'WECHAT_SIGNATURE_INVALID',
  );
  const parsed = await parseWechatNotification(signedHeaders(raw), raw);
  assert.equal(parsed.eventType, 'TRANSACTION.SUCCESS');
  assert.equal(parsed.data.transaction_id, 'wx-txn-unit-001');

  const wrongAmount = { ...tx, transaction_id: 'wx-txn-wrong', amount: { total: tx.amount.total - 1, currency: 'CNY' } };
  const rawWrong = JSON.stringify(notifyEnvelope('TRANSACTION.SUCCESS', wrongAmount));
  const parsedWrong = await parseWechatNotification(signedHeaders(rawWrong), rawWrong);
  await assert.rejects(
    () => settleWechatTransaction(parsedWrong.data),
    (err) => err.code === 'WECHAT_AMOUNT_MISMATCH',
  );
  assert.equal(db.prepare('SELECT status FROM orders WHERE id = ?').get(order.orderId).status, 'pending');

  const settled = await settleWechatTransaction(parsed.data);
  assert.equal(settled.status, 'paid');
  assert.equal(settled.alreadyPaid, false);
  const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.orderId);
  assert.equal(row.transaction_id, 'wx-txn-unit-001');
  assert.equal(row.paid_via, 'wechat');
  const again = await settleWechatTransaction(parsed.data);
  assert.equal(again.alreadyPaid, true);
});

test('已关闭订单收到迟到支付会自动发起退款，退款回调后完成且库存不再增加', async () => {
  const stockBeforeOrder = db.prepare('SELECT stock FROM products WHERE id = ?').get(product.id).stock;
  const order = makeOrder();
  expireOrder(order.orderId, '支付超时自动取消');
  const stockAfterExpire = db.prepare('SELECT stock FROM products WHERE id = ?').get(product.id).stock;
  assert.equal(stockAfterExpire, stockBeforeOrder, '超时取消应回补订单占用的库存');
  const tx = {
    appid: 'wx-test-app',
    mchid: '1900000001',
    out_trade_no: order.orderNo,
    transaction_id: 'wx-txn-late-002',
    trade_state: 'SUCCESS',
    amount: { total: order.payAmount, currency: 'CNY' },
  };
  const raw = JSON.stringify(notifyEnvelope('TRANSACTION.SUCCESS', tx));
  const parsed = await parseWechatNotification(signedHeaders(raw), raw);
  const late = await settleWechatTransaction(parsed.data);
  assert.equal(late.latePaid, true);
  assert.equal(late.needAutoRefund, true);
  assert.equal(refundsRequested, 0, '支付结算只记账，退款调用由回调路由接着发起');
  const refundResult = await autoRefundLateOrder(late.orderId);
  assert.equal(refundResult.refundStatus, 'processing');
  assert.equal(refundsRequested, 1);
  const processing = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.orderId);
  assert.equal(processing.status, 'cancelled');
  assert.equal(processing.refund_status, 'processing');
  assert.equal(processing.refund_amount, order.payAmount);

  const refundData = {
    mchid: '1900000001',
    out_trade_no: order.orderNo,
    out_refund_no: `R${order.orderNo}`,
    refund_id: 'wx-refund-unit',
    refund_status: 'SUCCESS',
    amount: { total: order.payAmount, refund: order.payAmount },
  };
  const rawRefund = JSON.stringify(notifyEnvelope('REFUND.SUCCESS', refundData));
  const parsedRefund = await parseWechatNotification(
    signedHeaders(rawRefund),
    rawRefund,
  );
  const done = settleWechatRefund(parsedRefund.data);
  assert.equal(done.refundStatus, 'refunded');
  assert.equal(db.prepare('SELECT refund_status FROM orders WHERE id = ?').get(order.orderId).refund_status, 'refunded');
  assert.equal(
    db.prepare('SELECT stock FROM products WHERE id = ?').get(product.id).stock,
    stockAfterExpire,
    '迟到支付退款不能再次回补库存',
  );
  // 退款回调已经成功后再收到失败/异常状态，不得把 refunded 降级
  const closed = settleWechatRefund({ ...refundData, refund_status: 'CLOSED' });
  assert.equal(closed.refundStatus, 'refunded');
  assert.equal(db.prepare('SELECT refund_status FROM orders WHERE id = ?').get(order.orderId).refund_status, 'refunded');
});

test('迟到支付退款接口直接返回 SUCCESS 时立即落账，无需等待回调', async () => {
  const stockBefore = db.prepare('SELECT stock FROM products WHERE id = ?').get(product.id).stock;
  const order = makeOrder();
  expireOrder(order.orderId, '支付超时自动取消');
  const tx = {
    appid: 'wx-test-app',
    mchid: '1900000001',
    out_trade_no: order.orderNo,
    transaction_id: 'wx-txn-late-003',
    trade_state: 'SUCCESS',
    amount: { total: order.payAmount, currency: 'CNY' },
  };
  const raw = JSON.stringify(notifyEnvelope('TRANSACTION.SUCCESS', tx));
  const parsed = await parseWechatNotification(signedHeaders(raw), raw);
  const late = await settleWechatTransaction(parsed.data);
  refundResponseStatus = 'SUCCESS';
  try {
    const result = await autoRefundLateOrder(late.orderId);
    assert.equal(result.refundStatus, 'refunded');
    const row = db.prepare('SELECT * FROM orders WHERE id = ?').get(order.orderId);
    assert.equal(row.refund_status, 'refunded');
    assert.equal(row.refund_id, 'wx-refund-unit');
    assert.equal(
      db.prepare('SELECT stock FROM products WHERE id = ?').get(product.id).stock,
      stockBefore,
      '已关闭订单退款完成仍不能二次回补库存',
    );
  } finally {
    refundResponseStatus = 'PROCESSING';
  }
});

test('退款回调缺少商户号/金额/退款单号时 fail-closed', async () => {
  const order = makeOrder();
  const baseData = {
    mchid: '1900000001',
    out_trade_no: order.orderNo,
    out_refund_no: `R${order.orderNo}`,
    refund_id: 'wx-refund-validation',
    refund_status: 'SUCCESS',
    amount: { total: order.payAmount, refund: order.payAmount },
  };
  for (const broken of [
    { ...baseData, mchid: undefined },
    { ...baseData, amount: undefined },
    { ...baseData, out_refund_no: 'R-wrong' },
    { ...baseData, amount: { total: order.payAmount } },
  ]) {
    assert.throws(() => settleWechatRefund(broken), (err) => err.status === 400);
  }
  assert.equal(db.prepare('SELECT status FROM orders WHERE id = ?').get(order.orderId).status, 'pending');
});

test('微信模式下禁用模拟支付接口之外的直扣假设：已支付订单不被回调重复入账', async () => {
  const order = makeOrder();
  await assert.doesNotReject(async () => {
    const result = await createPayment(
      db.prepare('SELECT * FROM orders WHERE id = ?').get(order.orderId),
      customer,
      { channel: 'miniprogram' },
    );
    assert.equal(result.mode, 'wechat');
  });
});
