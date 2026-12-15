# 二次开发指南

本文给接手这个项目的人（或 AI 编程助手）提供可直接照做的开发路径。先读 `CLAUDE.md` 了解全局，再按需查本文。

---

## 一、5 分钟跑起来

```bash
npm run install:all     # 安装 server / app / admin 三处依赖
npm run seed            # 建表 + 灌演示数据
npm start               # 启动后端（含管理后台与前台商城）

# 另开一个终端，前端开发模式（改代码自动热更新）
npm run dev:app         # http://localhost:5173
npm run dev:admin       # http://localhost:5174（后台开发模式）
```

验证是否正常：

```bash
npm test                # 54 项端到端检查，全绿说明链路完整
```

访问入口：

- 前台商城：`http://localhost:3100/`（需先 `npm run build:h5`）或开发模式 `http://localhost:5173`
- 运营后台：`http://localhost:3100/admin`（账号 `13800000000` / `admin123`）
- 接口健康检查：`http://localhost:3100/api/health`

---

## 二、常见开发任务

### 加一个商品分类

不需要改代码，直接改数据：

```bash
sqlite3 server/data/water.db "INSERT INTO categories (name, slug, icon, sort_order) VALUES ('运动饮料', 'sport', '🏃', 6);"
```

或写进 `server/src/db/seed.js` 的 `CATEGORIES` 数组，重新 `npm run reset`。

### 加一个商品

两个方式：

1. 后台点「新增商品」（推荐，`/admin` → 商品管理）
2. 写进 `seed.js` 的 `PRODUCTS` 数组

商品图放在 `assets/` 下，路径写成 `/static/xxx.svg`（后端把 `assets` 挂在 `/static`）。要批量生成同风格图，改 `scripts/gen-assets.mjs` 里的调色板再执行 `npm run assets`。

### 加一个页面（比如「关于我们」）

1. 新建 `app/src/pages/user/about.vue`
2. 在 `app/src/pages.json` 的 `pages` 数组加一条：

```json
{ "path": "pages/user/about", "style": { "navigationBarTitleText": "关于我们" } }
```

3. 在个人中心加跳转：`uni.navigateTo({ url: '/pages/user/about' })`

> 漏改 `pages.json` 的话，H5 可能不报错但小程序编译会失败，务必两个都改。

### 加一个接口

以后端加「商品评价」为例：

1. `server/src/db/schema.sql` 加表（保持 `CREATE TABLE IF NOT EXISTS` 幂等）

```sql
CREATE TABLE IF NOT EXISTS product_reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id INTEGER NOT NULL REFERENCES products(id),
  user_id INTEGER NOT NULL REFERENCES users(id),
  rating INTEGER NOT NULL,
  content TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
```

2. `server/src/routes/catalog.js` 加路由，用 `ok()` 返回、`badRequest()` 报错

```js
router.get('/products/:id/reviews', asyncHandler(async (req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM product_reviews WHERE product_id = ? ORDER BY id DESC')
    .all(Number(req.params.id));
  ok(res, rows);
}));
```

3. `server/src/server.js` 里路由已挂 `/api`，无需改（除非是全新前缀）
4. 更新 `docs/API.md`
5. 前端在 `app/src/utils/request.js` 的 `api` 对象加方法

### 接入真实支付

当前 `POST /api/orders/:id/pay` 是模拟的。接微信支付要改：

1. 新建 `server/src/services/payment.js`
2. `POST /api/orders` 里不再直接返回 `payUrl`，改为调微信「统一下单」拿 `prepay_id`，返回给前端 `uni.requestPayment` 所需参数
3. 新增回调路由 `POST /api/payments/wechat/notify`：验签 → 按 `out_trade_no` 查订单 → 调 `markPaid()` → 返回成功应答
4. **回调必须验签**，且**必须用订单号做幂等**（`markPaid` 已支持）
5. 支付结果不能只信前端跳转，要以回调为准

`config.js` 里的 `paymentMode` 用于区分 `mock` 与真实模式，建议保留这个开关便于本地开发。

### 接入短信验证码

1. 新建 `services/sms.js` 封装第三方短信（阿里云/腾讯云）
2. 加 `POST /api/auth/send-code`：生成 6 位码存入一张 `verify_codes` 表（含手机号、码、过期时间、使用标记）
3. 注册/登录时校验码，校验通过立即标记已用
4. **必须加频率限制**：同手机号 60 秒一条、每天上限若干，否则会被刷爆短信费

