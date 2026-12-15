import { getDb } from '../db/index.js';
import { verifyToken } from '../lib/auth.js';
import { unauthorized, forbidden } from '../lib/http.js';
import { isStaff } from '../lib/permissions.js';

/** 从 Authorization: Bearer xxx 或 x-token 头中取 token */
function extractToken(req) {
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) return header.slice(7).trim();
  const alt = req.headers['x-token'];
  if (typeof alt === 'string' && alt) return alt;
  return null;
}

function loadUser(userId) {
  const db = getDb();
  const row = db
    .prepare(
      `SELECT id, phone, nickname, avatar, role, status, channel, openid, token_version, created_at
       FROM users WHERE id = ?`,
    )
    .get(userId);
  return row || null;
}

/** 必须登录 */
export function requireAuth(req, res, next) {
  const token = extractToken(req);
  if (!token) return next(unauthorized());
  const payload = verifyToken(token);
  if (!payload) return next(unauthorized('登录已过期，请重新登录'));
  const user = loadUser(payload.uid);
  if (!user) return next(unauthorized('账号不存在'));
  if (user.status !== 'active') return next(forbidden('账号已被停用'));
  // 修改/重置密码时 token_version 递增，旧令牌立即失效
  if (Number(payload.tv || 0) !== Number(user.token_version || 0)) {
    return next(unauthorized('登录状态已失效，请重新登录'));
  }
  req.user = user;
  return next();
}

/** 必须管理员 */
export function requireAdmin(req, res, next) {
  requireAuth(req, res, (err) => {
    if (err) return next(err);
    if (req.user.role !== 'admin') return next(forbidden('需要管理员权限'));
    return next();
  });
}

/** 后台工作人员（管理员 / 运营 / 只读审计）。具体操作再由 requirePermission 控制 */
export function requireStaff(req, res, next) {
  requireAuth(req, res, (err) => {
    if (err) return next(err);
    if (!isStaff(req.user.role)) return next(forbidden('需要后台工作人员权限'));
    return next();
  });
}

/** 可选登录：有 token 就解析，没有也放行（用于游客浏览商品） */
export function optionalAuth(req, res, next) {
  const token = extractToken(req);
  if (token) {
    const payload = verifyToken(token);
    if (payload) {
      const user = loadUser(payload.uid);
      if (
        user &&
        user.status === 'active' &&
        Number(payload.tv || 0) === Number(user.token_version || 0)
      ) {
        req.user = user;
      }
    }
  }
  return next();
}
