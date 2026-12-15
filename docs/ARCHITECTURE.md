# 架构与业务规则

## 一、整体架构

```
┌──────────────┐ ┌──────────────┐ ┌──────────────┐ ┌──────────────┐
│   手机 App    │ │  微信小程序   │ │  公众号 H5    │ │    网页端     │
│  (APP-PLUS)  │ │  (MP-WEIXIN) │ │    (H5)      │ │  (H5/浏览器)  │
└──────┬───────┘ └──────┬───────┘ └──────┬───────┘ └──────┬───────┘
       └────────────────┴────────┬───────┴────────────────┘
                       │ 同一套 uni-app 源码
                 ┌─────▼─────────────────────┐
                 │   Node.js + Express API   │
                 │  /api/*（前台）            │
                 │  /api/admin/*（后台）      │
                 │  /api/payments/wechat/*    │
                 └─────┬──────────────┬──────┘
                       │              │
              ┌────────▼───────┐ ┌────▼──────────────┐
              │  SQLite 数据库  │ │  定时任务          │
              │  node:sqlite   │ │ 订阅跑批（每小时）  │
              │  WAL 模式      │ │ 超时关单（每分钟）  │
              └────────────────┘ └───────────────────┘
                       ▲
              ┌────────┴─────────┐
              │  Vue3 运营后台    │  /admin
              └──────────────────┘
```

**多端策略**：手机 App、小程序、H5、网页共用 `app/src` 下一套 Vue 3 源码，靠 uni-app 条件编译处理差异。非 H5 端接口根地址由 `VITE_API_BASE` 注入；H5 默认同源走空地址。

**后台为什么独立**：运营后台是纯桌面 Web 场景（宽屏表格、批量操作），用 uni-app 反而受限，因此单独用 Vue 3 + Vite 构建，产物由后端挂在 `/admin`。

**外部依赖**：生产接微信支付 APIv3（Node 原生 `fetch` + `crypto` 签名，不引 SDK）、微信登录 `jscode2session` 和短信 webhook。开发默认 mock 模式，无外部依赖即可演示全流程。

---

## 二、数据模型

```
users ──┬─< addresses ──< subscriptions >── products ──< categories
        ├─< cart_items >── products
        ├─< orders ──< order_items >── products
        ├─< subscriptions ──< orders（订阅生成的订单）
        │                    └──< stock_logs
        ├─< verification_codes（短信验证码摘要，按手机号）
        └─< admin_audit_logs（后台写操作留痕，actor 可为空）
```

| 表 | 职责 | 关键设计 |
| --- | --- | --- |
| `users` | 用户与后台人员 | `role`：`customer`/`admin`/`operator`/`viewer`；`channel` 注册来源；`openid` 微信身份（唯一，可选）；`token_version` 改密后使旧令牌失效 |
| `categories` | 商品分类 | `slug` 稳定标识 |
| `products` | 商品 | 金额单位分；`subscribable` 能否订阅；`status` 软下架 |
| `addresses` | 收货地址 | `is_default`；被进行中/已暂停订阅引用时禁止删除 |
| `cart_items` | 购物车 | `UNIQUE(user_id, product_id)` |
| `orders` | 订单主表 | 收货快照；`order_type` 普通/订阅；支付渠道 `paid_via`（mock/wechat）、`transaction_id`（唯一）；`expire_at` 支付截止；`cancel_reason`；退款 `refund_status`/`refund_amount`/`refund_reason`/`refund_reject_reason`/`refund_id`/`refund_requested_at`/`refunded_at` |
| `order_items` | 订单明细 | 存 `product_name`/`price`/`spec`/`cover_image` **快照**，商品改价不影响历史 |
| `subscriptions` | 订阅计划 | `cycle` + `next_run_date`；`delivered_count` |
| `stock_logs` | 库存流水 | 创建订单扣减、取消/退款回补、后台调整、新建期初库存 |
| `job_runs` | 订阅跑批幂等 | `UNIQUE(job_name, run_date)` |
| `verification_codes` | 短信验证码 | 只存 HMAC-SHA256 摘要（不存明文）；毫秒过期时间、尝试次数、消费时间 |
| `admin_audit_logs` | 后台操作审计 | 操作人/角色、action、target、JSON detail、IP、时间 |

