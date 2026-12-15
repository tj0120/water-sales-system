/**
 * 短信验证码服务。
 * - 只存 HMAC 摘要，不存明文；5 分钟过期、一次性使用、最多尝试 5 次。
 * - 同手机号 60 秒内只能发一次、每日上限 10 条（可配置）。
 * - 默认 mock 模式仅在非生产环境返回 debugCode，便于本地全流程演示；
 *   生产使用 webhook，把验证码交给已接入的短信网关。
 */
import crypto from 'node:crypto';
import config from '../config.js';
import { getDb } from '../db/index.js';
import { ApiError, badRequest } from '../lib/http.js';

const PURPOSES = new Set(['register', 'reset_password', 'login']);
const MAX_ATTEMPTS = 5;
const MS_PER_DAY = 24 * 60 * 60 * 1000;

function hashCode(phone, purpose, code) {
  return crypto
    .createHmac('sha256', `${config.jwtSecret}:verification-code`)
    .update(`${phone}:${purpose}:${code}`)
    .digest('hex');
}

function digestEquals(a, b) {
  const left = Buffer.from(String(a), 'utf8');
  const right = Buffer.from(String(b), 'utf8');
  return left.length === right.length && crypto.timingSafeEqual(left, right);
}

function todayStartMs() {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

async function deliverWebhook({ phone, code, purpose }) {
  const body = JSON.stringify({
    phone,
    code,
    purpose,
    template: 'water_verification',
    expiresInSeconds: config.sms.codeTtlSeconds,
  });
  const signature = config.sms.webhookSecret
    ? crypto.createHmac('sha256', config.sms.webhookSecret).update(body).digest('hex')
    : '';
  let res;
  try {
    res = await fetch(config.sms.webhookUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-SMS-Signature': signature,
        'User-Agent': 'water-sales/1.0',
      },
      body,
      signal: AbortSignal.timeout(10000),
    });
  } catch (err) {
    console.error('[sms] webhook 请求失败:', err.message);
    throw new ApiError(502, '验证码发送失败，请稍后重试', 'SMS_GATEWAY_UNAVAILABLE');
  }
  if (!res.ok) {
    console.error('[sms] webhook 返回错误:', res.status);
    throw new ApiError(502, '验证码发送失败，请稍后重试', 'SMS_GATEWAY_ERROR');
  }
}

/** 发送验证码并返回频控信息（不返回摘要） */
export async function sendVerificationCode({ phone, purpose }) {
  const normalized = String(phone || '').replace(/\s|-/g, '');
  if (!/^1[3-9]\d{9}$/.test(normalized)) throw badRequest('请输入有效的手机号');
  if (!PURPOSES.has(purpose)) throw badRequest('验证码用途不合法');
  const db = getDb();
  const now = Date.now();

  const last = db
    .prepare('SELECT created_at FROM verification_codes WHERE phone = ? ORDER BY created_at DESC LIMIT 1')
    .get(normalized);
  if (last && now - last.created_at < config.sms.resendSeconds * 1000) {
    const wait = Math.ceil((config.sms.resendSeconds * 1000 - (now - last.created_at)) / 1000);
    const err = new ApiError(429, `验证码发送过于频繁，请 ${wait} 秒后再试`, 'SMS_RATE_LIMITED');
    err.retryAfterSeconds = wait;
    throw err;
  }
  const count = db
    .prepare('SELECT COUNT(*) AS c FROM verification_codes WHERE phone = ? AND created_at >= ?')
    .get(normalized, Math.max(now - MS_PER_DAY, todayStartMs())).c;
  if (count >= config.sms.dailyLimitPerPhone) {
    throw new ApiError(429, '今日验证码发送次数已达上限，请明天再试', 'SMS_DAILY_LIMITED');
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, '0');
  // 同一手机号同一用途只保留最新一条有效，旧码立即作废
  db.prepare(
    'UPDATE verification_codes SET consumed_at = ? WHERE phone = ? AND purpose = ? AND consumed_at IS NULL',
  ).run(now, normalized, purpose);
  const info = db
    .prepare(
      `INSERT INTO verification_codes (phone, purpose, code_hash, expires_at, created_at)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .run(normalized, purpose, hashCode(normalized, purpose, code), now + config.sms.codeTtlSeconds * 1000, now);

  try {
    if (config.sms.mode === 'webhook') {
      await deliverWebhook({ phone: normalized, code, purpose });
    } else {
      // mock：仅开发环境打印，生产启动校验会禁止 mock
      if (!config.isProduction) console.log(`[sms:mock] ${normalized} ${purpose} -> ${code}`);
    }
  } catch (err) {
    // 发送失败则删除本次记录，不占用用户的重发额度
    db.prepare('DELETE FROM verification_codes WHERE id = ?').run(info.lastInsertRowid);
    if (err instanceof ApiError) throw err;
    throw new ApiError(502, '验证码发送失败，请稍后重试', 'SMS_GATEWAY_ERROR');
  }

  const result = {
    sent: true,
    expiresInSeconds: config.sms.codeTtlSeconds,
    resendAfterSeconds: config.sms.resendSeconds,
  };
  if (config.sms.exposeDebugCode) result.debugCode = code;
  return result;
}

/**
 * 校验并消费验证码。成功返回 true；错误、过期、尝试过多均返回 false。
 * 每次失败尝试会累加 attempts，防止暴力枚举 6 位码。
 */
export function consumeVerificationCode({ phone, purpose, code }) {
  const normalized = String(phone || '').replace(/\s|-/g, '');
  const candidate = String(code || '').trim();
  const db = getDb();
  const row = db
    .prepare(
      `SELECT * FROM verification_codes
       WHERE phone = ? AND purpose = ? AND consumed_at IS NULL
       ORDER BY created_at DESC, id DESC LIMIT 1`,
    )
    .get(normalized, purpose);
  if (!row) return false;
  const now = Date.now();
  if (row.expires_at <= now || row.attempts >= MAX_ATTEMPTS) {
    db.prepare('UPDATE verification_codes SET consumed_at = ? WHERE id = ?').run(now, row.id);
    return false;
  }
  if (!/^\d{6}$/.test(candidate) || !digestEquals(hashCode(normalized, purpose, candidate), row.code_hash)) {
    const attempts = row.attempts + 1;
    db.prepare(
      'UPDATE verification_codes SET attempts = ?, consumed_at = CASE WHEN ? >= ? THEN ? ELSE consumed_at END WHERE id = ?',
    ).run(attempts, attempts, MAX_ATTEMPTS, now, row.id);
    return false;
  }
  const changed = db
    .prepare('UPDATE verification_codes SET consumed_at = ? WHERE id = ? AND consumed_at IS NULL')
    .run(now, row.id);
  return changed.changes > 0;
}

/** 仅供测试清理 */
export function deleteCodesForPhone(phone) {
  getDb().prepare('DELETE FROM verification_codes WHERE phone = ?').run(String(phone || ''));
}

export { PURPOSES };
