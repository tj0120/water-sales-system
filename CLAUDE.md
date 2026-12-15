# 清泉功能水 · 互联网销售系统

功能水（电解质水、碱性水、气泡水、功能茶饮、礼盒）线上销售系统。
一套代码同时支持 **手机 App、微信小程序、公众号 H5、网页端**，后端用 Node.js。

核心业务是「零售 + 定期订阅配送」：用户既可单次下单，也可设置每周/每两周/每月自动送水，系统按周期自动生成订单，用户可随时暂停、恢复、取消。

---

## 技术栈

| 层次 | 技术 | 说明 |
| --- | --- | --- |
| 后端 | Node.js 22 + Express 4 | ESM 模块，无 TypeScript |
| 数据库 | `node:sqlite`（Node 内置） | 零外部依赖，数据文件在 `server/data/water.db` |
| 认证 | 自签 HS256 Token + scrypt 密码哈希 | 未引入 jsonwebtoken，逻辑在 `server/src/lib/auth.js` |
| 多端前端 | uni-app 3（Vue 3） | 一套代码编译 App / 小程序 / H5 |
| 管理后台 | Vue 3 + Vue Router + Vite | 纯手写组件，未使用 UI 组件库 |
| 图标素材 | 纯 SVG（脚本生成） | `scripts/gen-assets.mjs` |

---

## 目录结构

```
water/
├── CLAUDE.md                 # 本文件，Claude Code 工作指令
├── package.json              # 根级统一启动脚本（npm start / dev / test）
├── README.md                 # 面向人的快速上手
├── .env.example              # 环境变量模板（真实支付/登录/短信）
├── docs/
│   ├── API.md                # 完整接口文档
│   ├── ARCHITECTURE.md       # 架构与业务规则说明
│   ├── DEVELOPMENT.md        # 二次开发指南
│   └── DEPLOYMENT.md         # 环境变量、微信支付/登录/短信接入与上线清单
├── server/                   # 后端服务
│   ├── src/
│   │   ├── server.js         # 入口：挂载路由与静态资源
│   │   ├── config.js         # 端口、密钥、支付模式
│   │   ├── db/
│   │   │   ├── index.js      # 连接、迁移、嵌套事务封装
│   │   │   ├── schema.sql    # 全部表结构
│   │   │   └── seed.js       # 演示数据
│   │   ├── lib/              # auth.js、http.js、permissions.js、audit.js
│   │   ├── middleware/       # auth.js、permission.js、rate-limit.js、error.js
│   │   ├── routes/           # catalog / auth / addresses / cart / orders / subscriptions / admin / payments
│   │   └── services/         # order.js、subscription.js、scheduler.js、payment.js、wechat-pay.js、refund.js、sms.js
│   ├── test/                 # node:test 单元测试（支付签名/解密、超时关单、退款幂等）
│   └── data/water.db         # SQLite 数据文件（已 gitignore）
├── app/                      # uni-app 多端前端
│   ├── src/
│   │   ├── pages.json        # 页面路由与 tabBar
│   │   ├── manifest.json     # 多端打包配置
│   │   ├── App.vue           # 全局样式变量
│   │   ├── pages/            # 15 个页面
│   │   ├── utils/            # request.js（接口层）、format.js
│   │   └── store/            # 轻量全局状态
│   └── dist/build/           # 编译产物（mp-weixin / h5）
├── admin/                    # 运营管理后台
│   └── src/
│       ├── api.js            # 后台接口封装
│       └── views/            # 看板 / 商品 / 订单 / 订阅 / 用户 / 操作审计
├── assets/                   # SVG 商品图与横幅
└── scripts/                  # 素材生成、冒烟测试、页面截图与布局诊断
```

---

## 启动与验证

```bash
# 1. 安装依赖（首次）
npm run install:all

# 2. 初始化演示数据（含 10 个商品、管理员/运营/只读审计/样例顾客）
npm run seed

# 3. 启动后端（同时托管管理后台）
npm start
#   API      http://localhost:3100/api
#   后台      http://localhost:3100/admin
#   前台商城  http://localhost:3100/  （H5 构建产物存在时自动托管）

# 4. 另开终端启动多端前端开发服务
npm run dev:app        # H5，默认 http://localhost:5173
npm run build:mp       # 编译微信小程序到 app/dist/build/mp-weixin

# 5. 验证：单元 + 端到端（E2E 需后端已启动）
npm run test:unit      # 16 项，不需要服务
npm test
```