---

## 三、调试手段

### 看数据库

```bash
sqlite3 server/data/water.db
.tables
SELECT id, order_no, status, pay_amount FROM orders ORDER BY id DESC LIMIT 10;
```

没有 `sqlite3` 命令时用 Node：

```bash
node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('server/data/water.db');
console.log(db.prepare('SELECT id,status,pay_amount FROM orders').all());
"
```

### 接口调试

```bash
# 登录拿令牌
TOKEN=$(curl -s -X POST http://localhost:3100/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"phone":"13900000000","password":"123456"}' | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).data.token))")

# 带令牌请求
curl -s http://localhost:3100/api/cart -H "Authorization: Bearer $TOKEN"
```

### 页面渲染检查

改完前端不确定效果时，用无头浏览器截图，比肉眼猜可靠：

```bash
# 先启动带调试端口的 Chrome
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --disable-gpu --remote-debugging-port=9222 \
  --user-data-dir=/tmp/chrome-diag about:blank &

# 整页截图
node scripts/shot.mjs http://localhost:5173/ /tmp/home.png 390 844 full

# 查横向溢出（哪个元素撑宽了页面）
node scripts/diagnose-layout.mjs http://localhost:5173/ 390

# 后台页面（自动注入管理员令牌）
node scripts/admin-shot.mjs http://localhost:3100 /tmp/dash.png /
```

> 注意：命令行 `--window-size` 在部分 headless 模式下不生效，会导致截图看起来"内容被右侧切掉"，这多半是假象。判断是否真溢出，看 `diagnose-layout.mjs` 输出的 `body 滚动宽度` 是否大于视口宽度。

### 手动跑订阅

```bash
curl -X POST http://localhost:3100/api/jobs/run-subscriptions \
  -H 'Content-Type: application/json' -d '{}'
```

或在后台「订阅管理」点「手动执行订阅跑批」。

---

## 四、改完之后的自检清单

- [ ] `npm test` 全绿
- [ ] 改过的接口同步更新 `docs/API.md`
- [ ] 改过的业务规则同步更新 `docs/ARCHITECTURE.md`
- [ ] 新增页面已加入 `app/src/pages.json`
- [ ] 涉及金额的地方仍然用整数分，没有引入浮点
- [ ] 涉及库存的地方仍然用条件更新，没有改成「先查后改」
- [ ] 新增 `/api/admin/*` 路由挂了 `requireAdmin`
- [ ] 前端没有在页面里硬编码接口地址（走 `utils/request.js`）
- [ ] 小程序端没有用 `window`/`document`/`localStorage`

---

## 五、上线前必须处理的事

1. **改密钥**：`config.js` 的 `jwtSecret` 必须换成环境变量注入的随机长串，不能用默认值
2. **换数据库**：SQLite 适合单机与中小流量，多实例部署要换 PostgreSQL/MySQL，并把 `db/index.js` 的 `transaction()` 换成对应驱动的事务
3. **配 HTTPS 与域名**：小程序要求合法域名且必须 HTTPS，`manifest.json` 的 `appid` 换成真实值，`utils/request.js` 的 `BASE_URL` 换成正式域名
4. **关掉演示数据**：不要在生产库跑 `seed.js`
5. **加日志与监控**：当前只有 `console.error`，生产需要结构化日志、错误上报和接口耗时监控
6. **加限流**：登录、注册、发码接口必须限流，防撞库与短信轰炸
7. **加订单超时取消**：待支付订单不会自动关闭，需要加定时任务处理

---

## 六、给 AI 助手的提示

如果你是用 Claude Code / Cursor 这类工具改这个项目：

- 根目录 `CLAUDE.md` 已写明代码约定和已知边界，优先读它
- 改业务逻辑前先读 `docs/ARCHITECTURE.md` 的对应章节，特别是「下单」与「订阅配送」两节
- 不要为了"更规范"而引入 TypeScript、ORM、UI 组件库——当前刻意保持零额外依赖是设计选择，不是遗漏
- 改动后跑 `npm test`，这是唯一客观的正确性验证
- 数据库没有迁移框架，改字段要考虑已有 `water.db` 的数据；不确定时用 `npm run reset` 重建（会丢数据）