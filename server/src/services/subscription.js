import { getDb, transaction } from '../db/index.js';
import { badRequest, notFound } from '../lib/http.js';
import { createOrder } from './order.js';

export const CYCLES = {
  weekly: { days: 7, label: '每周' },
  biweekly: { days: 14, label: '每两周' },
  monthly: { days: 30, label: '每月' },
};

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** 今天的日期字符串（本地时区），格式 YYYY-MM-DD */
export function todayStr(base = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${base.getFullYear()}-${pad(base.getMonth() + 1)}-${pad(base.getDate())}`;
}

/** 在给定日期上加天数，返回 YYYY-MM-DD */
export function addDays(dateStr, days) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return todayStr(dt);
}

/** 计算下一次配送日期，跳过无效周期 */
export function nextRunDate(fromDate, cycle) {
  const conf = CYCLES[cycle];
  if (!conf) throw badRequest(`不支持的配送周期: ${cycle}`);
  return addDays(fromDate, conf.days);
}

export function validateSubscribeInput({ productId, quantity, cycle, addressId, startDate }) {
  if (!CYCLES[cycle]) throw badRequest('请选择有效的配送周期（每周/每两周/每月）');
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty <= 0 || qty > 99) throw badRequest('订阅数量需为 1-99 之间的整数');
  const pid = Number(productId);
  if (!Number.isInteger(pid) || pid <= 0) throw badRequest('商品参数错误');
  if (startDate) {
    if (!DATE_RE.test(startDate)) throw badRequest('开始日期格式应为 YYYY-MM-DD');
    const [y, m, d] = String(startDate).split('-').map(Number);
    const dt = new Date(y, m - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== m - 1 || dt.getDate() !== d) {
      throw badRequest('开始日期不是有效日期');
    }
  }
  return { productId: pid, quantity: qty, cycle, addressId: Number(addressId), startDate };
}

/** 创建订阅计划 */
export function createSubscription(userId, input) {
  const { productId, quantity, cycle, addressId, startDate } = validateSubscribeInput(input);
  return transaction((tx) => {
    const product = tx.prepare('SELECT * FROM products WHERE id = ?').get(productId);
    if (!product) throw notFound('商品不存在');
    if (product.status !== 'on') throw badRequest('商品已下架，暂不支持订阅');
    if (!product.subscribable) throw badRequest('该商品不支持定期配送');
    if (product.stock < quantity) {
      throw badRequest(`库存不足，当前仅剩 ${product.stock} 件`);
    }
    const address = tx
      .prepare('SELECT id FROM addresses WHERE id = ? AND user_id = ?')
      .get(addressId, userId);
    if (!address) throw badRequest('请选择有效的收货地址');

    const first = startDate && startDate >= todayStr() ? startDate : todayStr();
    const info = tx
      .prepare(
        `INSERT INTO subscriptions (user_id, product_id, quantity, cycle, next_run_date, address_id, status)
         VALUES (?, ?, ?, ?, ?, ?, 'active')`,
      )
      .run(userId, productId, quantity, cycle, first, addressId);
    return tx.prepare('SELECT * FROM subscriptions WHERE id = ?').get(info.lastInsertRowid);
  });
}

/** 把订阅计划转成一张待支付订单，成功后推进下次配送日期 */
export function generateOrderForSubscription(subId, { runDate = todayStr() } = {}) {
  return transaction((tx) => {
    const sub = tx.prepare('SELECT * FROM subscriptions WHERE id = ?').get(subId);
    if (!sub) throw notFound('订阅计划不存在');
    if (sub.status !== 'active') throw badRequest('订阅计划未激活');
    const address = tx
      .prepare('SELECT id FROM addresses WHERE id = ? AND user_id = ?')
      .get(sub.address_id, sub.user_id);
    if (!address) throw badRequest('订阅绑定的收货地址已失效');

    const order = createOrder({
      userId: sub.user_id,
      items: [{ productId: sub.product_id, quantity: sub.quantity }],
      addressId: sub.address_id,
      remark: `定期配送第 ${sub.delivered_count + 1} 期`,
      fromSubscription: true,
      orderType: 'subscription',
      subscriptionId: sub.id,
    });

    tx.prepare(
      `UPDATE subscriptions SET next_run_date = ?, delivered_count = delivered_count + 1 WHERE id = ?`,
    ).run(nextRunDate(runDate, sub.cycle), sub.id);

    return { subscriptionId: sub.id, ...order };
  });
}

/**
 * 跑批：为所有到期且未暂停的订阅生成订单。
 * 单条失败不影响其他订阅，失败原因记录在返回结果里。
 */
export function runDueSubscriptions(dateStr = todayStr()) {
  const db = getDb();
  const due = db
    .prepare(
      `SELECT id FROM subscriptions
       WHERE status = 'active' AND next_run_date <= ?
       ORDER BY next_run_date ASC`,
    )
    .all(dateStr);

  const created = [];
  const failed = [];
  for (const row of due) {
    try {
      const order = generateOrderForSubscription(row.id, { runDate: dateStr });
      created.push(order);
    } catch (err) {
      failed.push({ subscriptionId: row.id, reason: err.message });
    }
  }
  return { date: dateStr, total: due.length, created, failed };
}

export function serializeSubscription(row) {
  return {
    id: row.id,
    productId: row.product_id,
    productName: row.product_name,
    coverImage: row.cover_image,
    spec: row.spec,
    price: row.price,
    quantity: row.quantity,
    cycle: row.cycle,
    cycleLabel: CYCLES[row.cycle]?.label || row.cycle,
    cycleDays: CYCLES[row.cycle]?.days || 0,
    nextRunDate: row.next_run_date,
    status: row.status,
    deliveredCount: row.delivered_count,
    addressText: row.address_text,
    createdAt: row.created_at,
  };
}

export const SUBSCRIPTION_QUERY = `
  SELECT s.*, p.name AS product_name, p.cover_image, p.spec, p.price,
         (a.province || a.city || a.district || a.detail) AS address_text
  FROM subscriptions s
  JOIN products p ON p.id = s.product_id
  JOIN addresses a ON a.id = s.address_id
`;
