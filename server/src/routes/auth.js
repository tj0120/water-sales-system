import crypto from 'node:crypto';
import { Router } from 'express';
import config from '../config.js';
import { getDb } from '../db/index.js';
import { hashPassword, verifyPassword, signToken } from '../lib/auth.js';
import {
  asyncHandler,
  ok,
  badRequest,
  unauthorized,
  conflict,
  normalizePhone,
  ApiError,
} from '../lib/http.js';
import { requireAuth } from '../middleware/auth.js';
import { rateLimit } from '../middleware/rate-limit.js';
import { sendVerificationCode, consumeVerificationCode } from '../services/sms.js';

const router = Router();

const VALID_CHANNELS = ['app', 'miniprogram', 'h5', 'web'];

function publicUser(row) {
  return {
    id: row.id,
    phone: row.phone,
    nickname: row.nickname,
    avatar: row.avatar,
    role: row.role,
    channel: row.channel,
    createdAt: row.created_at,
  };
}

function issueToken(user) {
  return signToken({ uid: user.id, role: user.role, tv: Number(user.token_version || 0) });
}

const ipKey = (req) => req.ip || 'unknown';
const accountKey = (req) => normalizePhone(req.body?.phone) || `ip:${req.ip || 'unknown'}`;
// 同时按 IP 和账号/手机号限流：只按 IP+手机号组合会让攻击者换手机号绕过 IP 上限，
// 反之只按手机号又挡不住分布式撞库；两层桶都要有。
const loginIpLimiter = rateLimit({
  scope: 'login-ip',
  windowMs: 15 * 60 * 1000,
  max: 120,
  keyGenerator: ipKey,
  message: '登录尝试过于频繁，请 15 分钟后再试',
});
const loginAccountLimiter = rateLimit({
  scope: 'login-account',
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: accountKey,
  message: '该手机号登录尝试过于频繁，请 15 分钟后再试',
});
const registerIpLimiter = rateLimit({
  scope: 'register-ip',
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyGenerator: ipKey,
  message: '注册操作过于频繁，请稍后再试',
});
const registerPhoneLimiter = rateLimit({
  scope: 'register-phone',
  windowMs: 15 * 60 * 1000,
  max: 10,
  keyGenerator: accountKey,
  message: '该手机号注册操作过于频繁，请稍后再试',
});
const sendCodeIpLimiter = rateLimit({
  scope: 'send-code-ip',
  windowMs: 10 * 60 * 1000,
  max: 30,
  keyGenerator: ipKey,
  message: '验证码请求过于频繁，请稍后再试',
});
const sendCodePhoneLimiter = rateLimit({
  scope: 'send-code-phone',
  windowMs: 10 * 60 * 1000,
  max: 10,
  keyGenerator: accountKey,
  message: '该手机号验证码请求过于频繁，请稍后再试',
});

/** POST /api/auth/register 手机号注册 */
router.post(
  '/register',
  registerIpLimiter,
  registerPhoneLimiter,
  asyncHandler(async (req, res) => {
    const { phone, password, nickname, channel, code } = req.body || {};
    const normalized = normalizePhone(phone);
    if (!normalized) throw badRequest('请输入有效的手机号');
    if (typeof password !== 'string' || password.length < 6 || password.length > 32) {
      throw badRequest('密码长度需为 6-32 位');
    }
    const db = getDb();
    const exists = db.prepare('SELECT id FROM users WHERE phone = ?').get(normalized);
    if (exists) throw conflict('该手机号已注册', 'PHONE_EXISTS');

    if (config.sms.requireCode) {
      if (!code) throw badRequest('请输入短信验证码');
      if (!consumeVerificationCode({ phone: normalized, purpose: 'register', code })) {
        throw badRequest('验证码错误或已过期');
      }
    }

    const finalChannel = VALID_CHANNELS.includes(channel) ? channel : 'h5';
    const finalNickname = String(nickname || '').trim().slice(0, 24) || `水友${normalized.slice(-4)}`;
    const info = db
      .prepare(
        `INSERT INTO users (phone, nickname, password_hash, channel)
         VALUES (?, ?, ?, ?)`,
      )
      .run(normalized, finalNickname, hashPassword(password), finalChannel);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    const token = issueToken(user);
    return ok(res, { token, user: publicUser(user) });
  }),
);

