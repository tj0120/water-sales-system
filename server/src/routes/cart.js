import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, ok, badRequest, notFound } from '../lib/http.js';
import { requireAuth } from '../middleware/auth.js';

const router = Router();

/** 读取购物车，返回含实时库存与下架标记的明细 */
function loadCart(userId) {
  const db = getDb();
  const rows = db
    .prepare(
      `SELECT ci.id, ci.quantity, ci.product_id,
              p.name, p.spec, p.cover_image, p.price, p.stock, p.status, p.subscribable, p.subtitle
       FROM cart_items ci
       JOIN products p ON p.id = ci.product_id
       WHERE ci.user_id = ?
       ORDER BY ci.created_at DESC, ci.id DESC`,
    )
    .all(userId);

  const items = rows.map((r) => ({
    id: r.id,
    productId: r.product_id,
    name: r.name,
    subtitle: r.subtitle,
    spec: r.spec,
    coverImage: r.cover_image,
    price: r.price,
    quantity: r.quantity,
    stock: r.stock,
    available: r.status === 'on' && r.stock >= r.quantity,
    offShelf: r.status !== 'on',
    subtotal: r.price * r.quantity,
  }));

  const validItems = items.filter((i) => i.available && !i.offShelf);
  const totalAmount = validItems.reduce((sum, i) => sum + i.subtotal, 0);
  const totalQuantity = validItems.reduce((sum, i) => sum + i.quantity, 0);

  return { items, totalAmount, totalQuantity, count: items.length };
}

/** GET /api/cart 购物车列表 */
router.get(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    ok(res, loadCart(req.user.id));
  }),
);

/** POST /api/cart 加入购物车（已存在则累加数量） */
router.post(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const productId = Number(req.body?.productId);
    const quantity = Number(req.body?.quantity || 1);
    if (!Number.isInteger(productId) || productId <= 0) throw badRequest('商品参数错误');
    if (!Number.isInteger(quantity) || quantity <= 0 || quantity > 999) throw badRequest('数量不合法');

    const db = getDb();
    const product = db.prepare('SELECT id, stock, status FROM products WHERE id = ?').get(productId);
    if (!product) throw notFound('商品不存在');
    if (product.status !== 'on') throw badRequest('商品已下架');

    const existing = db
      .prepare('SELECT id, quantity FROM cart_items WHERE user_id = ? AND product_id = ?')
      .get(req.user.id, productId);
    const nextQty = (existing?.quantity || 0) + quantity;
    if (nextQty > product.stock) throw badRequest(`库存不足，当前仅剩 ${product.stock} 件`);

    if (existing) {
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(nextQty, existing.id);
    } else {
      db.prepare('INSERT INTO cart_items (user_id, product_id, quantity) VALUES (?, ?, ?)').run(
        req.user.id,
        productId,
        quantity,
      );
    }
    return ok(res, loadCart(req.user.id));
  }),
);

/** PUT /api/cart/:id 修改数量（0 视为删除） */
router.put(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const id = Number(req.params.id);
    const quantity = Number(req.body?.quantity);
    if (!Number.isInteger(quantity) || quantity < 0 || quantity > 999) throw badRequest('数量不合法');
    const db = getDb();
    const item = db
      .prepare('SELECT ci.*, p.stock FROM cart_items ci JOIN products p ON p.id = ci.product_id WHERE ci.id = ? AND ci.user_id = ?')
      .get(id, req.user.id);
    if (!item) throw notFound('购物车条目不存在');
    if (quantity === 0) {
      db.prepare('DELETE FROM cart_items WHERE id = ?').run(id);
    } else {
      if (quantity > item.stock) throw badRequest(`库存不足，当前仅剩 ${item.stock} 件`);
      db.prepare('UPDATE cart_items SET quantity = ? WHERE id = ?').run(quantity, id);
    }
    return ok(res, loadCart(req.user.id));
  }),
);

/** DELETE /api/cart/:id 删除条目 */
router.delete(
  '/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    const info = db
      .prepare('DELETE FROM cart_items WHERE id = ? AND user_id = ?')
      .run(Number(req.params.id), req.user.id);
    if (info.changes === 0) throw notFound('购物车条目不存在');
    ok(res, loadCart(req.user.id));
  }),
);

/** DELETE /api/cart 清空购物车 */
router.delete(
  '/',
  requireAuth,
  asyncHandler(async (req, res) => {
    const db = getDb();
    db.prepare('DELETE FROM cart_items WHERE user_id = ?').run(req.user.id);
    ok(res, loadCart(req.user.id));
  }),
);

export default router;
export { loadCart };