**为什么金额用分**：JavaScript 浮点做 `0.1 + 0.2` 会得到 `0.30000000000000004`；全链路整数分，只在展示层转元。

**数据库迁移**：`schema.sql` 只负责新建；已有数据库由 `db/index.js:applyColumnMigrations` 幂等补列、回填旧待支付订单 `expire_at`、补唯一索引。旧 water.db 可直接升级；升级前备份。

**事务嵌套**：顶层事务用 `BEGIN IMMEDIATE`；内层事务用 `SAVEPOINT`，成功 `RELEASE`、失败 `ROLLBACK TO` 后抛出。这样像订阅跑批「单条失败被 catch 后继续外层事务」的场景，也不会把失败子操作的部分写入带进最终提交。

---

## 三、核心流程

### 3.1 下单（`services/order.js: createOrder`）

单个事务内完成，任何一步失败整体回滚：

1. 校验地址归属当前用户
2. 合并同商品行，校验数量 1-999、商品在售、库存充足
3. 计算商品合计 → 配送费 → 实付；写入 `expire_at = now + orderExpireMinutes`
4. 写 `orders`（收货信息快照）+ `order_items`（商品快照）
5. **条件扣减库存**并写 `stock_logs`

```sql
UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?
```

检查 `changes === 0`，并发下不会超卖；若中途某商品失败，整个订单事务回滚。订单号是时间戳 + 随机数，生成后查重重试。

**购物车结算的原子性**：读取购物车、校验所有条目有效、创建订单、清空购物车在同一事务内（路由层包 `transaction`，内层 `createOrder` 复用事务）。购物车存在已下架/库存不足条目时直接拒绝，不再静默跳过。

### 3.2 支付（`services/payment.js`）

- **mock 模式**：`POST /api/orders/:id/pay` 直接把 `pending → paid`，写 `paid_via=mock`；仅 `PAYMENT_MODE=mock` 可用。重复调用返回 `alreadyPaid:true`，不改库存。
- **微信支付 APIv3**：`POST /api/orders/:id/payment` 按端类型调用统一下单：
  - 小程序：`/v3/pay/transactions/jsapi`（需要用户 openid；返回 JSAPI `payParams`）
  - App：`/v3/pay/transactions/app`（返回 APP 调起参数）
  - H5：`/v3/pay/transactions/h5`（返回 `h5Url`）
  - 请求头签名 `WECHATPAY2-SHA256-RSA2048`，使用商户私钥；`time_expire` 取订单 `expire_at`。
- **支付回调** `POST /api/payments/wechat/notify`：
  1. 取 `Wechatpay-Signature/Timestamp/Nonce/Serial`，5 分钟时间窗
  2. 按 serial 找平台证书/微信支付公钥验签（未配置时自动拉 `/v3/certificates` 解密缓存）
  3. AES-256-GCM 解密 `resource`（APIv3 密钥）
  4. 核对 `mchid`、`appid`、`out_trade_no`、`amount.total`、币种
  5. 仅 `pending` 可迁移为 `paid`，写 `transaction_id`、`paid_via=wechat`；交易号唯一索引防重复；重复回调幂等 ack
- **迟到支付**：若订单已 `cancelled`（通常超时关单）又收到微信成功支付，不恢复订单/不重复扣库存，而是记录交易号与 `paid_at`、进入退款流程；支付结算只负责把状态落到 `processing` 并返回 `needAutoRefund`，回调路由随后调 `autoRefundLateOrder()` 发起微信退款。若进程在发起前中断，支付回调重试时因 `processing` 且无 `refund_id` 会重新发起；已返回 SUCCESS 则直接落账 `refunded`。管理员还可用 `retry` 补偿网络/回调异常。
- 前端支付结果不能作为入账依据；前端调用 `requestPayment` 后轮询订单直到变为非 `pending`。
- `assertRuntimeConfig` 在生产禁止 mock；微信凭证不全启动失败，不静默降级。