/** POST /api/auth/login 手机号密码登录 */
router.post(
  '/login',
  loginIpLimiter,
  loginAccountLimiter,
  asyncHandler(async (req, res) => {
    const { phone, password } = req.body || {};
    const normalized = normalizePhone(phone);
    if (!normalized) throw badRequest('请输入有效的手机号');
    if (!password) throw badRequest('请输入密码');

    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(normalized);
    // 统一错误信息，避免暴露手机号是否注册
    if (!user || !verifyPassword(String(password), user.password_hash)) {
      throw unauthorized('手机号或密码不正确');
    }
    if (user.status !== 'active') throw new ApiError(403, '账号已被停用', 'USER_DISABLED');
    const token = issueToken(user);
    return ok(res, { token, user: publicUser(user) });
  }),
);

/** POST /api/auth/send-code 发送短信验证码（mock 模式会返回 debugCode 便于本地调试） */
router.post(
  '/send-code',
  sendCodeIpLimiter,
  sendCodePhoneLimiter,
  asyncHandler(async (req, res) => {
    const { phone, purpose = 'register' } = req.body || {};
    const result = await sendVerificationCode({ phone, purpose });
    ok(res, result);
  }),
);

/** POST /api/auth/login-code 手机号 + 验证码登录 */
router.post(
  '/login-code',
  loginIpLimiter,
  loginAccountLimiter,
  asyncHandler(async (req, res) => {
    const { phone, code } = req.body || {};
    const normalized = normalizePhone(phone);
    if (!normalized || !code) throw badRequest('请输入手机号与验证码');
    if (!consumeVerificationCode({ phone: normalized, purpose: 'login', code })) {
      throw badRequest('验证码错误或已过期');
    }
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(normalized);
    if (!user || user.status !== 'active') throw unauthorized('账号不存在或已被停用');
    return ok(res, { token: issueToken(user), user: publicUser(user) });
  }),
);

/** POST /api/auth/reset-password 忘记密码：验证码校验后重置并踢掉全部旧登录 */
router.post(
  '/reset-password',
  loginIpLimiter,
  loginAccountLimiter,
  asyncHandler(async (req, res) => {
    const { phone, code, newPassword } = req.body || {};
    const normalized = normalizePhone(phone);
    if (!normalized) throw badRequest('请输入有效的手机号');
    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 32) {
      throw badRequest('新密码长度需为 6-32 位');
    }
    if (!code) throw badRequest('请输入短信验证码');
    if (!consumeVerificationCode({ phone: normalized, purpose: 'reset_password', code })) {
      throw badRequest('验证码错误或已过期');
    }
    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(normalized);
    if (!user) throw badRequest('该手机号尚未注册');
    db.prepare(
      'UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
    ).run(hashPassword(newPassword), user.id);
    return ok(res, { updated: true });
  }),
);

/** 微信登录 code 换 openid。真实模式调微信 jscode2session，mock 只用于本地演示。 */
async function exchangeWechatCode(code, { mockKey } = {}) {
  const clean = String(code || '').trim();
  if (!clean || clean.length > 256) throw badRequest('缺少微信登录 code');
  if (config.wechatLogin.mode === 'mock') {
    if (config.isProduction) throw new ApiError(503, '微信登录尚未配置', 'WECHAT_LOGIN_NOT_CONFIGURED');
    const seed = String(mockKey || clean).slice(0, 128);
    return {
      openid: `mock_${crypto.createHash('sha256').update(seed).digest('hex').slice(0, 40)}`,
      unionid: null,
    };
  }
  const url = new URL('https://api.weixin.qq.com/sns/jscode2session');
  url.searchParams.set('appid', config.wechatLogin.appId);
  url.searchParams.set('secret', config.wechatLogin.appSecret);
  url.searchParams.set('js_code', clean);
  url.searchParams.set('grant_type', 'authorization_code');
  let data;
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
    data = await res.json();
  } catch (err) {
    console.error('[auth] 微信 code2Session 请求失败:', err.message);
    throw new ApiError(502, '微信登录服务暂时不可用，请稍后重试', 'WECHAT_LOGIN_UNAVAILABLE');
  }
  if (!data || data.errcode || !data.openid) {
    console.error('[auth] code2Session 返回错误:', data?.errcode, data?.errmsg);
    throw new ApiError(401, '微信登录凭证无效或已过期，请重试', 'WECHAT_LOGIN_FAILED');
  }
  return { openid: String(data.openid), unionid: data.unionid ? String(data.unionid) : null };
}