**演示账号**

| 角色 | 手机号 | 密码 | 用途 |
| --- | --- | --- | --- |
| 管理员 | 13800000000 | admin123 | 登录 `/admin` 运营后台 |
| 运营 | 13700000000 | operator123 | 看板/商品/订单/订阅/上传，不能改用户与看审计 |
| 只读审计 | 13600000000 | viewer123 | 看板、订单、商品、用户、审计只读 |
| 顾客 | 13900000000 | 123456 | 前台商城下单、订阅 |

---

## 代码约定（修改代码前必读）

1. **金额一律用「分」存储和传输**，整数。只有展示层用 `formatMoney` / `yuan` 转成元。新增字段不要用浮点。
2. **所有数据库写操作走 `transaction()`**（`server/src/db/index.js`）。它支持嵌套：内层事务复用外层，不会重复 `BEGIN`。
3. **库存扣减必须用条件更新**：`UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?`，再检查 `changes === 0` 判定是否抢占失败。不要先查后改，会有并发超卖。
4. **订单必须存商品快照**（`order_items` 里存 `product_name`、`price`、`spec`），商品改价不影响历史订单。
5. **下单、支付、取消都要幂等**：重复支付返回 `alreadyPaid: true`，取消已取消的订单返回 `alreadyCancelled: true`，不重复回补库存。
6. **接口统一响应结构**：成功 `{ success: true, data }`，失败 `{ success: false, error: { code, message } }`。新增接口复用 `ok()` 与 `ApiError`。
7. **权限与后台鉴权**：`optionalAuth`（游客可浏览）、`requireAuth`（用户操作）。后台路由统一 `router.use(requireStaff)`，每个路由再加 `requirePermission('xxx')`；角色矩阵在 `lib/permissions.js`，前端 `admin/src/permissions.js` 只做显隐。后台写操作成功要 `writeAudit(req, action, {...})`。禁止只靠前端隐藏按钮。
8. **小程序端不能用 `window`/`document`/`localStorage`**，统一用 `uni.*`。条件编译用 `// #ifdef MP-WEIXIN`、`// #ifdef H5`、`// #ifdef APP-PLUS`。
9. **后台前端与管理端接口路径**固定 `/api/admin/*`，前台接口不带 `admin` 前缀，改动时两边要同步。
10. **支付/退款状态只能走 service**：微信回调必须先验签、解密、核对商户/AppID/金额，再调用 `markPaidByOrderNo` / `settleWechatRefund`；不要直接改 `orders.status`。重复回调必须幂等，退款回补库存不能二次。
11. **验证码/密码安全**：只存验证码 HMAC 摘要；不要信任前端 openid；改密或重置密码递增 `token_version` 使旧令牌失效。真实支付/微信登录/短信生产配置未齐全时启动会失败，禁止静默降级。

---

## 订阅配送机制（最容易改错的部分）

- 订阅表存 `cycle`（`weekly`/`biweekly`/`monthly`）和 `next_run_date`（下次生成订单的日期，`YYYY-MM-DD`）。
- `services/subscription.js` 的 `generateOrderForSubscription()` 生成一张**待支付**订单，然后把 `next_run_date` 推进一个周期，并让 `delivered_count + 1`。
- `services/scheduler.js` 每日跑批：查 `next_run_date <= 今天` 且 `status = 'active'` 的订阅，逐条生成订单。用 `job_runs` 表唯一索引做幂等，重启不会重复生成。
- **订阅不预扣款**：每次生成订单后用户自行支付，因此「订阅」不是自动续费，产品文案也不要说成自动扣款。
- 恢复暂停的订阅时，若 `next_run_date` 已过期，要顺延到未来，避免一次性补发多期订单。

---

## 已实现能力与当前边界

