import { Router } from 'express';
import { getDb, transaction } from '../db/index.js';
import { asyncHandler, ok, badRequest, notFound, normalizePhone } from '../lib/http.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

function serializeAddress(row) {
  return {
    id: row.id,
    receiver: row.receiver,
    phone: row.phone,
    province: row.province,
    city: row.city,
    district: row.district,
    detail: row.detail,
    isDefault: Boolean(row.is_default),
    fullAddress: `${row.province}${row.city}${row.district}${row.detail}`,
  };
}

function pickBody(body) {
  const receiver = String(body?.receiver || '').trim();
  const phone = normalizePhone(body?.phone);
  const province = String(body?.province || '').trim();
  const city = String(body?.city || '').trim();
  const district = String(body?.district || '').trim();
  const detail = String(body?.detail || '').trim();
  if (!receiver) throw badRequest('请填写收货人');
  if (!phone) throw badRequest('请填写有效的收货手机号');
  if (!province || !city || !district) throw badRequest('请选择省市区');
  if (detail.length < 4) throw badRequest('详细地址至少 4 个字');
  return { receiver, phone, province, city, district, detail };
}

/** GET /api/addresses 地址列表 */
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = db
      .prepare('SELECT * FROM addresses WHERE user_id = ? ORDER BY is_default DESC, id DESC')
      .all(req.user.id);
    ok(res, rows.map(serializeAddress));
  }),
);

/** POST /api/addresses 新增地址 */
router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = pickBody(req.body);
    const db = getDb();
    const isDefault = req.body?.isDefault ? 1 : 0;
    const id = transaction((tx) => {
      const count = tx.prepare('SELECT COUNT(*) AS c FROM addresses WHERE user_id = ?').get(req.user.id).c;
      // 第一条地址自动设为默认
      const finalDefault = count === 0 ? 1 : isDefault;
      if (finalDefault) {
        tx.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user.id);
      }
      const info = tx
        .prepare(
          `INSERT INTO addresses (user_id, receiver, phone, province, city, district, detail, is_default)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(
          req.user.id,
          data.receiver,
          data.phone,
          data.province,
          data.city,
          data.district,
          data.detail,
          finalDefault,
        );
      return info.lastInsertRowid;
    });
    const row = db.prepare('SELECT * FROM addresses WHERE id = ?').get(id);
    ok(res, serializeAddress(row));
  }),
);

/** PUT /api/addresses/:id 编辑地址 */
router.put(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = pickBody(req.body);
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT * FROM addresses WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    if (!existing) throw notFound('地址不存在');
    transaction((tx) => {
      if (req.body?.isDefault) {
        tx.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user.id);
      }
      tx.prepare(
        `UPDATE addresses SET receiver = ?, phone = ?, province = ?, city = ?, district = ?, detail = ?,
           is_default = ? WHERE id = ? AND user_id = ?`,
      ).run(
        data.receiver,
        data.phone,
        data.province,
        data.city,
        data.district,
        data.detail,
        req.body?.isDefault ? 1 : existing.is_default,
        id,
        req.user.id,
      );
    });
    const row = db.prepare('SELECT * FROM addresses WHERE id = ?').get(id);
    ok(res, serializeAddress(row));
  }),
);

/** POST /api/addresses/:id/default 设为默认地址 */
router.post(
  '/:id/default',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id, is_default FROM addresses WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    if (!existing) throw notFound('地址不存在');
    transaction((tx) => {
      tx.prepare('UPDATE addresses SET is_default = 0 WHERE user_id = ?').run(req.user.id);
      tx.prepare('UPDATE addresses SET is_default = 1 WHERE id = ?').run(id);
    });
    ok(res, { updated: true });
  }),
);

/** DELETE /api/addresses/:id 删除地址 */
router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const id = Number(req.params.id);
    const existing = db
      .prepare('SELECT id FROM addresses WHERE id = ? AND user_id = ?')
      .get(id, req.user.id);
    if (!existing) throw notFound('地址不存在');
    // 被活跃订阅引用的地址不允许删除，否则自动配送会失效
    const used = db
      .prepare("SELECT COUNT(*) AS c FROM subscriptions WHERE address_id = ? AND status IN ('active','paused')")
      .get(id).c;
    if (used > 0) throw badRequest('该地址正在被订阅计划使用（含已暂停），请先取消订阅或更换地址');
    transaction((tx) => {
      tx.prepare('DELETE FROM addresses WHERE id = ? AND user_id = ?').run(id, req.user.id);
      // 删除默认地址后，把剩余地址中最新的一条自动设为默认，避免结算页无默认地址
      if (existing.is_default) {
        const next = tx
          .prepare('SELECT id FROM addresses WHERE user_id = ? ORDER BY id DESC LIMIT 1')
          .get(req.user.id);
        if (next) tx.prepare('UPDATE addresses SET is_default = 1 WHERE id = ?').run(next.id);
      }
    });
    ok(res, { deleted: true });
  }),
);

export default router;
export { serializeAddress };
