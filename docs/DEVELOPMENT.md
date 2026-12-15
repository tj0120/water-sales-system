# 二次开发指南

本文给接手这个项目的人（或 AI 编程助手）提供可直接照做的开发路径。先读 `CLAUDE.md` 了解全局，再按需查本文；外部服务接入与上线看 [DEPLOYMENT.md](DEPLOYMENT.md)。

---

## 一、5 分钟跑起来

```bash
npm run install:all     # 安装 server / app / admin 三处依赖
npm run seed            # 建表 + 灌演示数据（开发 DB）
npm start               # 启动后端（含管理后台与前台商城）
```

另开终端做前端开发：

```bash
npm run dev:app         # http://localhost:5173
npm run dev:admin       # http://localhost:5174
```

验证：

```bash
npm run test:unit       # 16 项单元测试（无需服务）
npm run test:e2e        # 54 项基础冒烟 + 58 项扩展测试（需后端已启动）
npm test                # 全部（单元 + 端到端）
```

访问入口：

- 前台商城：`http://localhost:3100/`（需先 `npm run build:h5`）
- 运营后台：`http://localhost:3100/admin`
  - 管理员 `13800000000 / admin123`
  - 运营 `13700000000 / operator123`
  - 只读审计 `13600000000 / viewer123`
- 演示顾客 `13900000000 / 123456`
- 健康检查：`http://localhost:3100/api/health`

本地默认 mock 支付/登录/短信；想接真实服务，把 `.env.example` 复制为 `.env` 按注释配置。`NODE_ENV=production` 启动会强制校验真实配置。

---

## 二、常见开发任务

### 加一个商品分类

不用改代码，改数据（开发库）：

```bash
sqlite3 server/data/water.db "INSERT INTO categories (name, slug, icon, sort_order) VALUES ('运动饮料','sport','🏃',6);"
```

或改 `server/src/db/seed.js` 的 `CATEGORIES` 后 `npm run reset`（会清空数据）。

### 加一个商品

1. 后台「商品管理 → 新增商品」（可上传本地图片，自动保存到 `/uploads`）
2. 或写进 `seed.js` 的 `PRODUCTS` 数组后重置数据库

商品图放 `assets/` 写 `/static/xxx.svg`，或上传后的 `/uploads/...`。批量生成演示图改 `scripts/gen-assets.mjs`。

### 加一个前台页面

1. 新建 `app/src/pages/user/about.vue`
2. `app/src/pages.json` 的 `pages` 加一条（漏了 H5 可能能跑，但小程序编译不包含）
3. 加跳转入口
4. 在 H5 和 MP 两端构建/检查

### 加一个接口

参考现有代码：

1. `server/src/db/schema.sql` 加表（`CREATE TABLE IF NOT EXISTS` 幂等）；若是已有表加列，还要在 `server/src/db/index.js` 的 `COLUMN_MIGRATIONS` 加一条（旧库不会因 `CREATE TABLE IF NOT EXISTS` 自动补列）
2. `server/src/routes/` 写参数解析 → 调 service → `ok()`/抛 `ApiError`
3. 需要登录/权限：用 `requireAuth` / `requireStaff` / `requirePermission('xxx')`
4. 平台业务规则写在 `server/src/services/`，写数据库放进 `transaction()`
5. 写/更新 `docs/API.md`
6. 前端在 `app/src/utils/request.js`（或 `admin/src/api.js`）加方法
7. 后台写操作加 `writeAudit(req, 'domain.action', {...})`
8. 加端到端/单元测试并跑 `npm test`

示例：

```js
router.get('/products/:id/reviews', asyncHandler(async (req, res) => {
  const db = getDb();
  ok(res, db.prepare('SELECT * FROM product_reviews WHERE product_id = ? ORDER BY id DESC')
    .all(Number(req.params.id)));
}));
```

### 给后台加一个操作入口

- 路由加 `requirePermission('...')`（权限矩阵在 `server/src/lib/permissions.js`）
- 成功后 `writeAudit(...)`
- 前端按钮 permission 显隐：`admin/src/permissions.js` 的 `hasPermission`
- `admin/src/views/Audit.vue` 的 ACTIONS 加标签
- 运营/只读角色的矩阵前端、后端两处都同步（后端始终是最终校验）

### 加一个订单/退款状态

