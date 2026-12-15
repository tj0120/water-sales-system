import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  buildAppPayParams,
  buildAuthorization,
  buildJsapiPayParams,
  decryptResource,
  encryptResource,
  rsaSign,
  rsaVerify,
  verifyWechatSignature,
} from '../src/services/wechat-pay.js';

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
});

test('APIv3 请求签名符合微信规则且可用商户公钥验证', () => {
  const body = JSON.stringify({ out_trade_no: 'W123', amount: { total: 100 } });
  const authorization = buildAuthorization({
    method: 'POST',
    urlPath: '/v3/pay/transactions/jsapi',
    body,
    mchId: '1900000001',
    serialNo: 'SERIAL42',
    privateKey,
  });
  assert.match(authorization, /^WECHATPAY2-SHA256-RSA2048 /);
  const m = authorization.match(
    /mchid="([^"]+)",nonce_str="([^"]+)",signature="([^"]+)",timestamp="([^"]+)",serial_no="([^"]+)"/,
  );
  assert.ok(m, '签名头应包含五个必需字段');
  const [, mchid, nonce, signature, timestamp, serial] = m;
  assert.equal(mchid, '1900000001');
  assert.equal(serial, 'SERIAL42');
  const message = `POST\n/v3/pay/transactions/jsapi\n${timestamp}\n${nonce}\n${body}\n`;
  assert.equal(rsaVerify(message, signature, publicKey), true);
  assert.equal(rsaVerify(message.replace('W123', 'W124'), signature, publicKey), false);
});

test('JSAPI 与 APP 调起支付参数签名正确', () => {
  const jsapi = buildJsapiPayParams({
    appId: 'wx-app',
    prepayId: 'prepay_123',
    privateKey,
    timestamp: '1700000000',
    nonceStr: 'nonce1234567890',
  });
  assert.equal(jsapi.package, 'prepay_id=prepay_123');
  assert.equal(jsapi.signType, 'RSA');
  assert.equal(
    rsaVerify('wx-app\n1700000000\nnonce1234567890\nprepay_id=prepay_123\n', jsapi.paySign, publicKey),
    true,
  );

  const app = buildAppPayParams({
    appId: 'wx-app',
    mchId: '1900000001',
    prepayId: 'prepay_123',
    privateKey,
    timestamp: '1700000001',
    nonceStr: 'nonce1234567891',
  });
  assert.equal(app.package, 'Sign=WXPay');
  assert.equal(
    rsaVerify('wx-app\n1700000001\nnonce1234567891\nprepay_123\n', app.sign, publicKey),
    true,
  );
});

test('回调验签能识别篡改与过期签名', () => {
  const now = String(Math.floor(Date.now() / 1000));
  const nonce = 'notify-nonce';
  const body = '{"id":"evt-1","event_type":"TRANSACTION.SUCCESS"}';
  const signature = rsaSign(`${now}\n${nonce}\n${body}\n`, privateKey);
  assert.equal(
    verifyWechatSignature({ timestamp: now, nonce, body, signature, publicKey }),
    true,
  );
  assert.equal(
    verifyWechatSignature({ timestamp: now, nonce, body: `${body} `, signature, publicKey }),
    false,
  );
  assert.equal(
    verifyWechatSignature({
      timestamp: String(Number(now) - 600),
      nonce,
      body,
      signature,
      publicKey,
    }),
    false,
  );
});

test('APIv3 回调解密正确并在密文或 AAD 被篡改时失败', () => {
  const apiV3Key = '0123456789abcdef0123456789abcdef';
  const nonce = 'abcdef123456';
  const plaintext = JSON.stringify({
    out_trade_no: 'W123',
    transaction_id: '4200000001',
    trade_state: 'SUCCESS',
    amount: { total: 6900 },
  });
  const encrypted = encryptResource({
    apiV3Key,
    plaintext,
    nonce,
    associatedData: 'transaction',
  });
  assert.equal(
    decryptResource({
      apiV3Key,
      ciphertext: encrypted.ciphertext,
      nonce,
      associatedData: 'transaction',
    }),
    plaintext,
  );
  assert.throws(() =>
    decryptResource({ apiV3Key, ciphertext: encrypted.ciphertext, nonce, associatedData: 'refund' }),
  );
  const tampered = Buffer.from(encrypted.ciphertext, 'base64');
  tampered[0] ^= 0xff;
  assert.throws(() =>
    decryptResource({
      apiV3Key,
      ciphertext: tampered.toString('base64'),
      nonce,
      associatedData: 'transaction',
    }),
  );
});
