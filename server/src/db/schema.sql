-- 功能水互联网销售系统 数据库结构
-- 数据以「分」为单位存储金额，避免浮点误差

CREATE TABLE IF NOT EXISTS users (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  phone         TEXT    NOT NULL UNIQUE,
  nickname      TEXT    NOT NULL DEFAULT '',
  avatar        TEXT    NOT NULL DEFAULT '',
  password_hash TEXT    NOT NULL,
  role          TEXT    NOT NULL DEFAULT 'customer', -- customer | admin
  status        TEXT    NOT NULL DEFAULT 'active',   -- active | disabled
  -- 注册来源：app | miniprogram | h5 | web，用于多端运营分析
  channel       TEXT    NOT NULL DEFAULT 'h5',
  openid        TEXT,                                -- 微信 openid（小程序/公众号）
  -- 修改密码/重置密码后递增，使此前签发的令牌立即失效
  token_version INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_users_openid ON users(openid);

CREATE TABLE IF NOT EXISTS categories (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  name       TEXT    NOT NULL,
  slug       TEXT    NOT NULL UNIQUE,
  icon       TEXT    NOT NULL DEFAULT '',
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id  INTEGER NOT NULL REFERENCES categories(id),
  name         TEXT    NOT NULL,
  subtitle     TEXT    NOT NULL DEFAULT '',
  description  TEXT    NOT NULL DEFAULT '',
  -- 功能水核心卖点标签，JSON 数组字符串，如 ["0糖0卡","电解质","弱碱性"]
  tags         TEXT    NOT NULL DEFAULT '[]',
  -- 包装规格，如 "550ml×24瓶/箱"
  spec         TEXT    NOT NULL DEFAULT '',
  cover_image  TEXT    NOT NULL DEFAULT '',
  images       TEXT    NOT NULL DEFAULT '[]',
  price        INTEGER NOT NULL,          -- 单件售价（分）
  origin_price INTEGER NOT NULL DEFAULT 0,-- 划线价（分）
  stock        INTEGER NOT NULL DEFAULT 0,
  -- 是否支持定期订阅配送
  subscribable INTEGER NOT NULL DEFAULT 0,
  status       TEXT    NOT NULL DEFAULT 'on', -- on | off
  sort_order   INTEGER NOT NULL DEFAULT 0,
  created_at   TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_products_category ON products(category_id);

-- 订阅计划：用户按月/周定期收水
CREATE TABLE IF NOT EXISTS subscriptions (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id       INTEGER NOT NULL REFERENCES users(id),
  product_id    INTEGER NOT NULL REFERENCES products(id),
  quantity      INTEGER NOT NULL DEFAULT 1,
  -- 配送周期：weekly | biweekly | monthly
  cycle         TEXT    NOT NULL,
  -- 每次自动下单的时间点（本地日期，下一次生成订单的日期）
  next_run_date TEXT    NOT NULL,
  address_id    INTEGER NOT NULL REFERENCES addresses(id),
  status        TEXT    NOT NULL DEFAULT 'active', -- active | paused | cancelled
  -- 累计已配送次数
  delivered_count INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_subs_user ON subscriptions(user_id);
CREATE INDEX IF NOT EXISTS idx_subs_next ON subscriptions(status, next_run_date);

CREATE TABLE IF NOT EXISTS addresses (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  receiver   TEXT    NOT NULL,
  phone      TEXT    NOT NULL,
  province   TEXT    NOT NULL,
  city       TEXT    NOT NULL,
  district   TEXT    NOT NULL,
  detail     TEXT    NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS idx_addr_user ON addresses(user_id);

CREATE TABLE IF NOT EXISTS cart_items (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id    INTEGER NOT NULL REFERENCES users(id),
  product_id INTEGER NOT NULL REFERENCES products(id),
  quantity   INTEGER NOT NULL DEFAULT 1,
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(user_id, product_id)
);

CREATE TABLE IF NOT EXISTS orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  order_no        TEXT    NOT NULL UNIQUE,
  user_id         INTEGER NOT NULL REFERENCES users(id),
  -- normal | subscription（订阅自动生成的订单）
  order_type      TEXT    NOT NULL DEFAULT 'normal',
  subscription_id INTEGER REFERENCES subscriptions(id),
  total_amount    INTEGER NOT NULL,          -- 商品合计（分）
  shipping_fee    INTEGER NOT NULL DEFAULT 0,-- 配送费（分）
  pay_amount      INTEGER NOT NULL,          -- 实付（分）
  -- pending | paid | shipped | completed | cancelled
  status          TEXT    NOT NULL DEFAULT 'pending',
  receiver        TEXT    NOT NULL,
  receiver_phone  TEXT    NOT NULL,
  address_text    TEXT    NOT NULL,
  remark          TEXT    NOT NULL DEFAULT '',
  channel         TEXT    NOT NULL DEFAULT 'h5',
  -- 支付渠道：mock | wechat；微信支付成功后的交易号用于对账与退款
  paid_via        TEXT    NOT NULL DEFAULT '',
  transaction_id  TEXT,
  -- 待支付订单的支付截止时间（UTC，YYYY-MM-DD HH:MM:SS），超时由任务自动关闭
  expire_at       TEXT,
  cancel_reason   TEXT    NOT NULL DEFAULT '',
  -- 退款状态：''（无）| requested | processing | refunded | rejected | failed
  refund_status   TEXT    NOT NULL DEFAULT '',
  refund_amount   INTEGER NOT NULL DEFAULT 0,
  refund_reason   TEXT    NOT NULL DEFAULT '',
  refund_reject_reason TEXT NOT NULL DEFAULT '',
  refund_id       TEXT,
  refund_requested_at TEXT,
  refunded_at     TEXT,
  paid_at         TEXT,
  shipped_at      TEXT,
  completed_at    TEXT,
  cancelled_at    TEXT,
  created_at      TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_orders_user ON orders(user_id, status);
CREATE INDEX IF NOT EXISTS idx_orders_status ON orders(status, created_at);

CREATE TABLE IF NOT EXISTS order_items (
  id           INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id     INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id   INTEGER NOT NULL REFERENCES products(id),
  -- 下单时快照，避免商品改名/改价影响历史订单
  product_name TEXT    NOT NULL,
  spec         TEXT    NOT NULL DEFAULT '',
  cover_image  TEXT    NOT NULL DEFAULT '',
  price        INTEGER NOT NULL,
  quantity     INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_items_order ON order_items(order_id);

-- 库存流水，便于对账与排查
CREATE TABLE IF NOT EXISTS stock_logs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  change     INTEGER NOT NULL,          -- 负数扣减，正数增加
  reason     TEXT    NOT NULL,          -- order_created | order_cancelled | admin_adjust
  ref_no     TEXT    NOT NULL DEFAULT '',
  created_at TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_stock_product ON stock_logs(product_id, created_at);

-- 订阅/订单自动处理任务的执行记录，防止同一天重复跑批
CREATE TABLE IF NOT EXISTS job_runs (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  job_name   TEXT    NOT NULL,
  run_date   TEXT    NOT NULL,
  result     TEXT    NOT NULL DEFAULT '',
  created_at TEXT    NOT NULL DEFAULT (datetime('now')),
  UNIQUE(job_name, run_date)
);

-- 短信/邮箱验证码：只存 HMAC 摘要，一次性使用并限制尝试次数
CREATE TABLE IF NOT EXISTS verification_codes (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  phone       TEXT    NOT NULL,
  purpose     TEXT    NOT NULL,              -- register | reset_password | login
  code_hash   TEXT    NOT NULL,
  expires_at  INTEGER NOT NULL,              -- Unix 毫秒时间戳
  attempts    INTEGER NOT NULL DEFAULT 0,
  consumed_at INTEGER,
  created_at  INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_verify_lookup ON verification_codes(phone, purpose, created_at);

-- 运营后台操作审计，后台写操作统一留痕
CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id     INTEGER,
  actor_name  TEXT    NOT NULL DEFAULT '',
  actor_role  TEXT    NOT NULL DEFAULT '',
  action      TEXT    NOT NULL,
  target_type TEXT    NOT NULL DEFAULT '',
  target_id   TEXT    NOT NULL DEFAULT '',
  detail      TEXT    NOT NULL DEFAULT '{}',
  ip          TEXT    NOT NULL DEFAULT '',
  created_at  TEXT    NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS idx_audit_created ON admin_audit_logs(created_at);