function placeholderPhone() {
  for (let i = 0; i < 8; i += 1) {
    const phone = `199${String(crypto.randomInt(0, 100000000)).padStart(8, '0')}`;
    if (!getDb().prepare('SELECT id FROM users WHERE phone = ?').get(phone)) return phone;
  }
  throw new ApiError(500, '无法生成微信用户占位手机号', 'PHONE_PLACEHOLDER_FAILED');
}

/** POST /api/auth/wechat 微信登录（小程序/公众号） */
router.post(
  '/wechat',
  asyncHandler(async (req, res) => {
    const { code, mockKey, nickname, channel } = req.body || {};
    const { openid } = await exchangeWechatCode(code, { mockKey });
    const db = getDb();
    let user = db.prepare('SELECT * FROM users WHERE openid = ?').get(openid);
    if (!user) {
      const phone = placeholderPhone();
      const finalNickname = String(nickname || '').trim().slice(0, 24) || '微信用户';
      const info = db
        .prepare(
          `INSERT INTO users (phone, nickname, password_hash, channel, openid)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          phone,
          finalNickname,
          // 占位随机密码，禁止用固定可猜密码登录；用户可后续走找回密码绑定手机号
          hashPassword(crypto.randomBytes(24).toString('hex')),
          VALID_CHANNELS.includes(channel) ? channel : 'miniprogram',
          openid,
        );
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    }
    if (user.status !== 'active') throw new ApiError(403, '账号已被停用', 'USER_DISABLED');
    const token = issueToken(user);
    return ok(res, { token, user: publicUser(user) });
  }),
);

/** POST /api/auth/wechat/bind 已登录用户绑定微信 openid（用于小程序内微信支付） */
router.post(
  '/wechat/bind',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { code, mockKey } = req.body || {};
    const { openid } = await exchangeWechatCode(code, { mockKey });
    const db = getDb();
    const owner = db.prepare('SELECT id FROM users WHERE openid = ?').get(openid);
    if (owner && owner.id !== req.user.id) {
      throw conflict('该微信已绑定其他账号', 'WECHAT_BOUND_OTHER');
    }
    if (req.user.openid && req.user.openid !== openid) {
      throw conflict('当前账号已绑定其他微信，请先联系客服处理', 'WECHAT_ALREADY_BOUND');
    }
    if (req.user.openid !== openid) {
      db.prepare('UPDATE users SET openid = ? WHERE id = ?').run(openid, req.user.id);
    }
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    return ok(res, publicUser(user));
  }),
);

/** GET /api/auth/me 当前登录用户 */
router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, publicUser(req.user));
  }),
);

/** PATCH /api/auth/me 修改昵称/头像 */
router.patch(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { nickname, avatar } = req.body || {};
    const db = getDb();
    const nextNickname =
      nickname === undefined ? req.user.nickname : String(nickname).trim().slice(0, 24) || req.user.nickname;
    const nextAvatar = avatar === undefined ? req.user.avatar : String(avatar).slice(0, 300);
    db.prepare('UPDATE users SET nickname = ?, avatar = ? WHERE id = ?').run(
      nextNickname,
      nextAvatar,
      req.user.id,
    );
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    ok(res, publicUser(user));
  }),
);

/** POST /api/auth/password 修改密码（成功后旧令牌全部失效，返回新令牌） */
router.post(
  '/password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 6 || newPassword.length > 32) {
      throw badRequest('新密码长度需为 6-32 位');
    }
    const db = getDb();
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(String(oldPassword || ''), row.password_hash)) {
      throw badRequest('原密码不正确');
    }
    db.prepare(
      'UPDATE users SET password_hash = ?, token_version = token_version + 1 WHERE id = ?',
    ).run(hashPassword(newPassword), req.user.id);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id);
    ok(res, { updated: true, token: issueToken(user) });
  }),
);

export default router;
