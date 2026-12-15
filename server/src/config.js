import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

/** 读取私钥文件内容；支持直接传 PEM 字符串或文件路径 */
function readSecretFile(value) {
  if (!value) return '';
  // 已经是 PEM 内容（环境变量里直接塞了私钥）
  if (value.includes('-----BEGIN')) return value;
  try {
    const full = path.isAbsolute(value) ? value : path.join(projectRoot, value);
    if (fs.existsSync(full)) return fs.readFileSync(full, 'utf8');
  } catch {
    /* 读不到就当未配置，由下方校验统一提示 */
  }
  return '';
}

/**
 * 支付模式：
 * - mock：演示用，直接标记支付成功，不产生真实扣款
 * - wechat：微信支付 V3，需要完整商户凭证
 * 显式设为 wechat 但凭证不全时，启动会直接报错，避免"以为接好了其实没接"。
 */
const requestedMode = process.env.PAYMENT_MODE || 'mock';

const wechat = {
  appId: process.env.WX_APPID || '',
  mchId: process.env.WX_MCHID || '',
  // 商户 API 证书序列号（不是平台证书序列号）
  serialNo: process.env.WX_SERIAL_NO || '',
  // 商户 API 私钥 apiclient_key.pem
  privateKey: readSecretFile(process.env.WX_PRIVATE_KEY || process.env.WX_PRIVATE_KEY_PATH || ''),
  // APIv3 密钥（32 位），用于回调报文解密
  apiV3Key: process.env.WX_API_V3_KEY || '',
  // 支付结果回调地址，必须是外网可访问的 HTTPS
  notifyUrl: process.env.WX_NOTIFY_URL || '',
  // 平台证书/微信支付公钥：用于验签回调。留空则启动时自动下载平台证书
  platformCertPath: process.env.WX_PLATFORM_CERT_PATH || '',
  // 微信支付公钥模式（新商户默认）：公钥 ID 形如 PUB_KEY_ID_xxx
  publicKeyId: process.env.WX_PUBLIC_KEY_ID || '',
  publicKeyPath: process.env.WX_PUBLIC_KEY_PATH || '',
  // 沙箱/正式网关切换：正式环境固定 api.mch.weixin.qq.com
  apiBase: process.env.WX_API_BASE || 'https://api.mch.weixin.qq.com',
};

/** 缺失的必填项，用于启动校验与 /api/health 提示 */
function missingWechatFields() {
  const required = [
    ['WX_APPID', wechat.appId],
    ['WX_MCHID', wechat.mchId],
    ['WX_SERIAL_NO', wechat.serialNo],
    ['WX_PRIVATE_KEY / WX_PRIVATE_KEY_PATH', wechat.privateKey],
    ['WX_API_V3_KEY', wechat.apiV3Key],
    ['WX_NOTIFY_URL', wechat.notifyUrl],
  ];
  return required.filter(([, v]) => !v).map(([k]) => k);
}

export const config = {
  port: Number(process.env.PORT || 3100),
  dbFile: process.env.DB_FILE || path.join(projectRoot, 'server', 'data', 'water.db'),
  // 演示用固定密钥；生产环境请改为环境变量注入
  jwtSecret: process.env.JWT_SECRET || 'water-demo-secret-change-me',
  tokenTtlSeconds: 60 * 60 * 24 * 14,

  paymentMode: requestedMode,
  wechat,
  missingWechatFields,

  // 待支付订单保留时长（分钟）。超时后自动取消并回补库存
  orderExpireMinutes: Number(process.env.ORDER_EXPIRE_MINUTES || 30),
  // 超时扫描间隔（秒）。设小一点能让用户更快看到订单关闭
  orderExpiryScanSeconds: Number(process.env.ORDER_EXPIRY_SCAN_SECONDS || 60),
  // 单次扫描处理的最大订单数，避免一次锁太久
  orderExpiryBatchSize: Number(process.env.ORDER_EXPIRY_BATCH_SIZE || 200),

  projectRoot,
};

/**
 * 启动时校验支付配置。
 * wechat 模式下凭证不全直接抛错——宁可启动失败，也不要静默降级成假支付。
 */
export function assertPaymentConfig() {
  if (config.paymentMode === 'mock') return { mode: 'mock', ready: true };
  if (config.paymentMode !== 'wechat') {
    throw new Error(`未知的 PAYMENT_MODE: ${config.paymentMode}（可选 mock / wechat）`);
  }
  const missing = missingWechatFields();
  if (missing.length > 0) {
    throw new Error(
      `PAYMENT_MODE=wechat 但缺少必填配置: ${missing.join(', ')}。` +
        '请补齐环境变量后重启；仅本地演示可改用 PAYMENT_MODE=mock。',
    );
  }
  if (wechat.apiV3Key.length !== 32) {
    throw new Error('WX_API_V3_KEY 必须是 32 位字符串（微信支付 APIv3 密钥）');
  }
  if (!/^https:\/\//.test(wechat.notifyUrl)) {
    throw new Error('WX_NOTIFY_URL 必须是 HTTPS 外网地址，微信回调不接受 http 与内网地址');
  }
  return { mode: 'wechat', ready: true };
}

export default config;