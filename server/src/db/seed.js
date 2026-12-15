import { getDb } from './index.js';
import { hashPassword } from '../lib/auth.js';
import { todayStr, addDays } from '../services/subscription.js';

const CATEGORIES = [
  { name: '电解质补水', slug: 'electrolyte', icon: '⚡', sort: 1 },
  { name: '碱性水', slug: 'alkaline', icon: '💧', sort: 2 },
  { name: '气泡水', slug: 'sparkling', icon: '🫧', sort: 3 },
  { name: '功能茶饮', slug: 'functional-tea', icon: '🍵', sort: 4 },
  { name: '礼盒装', slug: 'gift', icon: '🎁', sort: 5 },
];

const PRODUCTS = [
  {
    category: 'electrolyte',
    name: '电解质运动水 550ml×24瓶',
    subtitle: '运动后快速补水，0 糖 0 卡',
    tags: ['0糖0卡', '电解质', '运动补水'],
    spec: '550ml×24瓶/箱',
    price: 6900,
    originPrice: 8900,
    stock: 320,
    subscribable: 1,
    description: '含钠、钾、镁三重电解质，模拟人体汗液比例配比。不添加蔗糖与代糖，适合健身、跑步、高温作业后补水。',
    sort: 1,
  },
  {
    category: 'electrolyte',
    name: '椰子水电解质饮 330ml×12罐',
    subtitle: '天然椰水基底，清爽不腻',
    tags: ['天然椰水', '低卡', '解腻'],
    spec: '330ml×12罐/箱',
    price: 5900,
    originPrice: 6900,
    stock: 180,
    subscribable: 1,
    description: '选用东南亚青椰水，添加少量海盐平衡口感，适合佐餐与日常补水。',
    sort: 2,
  },
  {
    category: 'alkaline',
    name: '弱碱性饮用水 4.5L×4桶',
    subtitle: 'pH 8.0±0.5，家庭日常泡茶煮饭',
    tags: ['弱碱性', '家庭装', '天然水源'],
    spec: '4.5L×4桶/箱',
    price: 4900,
    originPrice: 5900,
    stock: 260,
    subscribable: 1,
    description: '天然水源经矿化处理，pH 值稳定在 8.0 左右，适合家庭日常饮用、泡茶与煮饭。',
    sort: 3,
  },
  {
    category: 'alkaline',
    name: '苏打弱碱水 500ml×24瓶',
    subtitle: '微气泡口感，餐后舒爽',
    tags: ['弱碱性', '微气泡', '佐餐'],
    spec: '500ml×24瓶/箱',
    price: 5500,
    originPrice: 0,
    stock: 150,
    subscribable: 1,
    description: '添加天然苏打成分，弱碱配方，微气泡带来清爽口感，适合餐后饮用。',
    sort: 4,
  },
  {
    category: 'sparkling',
    name: '零糖气泡水 白桃味 480ml×15瓶',
    subtitle: '0 糖 0 脂 0 卡，果香清爽',
    tags: ['0糖0卡', '气泡水', '果味'],
    spec: '480ml×15瓶/箱',
    price: 4500,
    originPrice: 5500,
    stock: 240,
    subscribable: 1,
    description: '采用赤藓糖醇与三氯蔗糖少量复配，气泡强度适中，冰镇后风味更佳。',
    sort: 5,
  },
  {
    category: 'sparkling',
    name: '气泡水混合口味 380ml×24罐',
    subtitle: '青柠/白桃/葡萄三味混合',
    tags: ['0糖0卡', '混合装', '聚会'],
    spec: '380ml×24罐/箱',
    price: 5800,
    originPrice: 6800,
    stock: 96,
    subscribable: 0,
    description: '三种口味独立罐装，适合聚会、办公场景分发，气泡感强。',
    sort: 6,
  },
  {
    category: 'functional-tea',
    name: 'GABA 助眠茶饮 300ml×12瓶',
    subtitle: '睡前一杯，放松入眠',
    tags: ['GABA', '助眠', '低糖'],
    spec: '300ml×12瓶/箱',
    price: 7800,
    originPrice: 9800,
    stock: 72,
    subscribable: 1,
    description: '每瓶添加 100mg γ-氨基丁酸，配合酸枣仁提取物，睡前 30 分钟饮用。非药品，不能替代治疗。',
    sort: 7,
  },
  {
    category: 'functional-tea',
    name: '膳食纤维水 500ml×15瓶',
    subtitle: '每瓶 5g 抗性糊精，餐前更轻松',
    tags: ['膳食纤维', '0糖', '轻体'],
    spec: '500ml×15瓶/箱',
    price: 6200,
    originPrice: 0,
    stock: 130,
    subscribable: 1,
    description: '添加抗性糊精与低聚果糖，每瓶膳食纤维 5g，作为日常膳食补充，不作为减肥产品宣传。',
    sort: 8,
  },
  {
    category: 'gift',
    name: '功能水尝鲜礼盒 12 瓶装',
    subtitle: '5 种功能水一次尝遍',
    tags: ['礼盒', '尝鲜', '送礼'],
    spec: '12瓶/盒',
    price: 8800,
    originPrice: 10800,
    stock: 60,
    subscribable: 0,
    description: '精选 5 款功能水各 2-3 瓶，附产品说明卡，适合送礼与初次尝鲜。',
    sort: 9,
  },
  {
    category: 'gift',
    name: '企业定制水 350ml×48瓶',
    subtitle: '支持贴标定制，团建会议首选',
    tags: ['企业定制', '团购', '会议用水'],
    spec: '350ml×48瓶/箱',
    price: 12900,
    originPrice: 0,
    stock: 40,
    subscribable: 0,
    description: '支持瓶身贴标定制（起订 20 箱），适合企业团建、会议、活动用水，详询客服。',
    sort: 10,
  },
];

