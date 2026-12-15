import { Router } from 'express';
import { getDb } from '../db/index.js';
import { asyncHandler, ok, parseJson } from '../lib/http.js';

const router = Router();

/** 组装商品输出结构，把 JSON 字段解析成数组 */
export function serializeProduct(row) {
  if (!row) return null;
  return {
    id: row.id,
    categoryId: row.category_id,
    categoryName: row.category_name || undefined,
    name: row.name,
    subtitle: row.subtitle,
    description: row.description,
    tags: parseJson(row.tags, []),
    spec: row.spec,
    coverImage: row.cover_image,
    images: parseJson(row.images, []),
    price: row.price,
    originPrice: row.origin_price,
    stock: row.stock,
    subscribable: Boolean(row.subscribable),
    status: row.status,
    sortOrder: row.sort_order,
  };
}

/** GET /api/categories 分类列表（含上架商品数） */
router.get(
  '/categories',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const rows = db
      .prepare(
        `SELECT c.*, (SELECT COUNT(*) FROM products p WHERE p.category_id = c.id AND p.status = 'on') AS product_count
         FROM categories c ORDER BY c.sort_order ASC, c.id ASC`,
      )
      .all();
    ok(
      res,
      rows.map((r) => ({
        id: r.id,
        name: r.name,
        slug: r.slug,
        icon: r.icon,
        productCount: r.product_count,
      })),
    );
  }),
);

/** GET /api/products 商品列表，支持分类、关键词、订阅筛选与排序分页 */
router.get(
  '/products',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const { categoryId, keyword, subscribable, sort, page, pageSize } = req.query;
    const limit = Math.min(50, Math.max(1, Number.parseInt(pageSize, 10) || 20));
    const current = Math.max(1, Number.parseInt(page, 10) || 1);
    const offset = (current - 1) * limit;

    const where = ["p.status = 'on'"];
    const params = {};
    if (categoryId) {
      where.push('p.category_id = @categoryId');
      params.categoryId = Number(categoryId);
    }
    if (keyword) {
      where.push('(p.name LIKE @kw OR p.subtitle LIKE @kw OR p.tags LIKE @kw)');
      params.kw = `%${keyword}%`;
    }
    if (subscribable === '1' || subscribable === 'true') {
      where.push('p.subscribable = 1');
    }

    const orderBy = {
      price_asc: 'p.price ASC',
      price_desc: 'p.price DESC',
      sales_desc: '(SELECT COALESCE(SUM(oi.quantity),0) FROM order_items oi WHERE oi.product_id = p.id) DESC',
      newest: 'p.created_at DESC',
      default: 'p.sort_order ASC, p.id ASC',
    }[sort || 'default'] || 'p.sort_order ASC, p.id ASC';

    const whereSql = where.join(' AND ');
    const total = db.prepare(`SELECT COUNT(*) AS c FROM products p WHERE ${whereSql}`).get(params).c;
    const rows = db
      .prepare(
        `SELECT p.*, c.name AS category_name FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE ${whereSql} ORDER BY ${orderBy} LIMIT @limit OFFSET @offset`,
      )
      .all({ ...params, limit, offset });

    ok(res, {
      list: rows.map(serializeProduct),
      total,
      page: current,
      pageSize: limit,
      hasMore: offset + rows.length < total,
    });
  }),
);

/** GET /api/products/:id 商品详情 */
router.get(
  '/products/:id',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const row = db
      .prepare(
        `SELECT p.*, c.name AS category_name FROM products p
         JOIN categories c ON c.id = p.category_id WHERE p.id = ?`,
      )
      .get(Number(req.params.id));
    if (!row) return res.status(404).json({ success: false, error: { code: 'NOT_FOUND', message: '商品不存在' } });
    return ok(res, serializeProduct(row));
  }),
);

/** GET /api/home 首页聚合数据：分类 + 推荐 + 订阅专区 */
router.get(
  '/home',
  asyncHandler(async (req, res) => {
    const db = getDb();
    const categories = db
      .prepare('SELECT id, name, slug, icon FROM categories ORDER BY sort_order ASC, id ASC')
      .all();
    const hot = db
      .prepare(
        `SELECT p.*, c.name AS category_name FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE p.status = 'on' ORDER BY p.sort_order ASC LIMIT 6`,
      )
      .all();
    const subscription = db
      .prepare(
        `SELECT p.*, c.name AS category_name FROM products p
         JOIN categories c ON c.id = p.category_id
         WHERE p.status = 'on' AND p.subscribable = 1 ORDER BY p.price ASC LIMIT 4`,
      )
      .all();
    ok(res, {
      categories,
      banners: [
        {
          id: 1,
          title: '订阅送水到家',
          subtitle: '每周 / 每月自动配送，冰箱永不断水',
          image: '/static/banner-subscribe.svg',
          link: '/pages/subscription/plans',
        },
        {
          id: 2,
          title: '0 糖 0 卡电解质水',
          subtitle: '运动补水，喝得干净',
          image: '/static/banner-electrolyte.svg',
          link: '/pages/goods/list?categoryId=2',
        },
      ],
      hotProducts: hot.map(serializeProduct),
      subscriptionPlans: subscription.map(serializeProduct),
    });
  }),
);

export default router;