### 3.3 取消、超时关单与退款（`services/order.js`, `services/refund.js`）

**取消** `cancelOrder`：

- `pending`：可取消，`cancelled` + 回补库存 + 写 `stock_logs`。
- `paid` 仅 mock 支付订单可直接取消（同时视为 `refunded`）；微信支付订单返回 `REFUND_REQUIRED`，必须走退款审核。
- `shipped`/`completed`：不能直接取消，只能申请退款。
- 已取消重复调用幂等，不回补第二次库存。

**超时关单** `expirePendingOrders`：

- 选择 `status='pending' AND COALESCE(expire_at, datetime(created_at, ...)) <= datetime('now')`，逐单事务处理，单条失败不影响其他。
- `restoreOrderStock` 回补库存并记 `order_cancelled` 流水；`cancel_reason='支付超时自动取消'`。
- 调度器启动即扫一次，之后每 `ORDER_EXPIRY_SCAN_SECONDS` 扫描；后台手动补偿 `POST /api/admin/orders/expire-now`。
- 状态条件/事务保证不重复回补；如果结算接口发现订单已过期，会先关单再返回 409 `ORDER_EXPIRED`，mock `/pay` 同样处理。

**退款状态机**：

```
paid/shipped/completed ──用户申请──> requested
       requested ──管理员驳回──> rejected（可再次申请）
       requested/failed ──管理员同意──>
           ├─ mock：立即 refunded（订单 cancelled + 回补库存一次）
           └─ wechat：processing ──退款回调 SUCCESS──> refunded
                                      ├─ PROCESSING 保持
                                      ├─ CLOSED/ABNORMAL ──> failed（管理员 retry）
                                      └─ 超时/回调丢失：管理员 retry 用同一 out_refund_no 幂等重试
       requested ──用户撤回──> ''（恢复可申请）
```

规则：

- 整单退款（`refund_amount = pay_amount`），不支持部分退款。退款渠道只看 `order.paid_via`：`wechat` 已付订单即使当前 `PAYMENT_MODE=mock` 也必须走微信退款/拒绝配置错误，绝不能降级成假退款。
- 用户申请、撤回只能操作本人订单；管理员同意/驳回需要 `orders:write`。
- 退款完成 `finalizeRefund`：如果订单还没取消则回补一次库存并置 `cancelled`；**已因超时关闭的订单库存已经回补过，不再二次回补**。字段更新幂等。
- 驳回不改订单状态、不回补库存。
- 有 `requested`/`processing`/`failed` 退款状态的已支付订单禁止发货。
- 微信退款调 `/v3/refund/domestic/refunds`，通知走 `/api/payments/wechat/refund-notify`；接口返回 SUCCESS 可立即 `finalizeRefund`，返回 PROCESSING 等回调，返回 CLOSED/ABNORMAL 置 `failed`。管理员可用 `POST /api/admin/orders/:id/refund/retry` 补偿，固定 `out_refund_no=R{orderNo}` 由微信幂等，回调/接口任何顺序到达都不会把已 refunded 降级。

### 3.4 订阅配送

订阅不是「自动扣款」，而是**按周期自动生成待支付订单**：

```
创建订阅 → next_run_date = max(startDate, 今天)
    ↓
每日跑批：查 next_run_date <= 今天 且 status = 'active'
    ↓
逐条 generateOrderForSubscription()
    ├─ 生成待支付订单（扣库存）
    ├─ next_run_date += cycle 天数
    └─ delivered_count += 1
    ↓
用户在自己账户里支付该期订单
```

设计取舍：

