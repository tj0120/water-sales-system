import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const projectRoot = path.resolve(__dirname, '../..');

/** 读取项目根目录 .env（若存在）。已注入的环境变量优先，不会被文件覆盖。 */
function loadDotEnv() {
  const file = path.join(projectRoot, '.env');
  if (!fs.existsSync(file)) return;
  try {
    for (const rawLine of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const match = line.match(/^(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
      if (!match) continue;
      let value = match[2].trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1).replace(/\\n/g, '\n');
      } else {
        value = value.replace(/\s+#.*$/, '');
      }
      if (process.env[match[1]] === undefined) process.env[match[1]] = value;
    }
  } catch (err) {
    console.warn('[config] 读取 .env 失败，继续使用环境变量:', err.message);
  }
}

loadDotEnv();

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
  // 多端可分别使用不同 AppID 发起支付；不配则回退到 WX_APPID
  appAppId: process.env.WX_APP_APPID || process.env.WX_APPID || '',
  h5AppId: process.env.WX_H5_APPID || process.env.WX_APPID || '',
  // 小程序/公众号登录用的 AppSecret（与支付商户密钥无关）
  appSecret: process.env.WX_APP_SECRET || '',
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
  platformCertPath: readSecretFile(process.env.WX_PLATFORM_CERT || process.env.WX_PLATFORM_CERT_PATH || ''),
  // 微信支付公钥模式（新商户默认）：公钥 ID 形如 PUB_KEY_ID_xxx
  publicKeyId: process.env.WX_PUBLIC_KEY_ID || '',
  publicKeyPath: readSecretFile(process.env.WX_PUBLIC_KEY || process.env.WX_PUBLIC_KEY_PATH || ''),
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

function envInt(name, fallback, { min = 1, max = Number.MAX_SAFE_INTEGER } = {}) {
  const value = Number.parseInt(process.env[name], 10);
  if (!Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, value));
}

const isProduction = process.env.NODE_ENV === 'production';
const requestedLoginMode = process.env.WX_LOGIN_MODE || 'mock';
const requestedSmsMode = process.env.SMS_MODE || 'mock';

/** Express trust proxy：代理跳数（如 1）、true/false，或可信网段列表 */
function parseTrustProxy(raw) {
  if (raw === undefined || raw === '' || raw === 'false' || raw === '0') return false;
  if (raw === 'true') return true;
  if (/^\d+$/.test(String(raw))) return Number(raw);
  return String(raw);
}