export function seed({ force = false } = {}) {
  const db = getDb();
  const existing = db.prepare('SELECT COUNT(*) AS c FROM products').get().c;
  if (existing > 0 && !force) {
    return { skipped: true, reason: '已有数据，跳过初始化' };
  }

  const catIds = {};
  const insertCat = db.prepare(
    'INSERT INTO categories (name, slug, icon, sort_order) VALUES (?, ?, ?, ?)',
  );
  const findCat = db.prepare('SELECT id FROM categories WHERE slug = ?');
  for (const c of CATEGORIES) {
    const found = findCat.get(c.slug);
    if (found) {
      catIds[c.slug] = found.id;
    } else {
      const info = insertCat.run(c.name, c.slug, c.icon, c.sort);
      catIds[c.slug] = Number(info.lastInsertRowid);
    }
  }

  const insertProduct = db.prepare(
    `INSERT INTO products
      (category_id, name, subtitle, description, tags, spec, cover_image, images, price, origin_price, stock, subscribable, status, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'on', ?)`,
  );
  const productIds = [];
  for (const p of PRODUCTS) {
    const info = insertProduct.run(
      catIds[p.category],
      p.name,
      p.subtitle,
      p.description,
      JSON.stringify(p.tags),
      p.spec,
      coverFor(p.category),
      JSON.stringify([coverFor(p.category)]),
      p.price,
      p.originPrice,
      p.stock,
      p.subscribable,
      p.sort,
    );
    productIds.push(Number(info.lastInsertRowid));
  }

  // 演示账号：管理员 + 普通用户
  const insertUser = db.prepare(
    `INSERT INTO users (phone, nickname, password_hash, role, channel) VALUES (?, ?, ?, ?, ?)`,
  );
  const findUser = db.prepare('SELECT id FROM users WHERE phone = ?');
  let adminId = findUser.get('13800000000')?.id;
  if (!adminId) {
    adminId = Number(
      insertUser.run('13800000000', '运营管理员', hashPassword('admin123'), 'admin', 'web').lastInsertRowid,
    );
  }
  let customerId = findUser.get('13900000000')?.id;
  if (!customerId) {
    customerId = Number(
      insertUser.run('13900000000', '样例用户', hashPassword('123456'), 'customer', 'h5').lastInsertRowid,
    );
  }
  // 后台角色细分演示账号：运营（商品/订单/订阅）与只读审计
  if (!findUser.get('13700000000')?.id) {
    insertUser.run('13700000000', '运营专员', hashPassword('operator123'), 'operator', 'web');
  }
  if (!findUser.get('13600000000')?.id) {
    insertUser.run('13600000000', '只读审计', hashPassword('viewer123'), 'viewer', 'web');
  }

  // 演示地址
  const hasAddr = db.prepare('SELECT COUNT(*) AS c FROM addresses WHERE user_id = ?').get(customerId).c;
  let addressId;
  if (hasAddr === 0) {
    addressId = Number(
      db
        .prepare(
          `INSERT INTO addresses (user_id, receiver, phone, province, city, district, detail, is_default)
           VALUES (?, ?, ?, ?, ?, ?, ?, 1)`,
        )
        .run(customerId, '张三', '13900000000', '广东省', '深圳市', '南山区', '科技园南路 8 号 A 座 1203')
        .lastInsertRowid,
    );
  } else {
    addressId = db.prepare('SELECT id FROM addresses WHERE user_id = ? LIMIT 1').get(customerId).id;
  }

  // 演示订阅：下次配送为明天，便于演示自动生成订单
  const hasSub = db.prepare('SELECT COUNT(*) AS c FROM subscriptions WHERE user_id = ?').get(customerId).c;
  if (hasSub === 0) {
    db.prepare(
      `INSERT INTO subscriptions (user_id, product_id, quantity, cycle, next_run_date, address_id, status)
       VALUES (?, ?, ?, ?, ?, ?, 'active')`,
    ).run(customerId, productIds[0], 2, 'weekly', addDays(todayStr(), 1), addressId);
  }

  return {
    skipped: false,
    categories: CATEGORIES.length,
    products: PRODUCTS.length,
    accounts: {
      admin: { phone: '13800000000', password: 'admin123' },
      customer: { phone: '13900000000', password: '123456' },
      operator: { phone: '13700000000', password: 'operator123' },
      viewer: { phone: '13600000000', password: 'viewer123' },
    },
  };
}

function coverFor(category) {
  return `/static/product-${category}.svg`;
}

const isDirectRun = process.argv[1]?.endsWith('seed.js');
if (isDirectRun) {
  const result = seed({ force: process.argv.includes('--force') });
  console.log(result.skipped ? `跳过: ${result.reason}` : `初始化完成: ${JSON.stringify(result, null, 2)}`);
}