- **不预扣款**：用户每次看到订单再付，避免「钱被默默划走」的信任问题。代价是可能堆积未付订单，订单超时任务会关闭超时未付单并回补库存。
- **恢复时顺延**：暂停期间 `next_run_date` 过期，恢复时若 `< 今天` 顺延到 `今天 + 周期`，避免一次性补发多期。
- **跑批幂等**：`job_runs` 唯一索引保证同一天只执行一次，服务重启不重复生成；`runDailyJob` 把记录与跑批包在同一事务。手动 `/api/jobs/run-subscriptions` 需要后台 `subscriptions:write` 权限并写审计；到期日期推进后重复调用也不会重复生成。
- **单条失败不影响其他**：跑批逐条 try/catch，库存不足只记入 `failed`/`failedDetails`，其余照常。
- `POST /api/subscriptions/:id/deliver-now` 仅 `active` 可调用，立即生成一期订单并推进下次日期；`/pause`、`/cancel` 幂等。

### 3.5 认证与权限

**密码与令牌**：scrypt 加盐哈希 + `timingSafeEqual`；自签 HS256 令牌含 `uid`、`role`、`tv`（token_version）、`iat`、`exp`。每次鉴权从数据库重新读取用户与角色；`tv` 与用户当前 `token_version` 不一致（改密/重置密码后递增）即 401。

**短信验证码**（`services/sms.js`）：

- 用途：`register` / `login` / `reset_password`；注册是否强制由 `SMS_REQUIRE_CODE`（默认开发 false、生产 true）。
- 只存 HMAC 摘要；5 分钟过期、5 次错误作废、成功一次性消费。
- 频控：同手机号 60 秒一条、每日 10 条；另有接口级 IP 与手机号两层独立限流桶。
- 发送渠道：mock（非生产可返回 debugCode）或 webhook（POST 验证码给短信网关，HMAC 签名）。

**微信登录**：

- `WX_LOGIN_MODE=mock`：非生产用 `mockKey` 派生稳定假 openid（不传则用 code）；真实模式用 code 调微信 `jscode2session`。
- 首次微信登录自动创建用户（占位 199 手机号）；用户接口不返回 openid。
- `/api/auth/wechat/bind` 允许已登录用户绑定微信，供小程序 JSAPI 支付使用。

**三层鉴权中间件**：

| 中间件 | 行为 | 用在哪 |
| --- | --- | --- |
| `optionalAuth` | 有令牌就解析，没有也放行 | 游客可浏览接口 |
| `requireAuth` | 必须登录，账号停用 403，token_version 校验 | 购物车、订单、地址、订阅 |
| `requireStaff` | 角色为 admin/operator/viewer | 全部 `/api/admin/*`、订阅跑批 |
| `requirePermission(perm)` | 按权限矩阵校验具体操作 | 后台各路由 |

**角色矩阵**（`lib/permissions.js`，后端为准）：

- `admin`：`*` 全部
- `operator`：看板读、商品读/写、订单读/写（发货/退款）、订阅读/写、图片上传
- `viewer`：看板、商品、订单、订阅、用户、审计只读

管理员可通过 `/api/admin/users/:id/role` 调角色；不能改自己的角色/停用自己，不能移除最后一个启用中管理员。改角色立即生效（中间件每次查 DB）。后台写操作全部写 `admin_audit_logs`。

**限流**：`middleware/rate-limit.js` 内存桶。全 API 每 IP 每分钟 600 次（微信支付回调豁免，避免批量通知被误限）；登录/验证码登录/重置密码按账号手机号 15 分钟 20 次 + IP 15 分钟 120 次；注册按手机号 15 分钟 10 次 + IP 60 次；发码按手机号 10 分钟 10 次 + IP 30 次。响应带 `X-RateLimit-*`，429 带 `Retry-After`。仅适合单进程，多实例需 Redis。代理部署要设 `TRUST_PROXY`，否则 `req.ip` 都是代理地址。

### 3.6 图片上传

`POST /api/admin/uploads/image` 接收 JSON data URL/base64，校验 MIME 白名单（PNG/JPEG/GIF/WebP）与文件魔数，限制大小，随机文件名写入 `server/data/uploads/`，返回 `/uploads/...` 路径。拒绝 SVG（避免脚本注入），不使用用户提供的文件名防止路径穿越。上传成功写审计。后台商品表单可直接选文件上传，也保留手填路径。