**已完成**

- 微信支付 APIv3（JSAPI 小程序 / APP / H5 统一下单），支付回调验签 + AES-256-GCM 解密 + 金额/商户/AppID 核对 + 幂等入账；迟到支付自动退款
- 退款状态机（用户申请/撤回 → 管理员同意/驳回 → mock 即时退款 / 微信退款回调）；库存只回补一次
- 待支付订单超时自动关闭（启动即扫 + 每分钟），后台手动补偿接口
- 短信验证码（注册/登录/重置密码）、频控/一次性/尝试次数，mock 与 webhook 网关模式；重置密码使旧令牌失效
- 微信登录由后端用 code 换 openid，前端可绑定微信用于 JSAPI 支付；mock 模式仅本地
- 后台 RBAC：admin / operator / viewer，路由级权限矩阵 + 操作审计日志
- 图片上传（PNG/JPEG/GIF/WebP，魔数校验，落盘 `/uploads`）并接入商品表单
- 登录/注册/发码限流、订单状态/金额/权限服务端校验、购物车结算原子事务

**仍需注意的边界**

1. 默认开发环境是 mock 支付/登录/短信；生产必须在 `.env` 配真实凭证（见 `docs/DEPLOYMENT.md`），否则 `NODE_ENV=production` 拒绝启动。
2. 未对接真实短信/微信支付/登录沙箱联调：签名、解密、金额校验、幂等已用单元测试 fake fetch 覆盖；上线仍需真实商户/小程序凭证各走一遍。
3. 退款仅整单退款；无部分退款、换货、物流轨迹、发票、优惠券/积分。
4. 当前是 SQLite + 内存限流 + 单进程调度器，不能直接多实例；要迁移数据库/共享限流/分布式锁。
5. 小程序真实 AppID 与域名配置未做：`manifest.json` 仍是 `touristappid`，`app/.env` 需配 `VITE_API_BASE` 正式 HTTPS；小程序后台需配 request 合法域名。
6. 公众号 H5 OAuth 登录未接；H5 以密码/验证码为主。
7. 没有真实高并发压测；条件更新/事务与库存回补幂等已有单元测试覆盖。

---

## 修改代码时的要求

- 改接口时**同步更新 `docs/API.md`**，这是唯一的接口契约来源。
- 改业务规则（尤其是库存、金额、订阅周期）时**同步更新 `docs/ARCHITECTURE.md`** 对应章节。
- 新增页面要同时改 `app/src/pages.json`，否则小程序端不会编译进去。
- 改完跑 `npm test`（16 项单元 + 112 项端到端检查），全绿再交付。只改后台样式也要跑 `npm run build:admin`；改 H5 文案/页面后跑 `npm run build:h5`（会发布到 `server/public`）。
- 数据库结构变更写在 `schema.sql` 并保持 `CREATE TABLE IF NOT EXISTS` 幂等；**给已有表加列还要写进 `db/index.js` 的 `COLUMN_MIGRATIONS`**，否则旧 `water.db` 不会自动升级。改完要重启后端验证旧库可升级。

---

## 常用调试

```bash
# 重置数据库（清空后重新灌演示数据）
npm run reset

# 手动触发订阅跑批（需管理员/运营令牌；也可在后台「订阅管理」点按钮）
curl -X POST http://localhost:3100/api/jobs/run-subscriptions \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'

# 手动补偿扫描超时未支付订单
curl -X POST http://localhost:3100/api/admin/orders/expire-now \
  -H "Authorization: Bearer $TOKEN" -H 'Content-Type: application/json' -d '{}'

# 页面渲染检查（先启动 Chrome 远程调试，并设置 CDP_URL；默认 9222，可用独立实例 9333）
CDP_URL=http://localhost:9333 node scripts/diagnose-layout.mjs http://localhost:3100/ 390
CDP_URL=http://localhost:9333 node scripts/shot.mjs http://localhost:3100/ /tmp/home.png 390 844 full
CDP_URL=http://localhost:9333 node scripts/admin-shot.mjs http://localhost:3100 /tmp/dash.png /
```

完整部署与接入说明：[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)。