- 后端 `services/order.js` / `services/refund.js` 状态迁移
- 用户端 `routes/orders.js` 的 `STATUS_TEXT`/`REFUND_TEXT` 与 `app/src/utils/format.js`
- 后台 `views/Orders.vue` 的 `STATUS_TEXT`/`REFUND_TEXT`、筛选选项
- 更新 API.md / ARCHITECTURE.md
- 当前退款是订单上的独立 `refund_status`，不要直接改成 order.status 新枚举，以免旧筛选/统计失效

### 改配送费 / 金额

`server/src/services/order.js` 顶部 `FREE_SHIPPING_THRESHOLD` / `SHIPPING_FEE` 是唯一来源；前台结算预览用 `POST /api/orders/preview` 由服务端算，页面不要写死 7900/800。金额仍用整数分，展示用 `formatMoney`/`yuan`。

### 微信支付配置与调试

真实配置项、回调地址、证书/公钥模式、平台 AppID 差异见 [DEPLOYMENT.md](DEPLOYMENT.md)。

本地联合调试建议：

- `WX_PRIVATE_KEY_PATH`、`WX_PUBLIC_KEY_PATH` 可相对项目根目录；也可直接用 `WX_PRIVATE_KEY`/`WX_PUBLIC_KEY` 放 PEM 内容
- `WX_PLATFORM_CERT_PATH` 不配会自动拉平台证书（会请求 `/v3/certificates`，需要真实网络和商户凭证）
- 回调验签失败先核对代理是否改写了原始 JSON（验签用的是 raw body）
- 测试：`server/test/wechat-pay.test.mjs` 测签名/验签/解密；`server/test/payment-wechat.test.mjs` 用本地假 fetch 覆盖统一下单、回调入账、金额不符、迟到支付自动退款、退款回调
- **不要把 mock 的 `debugCode`、`WX_API_V3_KEY`、私钥提交到仓库或发到日志**

### 短信与验证码

服务在 `server/src/services/sms.js`，配置项 `SMS_MODE=mock|webhook`。真实短信网关只需实现一个接收 webhook 的接口，按 `DEPLOYMENT.md` 验证 `X-SMS-Signature`；如果换厂商，只需改 `deliverWebhook()` 的请求适配，验证码生成/消费/限频逻辑不用动。不要把验证码明文落库或写日志（mock 模式仅非生产打印用于调试）。

### 微信登录

`server/src/routes/auth.js` 的 `exchangeWechatCode()`：真实模式调 `jscode2session`；mock 模式根据 `mockKey` 派生稳定假 openid。前端 `app/src/store/index.js` 统一 `uni.login` → 后端换 openid。不要改回直接信任前端 openid。要求 openid 的支付走 `/api/auth/wechat/bind`。

---

## 三、调试手段

### 看数据库

```bash
sqlite3 server/data/water.db
.tables
SELECT id, order_no, status, refund_status, pay_amount FROM orders ORDER BY id DESC LIMIT 10;
```

没有 `sqlite3` 用 Node：

```bash
node -e "
const {DatabaseSync}=require('node:sqlite');
const db=new DatabaseSync('server/data/water.db');
console.log(db.prepare('SELECT id,status,refund_status FROM orders ORDER BY id DESC LIMIT 5').all());
"
```

### 接口调试

```bash
# 登录拿令牌（示例为管理员）
TOKEN=$(curl -s -X POST http://localhost:3100/api/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"phone":"13800000000","password":"admin123"}' \
  | node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>console.log(JSON.parse(d).data.token))")

curl -s http://localhost:3100/api/admin/dashboard -H "Authorization: Bearer $TOKEN"

# 手动触发订阅跑批（需要后台 subscriptions:write）
curl -s -X POST http://localhost:3100/api/jobs/run-subscriptions \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'

# 后台手动扫描超时未支付订单
curl -s -X POST http://localhost:3100/api/admin/orders/expire-now \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'
```

### 页面渲染检查

需要本机 Google Chrome，先用单独 user-data-dir 开一个调试实例（不要和日常 Chrome 抢 9222）：

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" \
  --headless=new --no-sandbox --disable-gpu --disable-dev-shm-usage \
  --remote-debugging-port=9333 --user-data-dir=/tmp/water-chrome about:blank &
export CDP_URL=http://localhost:9333