---

## 四、多端差异处理

| 能力 | H5 / 网页 | 小程序 | App |
| --- | --- | --- | --- |
| 接口地址 | 同源空串，或 `VITE_API_BASE` | `VITE_API_BASE`（未配回退 localhost） | 同小程序 |
| 登录方式 | 手机号密码/验证码、找回密码 | 同上 + 微信一键登录/绑定 | 手机号密码/验证码、找回密码 |
| 支付 | mock；真实模式微信 H5 跳转 | mock；微信 JSAPI `uni.requestPayment` | mock；微信 APP `uni.requestPayment(orderInfo)` |
| 渠道标记 | `h5` | `miniprogram` | `app` |
| 存储 | `uni.setStorageSync` 统一封装 | 同左 | 同左 |

条件编译写法：

```js
// #ifdef MP-WEIXIN
return 'miniprogram';
// #endif
// #ifdef H5
return 'h5';
// #endif
```

非 H5 的 `VITE_API_BASE` 在 `app/.env` 配（参考 `app/.env.example`）；H5 和后台由后端同源托管，不走跨域。

---

## 五、目录职责边界

| 位置 | 放什么 | 不要放什么 |
| --- | --- | --- |
| `server/src/routes/` | 参数解析、调 service、拼响应 | 复杂业务逻辑、SQL 事务 |
| `server/src/services/` | 跨路由复用业务规则：order、subscription、scheduler、payment、wechat-pay、refund、sms | HTTP 响应拼装 |
| `server/src/lib/` | 无状态工具：auth、http、permissions、audit | 数据库访问（audit 是薄写封装） |
| `server/src/middleware/` | auth、permission、rate-limit、error | 业务规则 |
| `app/src/pages/` | 页面与交互 | 接口地址硬编码（走 `utils/request.js`） |
| `app/src/store/` | 登录态、购物车角标、微信登录流程 | 业务数据缓存 |
| `admin/src/views/` | 后台页面 | 权限判断唯一来源（后端为准，前端只做显隐） |

---

## 六、扩展时的注意事项

**加一个新订单状态**（例如「退款中」）：要同步改后端状态机、用户端 `utils/format.js` 的 `STATUS_TEXT`/`STATUS_COLOR`、后端 `routes/orders.js` 的 `STATUS_TEXT`/`STATUS_DESC`、后台 `views/Orders.vue` 的状态映射；退款相关还有 `REFUND_TEXT`/`REFUND_CLASS`。漏一处会显示为空/错色。当前退款用独立 `refundStatus` 扩展，不再新增订单状态。

**加一个新后台动作**：路由加 `requirePermission('...')` → 成功后调 `writeAudit(req, 'domain.action', {targetType,targetId,detail})` → 在 `permissions.js` 的角色矩阵加权限 → 后台 `Audit.vue` 的 actions 增加中文标签 → 更新 API 文档。

**改配送费规则**：`services/order.js` 顶部 `FREE_SHIPPING_THRESHOLD` / `SHIPPING_FEE` 是唯一来源；结算预览（`POST /api/orders/preview` 和 GET）已由服务端计算，前端不再写死 7900/800。页面只读接口返回的 `freeShippingThreshold`。

**加商品字段**：`schema.sql` 加列 → 迁移（若旧库）→ `routes/catalog.js` 的 `serializeProduct` → 后台 `serializeAdminProduct` 与 `pickProductPayload` → 前端页面展示 → API.md。四处要同步。

**支付回调/退款逻辑**：不要在路由里直接改订单状态；统一走 `markPaid`/`markPaidByOrderNo`/`finalizeRefund`，所有状态变更在事务内并做幂等。任何新增回调都要先验签、核对金额/商户后再动数据库。新旧字段不要信任前端传来的价格/金额，一律从订单读取。

**数据库或部署**：SQLite 单实例；后端内嵌调度器，同一 DB 不要跑多个无锁实例。环境变量与上线步骤见 [DEPLOYMENT.md](DEPLOYMENT.md)。
