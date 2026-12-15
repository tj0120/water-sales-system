import { Router } from 'express';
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

/** POST /api/auth/register 手机号注册 */
router.post(
  '/register',
  asyncHandler(async (req, res) => {
    const { phone, password, nickname, channel, openid } = req.body || {};
    const normalized = normalizePhone(phone);
    if (!normalized) throw badRequest('请输入有效的手机号');
    if (typeof password !== 'string' || password.length < 6 || password.length > 32) {
      throw badRequest('密码长度需为 6-32 位');
    }
    const db = getDb();
    const exists = db.prepare('SELECT id FROM users WHERE phone = ?').get(normalized);
    if (exists) throw conflict('该手机号已注册', 'PHONE_EXISTS');

    const finalChannel = VALID_CHANNELS.includes(channel) ? channel : 'h5';
    const finalNickname = String(nickname || '').trim() || `水友${normalized.slice(-4)}`;
    const info = db
      .prepare(
        `INSERT INTO users (phone, nickname, password_hash, channel, openid)
         VALUES (?, ?, ?, ?, ?)`,
      )
      .run(normalized, finalNickname, hashPassword(password), finalChannel, openid || null);
    const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    const token = signToken({ uid: user.id, role: user.role });
    return ok(res, { token, user: publicUser(user) });
  }),
);

/** POST /api/auth/login 手机号密码登录 */
router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const { phone, password } = req.body || {};
    const normalized = normalizePhone(phone);
    if (!normalized) throw badRequest('请输入有效的手机号');
    if (!password) throw badRequest('请输入密码');

    const db = getDb();
    const user = db.prepare('SELECT * FROM users WHERE phone = ?').get(normalized);
    // 统一错误信息，避免暴露手机号是否注册
    if (!user || !verifyPassword(password, user.password_hash)) {
      throw unauthorized('手机号或密码不正确');
    }
    if (user.status !== 'active') throw new ApiError(403, '账号已被停用', 'USER_DISABLED');
    const token = signToken({ uid: user.id, role: user.role });
    return ok(res, { token, user: publicUser(user) });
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

/** POST /api/auth/password 修改密码 */
router.post(
  '/password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { oldPassword, newPassword } = req.body || {};
    if (typeof newPassword !== 'string' || newPassword.length < 6) throw badRequest('新密码至少 6 位');
    const db = getDb();
    const row = db.prepare('SELECT password_hash FROM users WHERE id = ?').get(req.user.id);
    if (!verifyPassword(String(oldPassword || ''), row.password_hash)) {
      throw badRequest('原密码不正确');
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(
      hashPassword(newPassword),
      req.user.id,
    );
    ok(res, { updated: true });
  }),
);

/** POST /api/auth/wechat 微信登录（小程序/公众号）
 * 真实环境需用 code 换取 openid；此处为演示桩：按 openid 建号或复用。
 */
router.post(
  '/wechat',
  asyncHandler(async (req, res) => {
    const { openid, nickname, channel } = req.body || {};
    if (!openid || typeof openid !== 'string') {
      throw badRequest('缺少 openid（演示模式由前端模拟）');
    }
    const db = getDb();
    let user = db.prepare('SELECT * FROM users WHERE openid = ?').get(openid);
    if (!user) {
      // 演示环境用 openid 派生一个占位手机号，避免唯一约束冲突
      const suffix = String(Math.abs(hashCode(openid))).padStart(9, '0').slice(-9);
      const phone = `199${suffix}`;
      const existsPhone = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
      const finalPhone = existsPhone ? `199${String(Date.now()).slice(-9)}` : phone;
      const info = db
        .prepare(
          `INSERT INTO users (phone, nickname, password_hash, channel, openid)
           VALUES (?, ?, ?, ?, ?)`,
        )
        .run(
          finalPhone,
          String(nickname || '').slice(0, 24) || '微信用户',
          hashPassword(`wx-${openid}`),
          VALID_CHANNELS.includes(channel) ? channel : 'miniprogram',
          openid,
        );
      user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
    }
    if (user.status !== 'active') throw new ApiError(403, '账号已被停用', 'USER_DISABLED');
    const token = signToken({ uid: user.id, role: user.role });
    return ok(res, { token, user: publicUser(user) });
  }),
);

function hashCode(str) {
  let h = 0;
  for (let i = 0; i < str.length; i += 1) {
    h = (h << 5) - h + str.charCodeAt(i);
    h |= 0;
  }
  return h;
}

export default router;