node scripts/shot.mjs http://localhost:3100/ /tmp/home.png 390 844 full
node scripts/diagnose-layout.mjs http://localhost:3100/ 390
node scripts/admin-shot.mjs http://localhost:3100 /tmp/dash.png /
node scripts/admin-shot.mjs http://localhost:3100 /tmp/orders.png /orders
```

> 已验证：390px H5 首页无横向溢出；后台看板、订单（含退款列）、审计页可真实加载。截图全页模式下 fixed 底栏出现在截图中部是 CDP 拼接的已知现象，不是布局错误。判断真实溢出看 `diagnose-layout.mjs` 的 body / viewport 宽度。

其他：

- Chrome 沙箱在受限环境中报 `sandbox initialization failed` 时用 `--no-sandbox`；日常 Chrome 若已占 9222，用 `CDP_URL` 指向新实例。
- `scripts/admin-shot.mjs` 会登录管理员并注入 `admin_token`、`admin_role`、`admin_user_id` 后再跳目标 hash。

---

## 四、改完之后的自检清单

- [ ] `npm test` 全绿（16 单元 + 54 基础 E2E + 58 扩展 E2E）
- [ ] 改过的接口同步更新 `docs/API.md`
- [ ] 改过的业务规则同步更新 `docs/ARCHITECTURE.md`
- [ ] 新增页面已加入 `app/src/pages.json`
- [ ] 金额仍是整数分；下单/库存仍是条件更新 + 事务
- [ ] 新增 `/api/admin/*` 路由有 `requirePermission`（不是只靠前端隐藏按钮）
- [ ] 新增后台写操作有审计日志
- [ ] 前端没有硬编码接口地址（走 `utils/request.js` / `admin/src/api.js`）；非 H5 地址走 `VITE_API_BASE`
- [ ] 小程序端没有直接用 `window`/`document`/`localStorage`（用 `uni.*`；H5 专用逻辑放 `#ifdef H5`）
- [ ] 没有把密钥、openid、验证码明文写入日志/仓库
- [ ] 改了 H5/MP 文案或页面后跑了对应构建（`npm run build:h5` / `npm run build:mp`）

---

## 五、上线前必须处理的事

完整清单和环境变量表见 [DEPLOYMENT.md](DEPLOYMENT.md)。摘录：

1. **改密钥**：`JWT_SECRET` 至少 32 位随机串；`NODE_ENV=production` 不配会拒绝启动
2. **接真实微信支付**：`PAYMENT_MODE=wechat` + 商户号/序列号/私钥/APIv3 密钥/HTTPS 回调（平台证书或公钥二选一）
3. **改登录方式**：`WX_LOGIN_MODE=wechat` + `WX_APPID`/`WX_APP_SECRET`；小程序 AppID 替换 `touristappid`
4. **接短信**：`SMS_MODE=webhook` + 网关；生产 `SMS_REQUIRE_CODE=1`
5. **域名与 HTTPS**：`app/.env` 的 `VITE_API_BASE` 改为正式 HTTPS；配置小程序 request 合法域名
6. **关掉演示账号或改密码**；不要在正式库跑 `seed --force`/`reset`
7. **数据持久化**：备份数据库与 `server/data/uploads`；容器挂载持久卷
8. **单实例限制**：当前 SQLite + 内存限流 + 内嵌调度器；多实例前迁移数据库/限流/锁
9. **真实小额联调**：支付回调 → 发货 → 退款回调全程各跑一遍
10. **日志监控**：当前只有 `console.error`，生产建议接结构化日志与告警；补上订单超时关单/退款失败监控

---

## 六、给 AI 助手的提示

- 根目录 `CLAUDE.md` 是项目指令，优先读；业务规则看 `docs/ARCHITECTURE.md`
- 不要为了「更规范」引入 TypeScript、ORM、UI 组件库或支付 SDK——当前是刻意用 Node 原生能力、零额外依赖
- 改完跑 `npm test`；只改后台样式也至少跑 `npm run build:admin`
- 数据库使用轻量的幂等字段迁移（`applyColumnMigrations`），不是完整迁移框架；改字段必须在那里补旧库兼容，不确定时可开发库 `npm run reset`（生产会丢数据）
- 不要绕过验签/金额校验把回调直接 `markPaid`；不要信任前端金额/角色/支付结果
