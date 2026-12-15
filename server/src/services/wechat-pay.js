/**
 * 微信支付 APIv3 的纯密码学工具。不访问数据库、不读取全局配置，便于单元测试。
 */
import crypto from 'node:crypto';

export function rsaSign(message, privateKey) {
  return crypto.createSign('RSA-SHA256').update(message).sign(privateKey, 'base64');
}

export function rsaVerify(message, signature, publicKey) {
  try {
    return crypto.verify('RSA-SHA256', Buffer.from(message), publicKey, Buffer.from(signature, 'base64'));
  } catch {
    return false;
  }
}

/**
 * 构造 APIv3 请求签名头。
 * message = HTTP_METHOD\nURL_PATH\ntimestamp\nnonce\nbody\n
 */
export function buildAuthorization({ method, urlPath, body = '', mchId, serialNo, privateKey }) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const nonceStr = crypto.randomBytes(16).toString('hex');
  const message = `${String(method).toUpperCase()}\n${urlPath}\n${timestamp}\n${nonceStr}\n${body}\n`;
  const signature = rsaSign(message, privateKey);
  return (
    'WECHATPAY2-SHA256-RSA2048 ' +
    `mchid="${mchId}",nonce_str="${nonceStr}",signature="${signature}",` +
    `timestamp="${timestamp}",serial_no="${serialNo}"`
  );
}

/** 小程序/公众号 JSAPI 调起支付签名 */
export function buildJsapiPayParams({ appId, prepayId, privateKey, timestamp, nonceStr }) {
  const ts = timestamp || String(Math.floor(Date.now() / 1000));
  const nonce = nonceStr || crypto.randomBytes(16).toString('hex');
  const pkg = `prepay_id=${prepayId}`;
  const message = `${appId}\n${ts}\n${nonce}\n${pkg}\n`;
  return {
    appId,
    timeStamp: ts,
    nonceStr: nonce,
    package: pkg,
    signType: 'RSA',
    paySign: rsaSign(message, privateKey),
  };
}

/** APP 调起微信支付签名（package 固定为 Sign=WXPay） */
export function buildAppPayParams({ appId, mchId, prepayId, privateKey, timestamp, nonceStr }) {
  const ts = timestamp || String(Math.floor(Date.now() / 1000));
  const nonce = nonceStr || crypto.randomBytes(16).toString('hex');
  const message = `${appId}\n${ts}\n${nonce}\n${prepayId}\n`;
  return {
    appid: appId,
    partnerid: mchId,
    prepayid: prepayId,
    package: 'Sign=WXPay',
    noncestr: nonce,
    timestamp: ts,
    sign: rsaSign(message, privateKey),
  };
}

/** 验证微信支付回调签名头里的签名 */
export function verifyWechatSignature({ timestamp, nonce, body, signature, publicKey }) {
  if (!timestamp || !nonce || !signature) return false;
  const age = Math.abs(Math.floor(Date.now() / 1000) - Number(timestamp));
  if (!Number.isFinite(age) || age > 300) return false; // 5 分钟防重放窗口
  return rsaVerify(`${timestamp}\n${nonce}\n${body}\n`, signature, publicKey);
}

/** 解密回调 resource（AEAD_AES_256_GCM，密文末尾 16 字节为 authTag） */
export function decryptResource({ apiV3Key, ciphertext, nonce, associatedData = '' }) {
  if (!apiV3Key || Buffer.byteLength(apiV3Key, 'utf8') !== 32) {
    throw new Error('WX_API_V3_KEY 必须是 32 字节');
  }
  if (typeof ciphertext !== 'string' || typeof nonce !== 'string' || nonce.length === 0) {
    throw new Error('回调密文格式错误');
  }
  const payload = Buffer.from(ciphertext, 'base64');
  if (payload.length <= 16) throw new Error('回调密文长度错误');
  const data = payload.subarray(0, payload.length - 16);
  const authTag = payload.subarray(payload.length - 16);
  const decipher = crypto.createDecipheriv('aes-256-gcm', Buffer.from(apiV3Key, 'utf8'), Buffer.from(nonce, 'utf8'));
  decipher.setAuthTag(authTag);
  decipher.setAAD(Buffer.from(associatedData || '', 'utf8'));
  return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
}

/** 测试/工具：按微信规则加密 resource，便于本地模拟回调（不用于生产） */
export function encryptResource({ apiV3Key, plaintext, nonce, associatedData = '' }) {
  const cipher = crypto.createCipheriv('aes-256-gcm', Buffer.from(apiV3Key, 'utf8'), Buffer.from(nonce, 'utf8'));
  cipher.setAAD(Buffer.from(associatedData || '', 'utf8'));
  const data = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return { ciphertext: Buffer.concat([data, tag]).toString('base64'), nonce, associatedData };
}