export const config = {
  port: envInt('PORT', 3100, { min: 1, max: 65535 }),
  dbFile: process.env.DB_FILE || path.join(projectRoot, 'server', 'data', 'water.db'),
  // 演示用固定密钥；生产环境必须通过 JWT_SECRET 注入
  jwtSecret: process.env.JWT_SECRET || 'water-demo-secret-change-me',
  isProduction,
  tokenTtlSeconds: 60 * 60 * 24 * 14,

  paymentMode: requestedMode,
  wechat,
  missingWechatFields,

  // 微信登录：mock 仅用于本地开发；production 启动时会强制要求真实模式
  wechatLogin: {
    mode: requestedLoginMode,
    appId: wechat.appId,
    appSecret: wechat.appSecret,
  },

  // 短信验证码。mock 模式不真正发短信；生产应配 webhook 渠道
  sms: {
    mode: requestedSmsMode,
    webhookUrl: process.env.SMS_WEBHOOK_URL || '',
    webhookSecret: process.env.SMS_WEBHOOK_SECRET || '',
    codeTtlSeconds: envInt('SMS_CODE_TTL_SECONDS', 300, { min: 60, max: 1800 }),
    resendSeconds: envInt('SMS_RESEND_SECONDS', 60, { min: 10, max: 600 }),
    dailyLimitPerPhone: envInt('SMS_DAILY_LIMIT', 10, { min: 1, max: 100 }),
    // 注册是否强制验证码：生产默认强制，开发默认关闭（兼容演示脚本）
    requireCode: process.env.SMS_REQUIRE_CODE
      ? process.env.SMS_REQUIRE_CODE === '1'
      : isProduction,
    exposeDebugCode: requestedSmsMode === 'mock' && !isProduction && process.env.SMS_DEBUG !== '0',
  },

  // 待支付订单保留时长（分钟）。超时后自动取消并回补库存
  orderExpireMinutes: envInt('ORDER_EXPIRE_MINUTES', 30, { min: 1, max: 7 * 24 * 60 }),
  // 超时扫描间隔（秒）。设小一点能让用户更快看到订单关闭
  orderExpiryScanSeconds: envInt('ORDER_EXPIRY_SCAN_SECONDS', 60, { min: 1, max: 3600 }),
  // 单次扫描处理的最大订单数，避免一次锁太久
  orderExpiryBatchSize: envInt('ORDER_EXPIRY_BATCH_SIZE', 200, { min: 1, max: 1000 }),

  // 允许跨域的前端来源；留空表示开发期允许任意来源
  corsOrigins: (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  // 部署在 Nginx/负载均衡后时必须按实际代理层数设置（常见为 1），否则 req.ip 都是代理地址，
  // 会导致全站共用限流桶、审计 IP 失真、H5 支付的 payer_client_ip 错误。
  trustProxy: parseTrustProxy(process.env.TRUST_PROXY),

  // 写入上传图片的大小上限（字节）
  uploadMaxBytes: envInt('UPLOAD_MAX_BYTES', 2 * 1024 * 1024, { min: 1024, max: 10 * 1024 * 1024 }),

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
  if (wechat.publicKeyPath && !wechat.publicKeyId) {
    throw new Error('配置 WX_PUBLIC_KEY 时必须同时配置 WX_PUBLIC_KEY_ID（微信支付公钥 ID）');
  }
  return { mode: 'wechat', ready: true };
}

/**
 * 启动时统一校验运行配置。生产环境不允许静默使用演示密钥或模拟支付/登录。
 */
export function assertRuntimeConfig() {
  assertPaymentConfig();
  if (config.wechatLogin.mode !== 'mock' && config.wechatLogin.mode !== 'wechat') {
    throw new Error(`未知的 WX_LOGIN_MODE: ${config.wechatLogin.mode}（可选 mock / wechat）`);
  }
  if (config.wechatLogin.mode === 'wechat' && (!config.wechatLogin.appId || !config.wechatLogin.appSecret)) {
    throw new Error('WX_LOGIN_MODE=wechat 需要配置 WX_APPID 与 WX_APP_SECRET');
  }
  if (config.sms.mode !== 'mock' && config.sms.mode !== 'webhook') {
    throw new Error(`未知的 SMS_MODE: ${config.sms.mode}（可选 mock / webhook）`);
  }
  if (config.sms.mode === 'webhook' && !/^https:\/\//.test(config.sms.webhookUrl)) {
    throw new Error('SMS_MODE=webhook 需要配置 HTTPS 的 SMS_WEBHOOK_URL');
  }
  if (config.isProduction) {
    if (config.jwtSecret === 'water-demo-secret-change-me' || config.jwtSecret.length < 32) {
      throw new Error('生产环境必须通过 JWT_SECRET 配置至少 32 位的随机密钥');
    }
    if (config.paymentMode === 'mock') {
      throw new Error('生产环境禁止 PAYMENT_MODE=mock，请配置微信支付凭证使用 wechat');
    }
    if (config.wechatLogin.mode === 'mock') {
      throw new Error('生产环境禁止 WX_LOGIN_MODE=mock，请配置真实微信登录');
    }
    if (config.sms.mode === 'mock') {
      throw new Error('生产环境禁止 SMS_MODE=mock，请配置 SMS_MODE=webhook');
    }
  }
  return { ok: true };
}

export default config;
