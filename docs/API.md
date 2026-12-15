# 接口文档

Base URL：`http://localhost:3100`
所有接口前缀 `/api`，请求与响应均为 JSON。

## 通用约定

**成功响应**

```json
{ "success": true, "data": { } }
```

**失败响应**

```json
{ "success": false, "error": { "code": "BAD_REQUEST", "message": "错误说明" } }
```

**错误码**

| code | HTTP | 含义 |
| --- | --- | --- |
| `BAD_REQUEST` | 400 | 参数不合法 |
| `UNAUTHORIZED` | 401 | 未登录或令牌失效 |
| `FORBIDDEN` | 403 | 权限不足（如非管理员访问后台） |
| `NOT_FOUND` | 404 | 资源不存在 |
| `CONFLICT` | 409 | 冲突（手机号已注册、订阅状态不允许该操作） |
| `RATE_LIMITED` | 429 | 请求过于频繁，响应头带 `Retry-After` |
| `PAYMENT_MODE_NOT_MOCK` | 409 | 真实支付模式下调用模拟支付 `/pay` |
| `ORDER_EXPIRED` | 409 | 待支付订单已超时关闭 |
| `REFUND_REQUIRED` | 409 | 微信支付订单不能直接取消，应申请退款 |
| `WECHAT_OPENID_REQUIRED` | 409 | 小程序用户尚未绑定微信 openid，前端先调用绑定接口 |
| `INTERNAL_ERROR` | 500 | 服务器异常 |

**认证**

除标注「游客可访问」的接口外，都需要在请求头带令牌：

```
Authorization: Bearer <token>
```

**金额单位**：所有金额字段单位为**分**（整数）。`6900` 表示 69.00 元。

**分页参数**：`page`（默认 1）、`pageSize`（默认 20，最大 100）。分页响应含 `total`、`page`、`pageSize`、`hasMore`。

---

## 一、基础

### GET /api/health
服务健康检查。游客可访问。

```json
{ "success": true, "data": { "status": "up", "time": "2026-12-07T05:05:07.725Z", "paymentMode": "mock", "wechatLoginMode": "mock", "smsMode": "mock", "orderExpireMinutes": 30 } }
```

### POST /api/jobs/run-subscriptions
手动补偿订阅跑批，为到期订阅生成待支付订单。**需要后台工作人员登录且具备 `subscriptions:write`**（管理员/运营），普通用户 403、未登录 401。每次调用会写入操作审计。

请求体（可选）：`{ "date": "2026-12-07" }`，不传则用今天。
响应：`{ "date": "2026-12-07", "total": 3, "created": 2, "failed": 1, "failedDetails": [{ "subscriptionId": 3, "reason": "库存不足" }] }`。`failed` 是数量，`failedDetails` 是失败明细；`date` 必须是有效的 `YYYY-MM-DD`。

---

## 二、商品与分类（游客可访问）

### GET /api/home
首页聚合数据。

```json
{
  "categories": [{ "id": 1, "name": "电解质补水", "slug": "electrolyte", "icon": "⚡" }],
  "banners": [{ "id": 1, "title": "订阅送水到家", "subtitle": "...", "image": "/static/banner-subscribe.svg", "link": "/pages/subscription/plans" }],
  "hotProducts": [ /* 商品对象，见下 */ ],
  "subscriptionPlans": [ /* 支持订阅的商品 */ ]
}
```

### GET /api/categories
分类列表，含在售商品数。

```json
[{ "id": 1, "name": "电解质补水", "slug": "electrolyte", "icon": "⚡", "productCount": 2 }]
```

### GET /api/products
商品列表。只返回 `status = 'on'` 的商品。

查询参数：`categoryId`、`keyword`（匹配名称/副标题/标签）、`subscribable=1`、`sort`（`default`｜`sales_desc`｜`price_asc`｜`price_desc`｜`newest`）、`page`、`pageSize`。

```json
{
  "list": [{
    "id": 1,
    "categoryId": 1,
    "categoryName": "电解质补水",
    "name": "电解质运动水 550ml×24瓶",
    "subtitle": "运动后快速补水，0 糖 0 卡",
    "description": "...",
    "tags": ["0糖0卡", "电解质"],
    "spec": "550ml×24瓶/箱",
    "coverImage": "/static/product-electrolyte.svg",
    "images": ["/static/product-electrolyte.svg"],
    "price": 6900,
    "originPrice": 8900,
    "stock": 318,
    "subscribable": true,
    "status": "on",
    "sortOrder": 1
  }],
  "total": 10, "page": 1, "pageSize": 10, "hasMore": false
}
```

### GET /api/products/:id
商品详情，结构同上（单个对象）。不存在返回 404。

---

## 三、认证

### POST /api/auth/register
注册。游客可访问。

请求体：`{ "phone": "13900000000", "password": "123456", "nickname": "选填", "channel": "h5", "code": "短信验证码（按部署配置要求）" }`

- `phone` 必须为 11 位大陆手机号；`password` 6-32 位；`channel` 取 `app`｜`miniprogram`｜`h5`｜`web`。
- 手机号已注册返回 409。
- `SMS_REQUIRE_CODE=1`（或生产环境默认）时，必须先用 `send-code`（`purpose=register`）拿到验证码并传入 `code`；验证码一次性消费。
- 不再接受前端传 `openid`；小程序微信身份由 `/api/auth/wechat` 的 `code` 换取。

响应：`{ "token": "...", "user": { "id": 1, "phone": "...", "nickname": "...", "role": "customer", "channel": "h5" } }`

### POST /api/auth/login
登录。游客可访问。请求体 `{ "phone", "password" }`。
账号密码错误统一返回 401「手机号或密码不正确」（不暴露手机号是否存在）。被停用账号返回 403。
同一手机号 15 分钟内最多 20 次尝试、同一 IP 120 次（两层独立桶），超出返回 429 `RATE_LIMITED` 并带 `Retry-After`。

### POST /api/auth/send-code
发送短信验证码。游客可访问。请求体 `{ "phone", "purpose": "register" | "login" | "reset_password" }`。

- 成功：`{ "sent": true, "expiresInSeconds": 300, "resendAfterSeconds": 60, "debugCode": "仅在开发 mock 模式返回" }`
- 同手机号 `SMS_RESEND_SECONDS`（默认 60 秒）内再次发送：429 `SMS_RATE_LIMITED`，响应头含 `Retry-After`；每日超过 `SMS_DAILY_LIMIT`（默认 10 条）：429 `SMS_DAILY_LIMITED`。
- 后端只存验证码 HMAC 摘要；5 分钟过期、5 次错误后作废、成功后一次性消费。
- 生产 `SMS_MODE=webhook` 不返回 `debugCode`，由网关发真实短信。

### POST /api/auth/login-code
手机号 + 短信验证码登录。游客可访问。先发送 `purpose=login` 的验证码；请求体 `{ "phone", "code" }`，校验通过消费验证码并返回与登录相同的 `{ token, user }`。

### POST /api/auth/reset-password
忘记密码。游客可访问。请求体 `{ "phone", "code", "newPassword" }`，验证码用途必须是 `reset_password`。成功返回 `{ "updated": true }`，并使该用户此前签发的所有令牌立即失效（`token_version` 递增），需重新登录。

### POST /api/auth/wechat
微信登录（小程序）。游客可访问。请求体 `{ "code", "nickname", "channel": "miniprogram", "mockKey": "仅 mock 模式用于稳定演示身份" }`。

- 后端拿一次性 `code` 调微信 `jscode2session` 换 `openid`（真实模式由 `WX_APPID` + `WX_APP_SECRET` 配置），不信任前端直接传 openid。
- `WX_LOGIN_MODE=mock` 仅非生产可用：根据 `mockKey`（或 `code`）派生 `mock_` 开头的假 openid，同一 `mockKey` 稳定复用同一账号，便于四端本地演示。
- 新微信用户会自动建号（占位手机号 199 开头）；返回 `{ token, user }`，不返回 openid。

### POST /api/auth/wechat/bind
已登录用户绑定当前微信 openid（用于小程序 JSAPI 支付）。请求体 `{ "code", "mockKey" }`。成功后返回用户对象；若该微信已绑定其他账号返回 409 `WECHAT_BOUND_OTHER`，当前账号已绑其他微信返回 409 `WECHAT_ALREADY_BOUND`。

### GET /api/auth/me
当前登录用户信息。

### PATCH /api/auth/me
修改昵称/头像。请求体 `{ "nickname", "avatar" }`。

### POST /api/auth/password
修改密码。请求体 `{ "oldPassword", "newPassword": "6-32 位" }`。成功返回 `{ "updated": true, "token": "新令牌" }`；旧令牌立即失效。

---

## 四、收货地址（需登录）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/addresses` | 列表，默认地址排最前 |
| POST | `/api/addresses` | 新增，首条自动设为默认 |
| PUT | `/api/addresses/:id` | 编辑 |
| POST | `/api/addresses/:id/default` | 设为默认 |
| DELETE | `/api/addresses/:id` | 删除（被进行中/已暂停订阅占用时返回 400；删除默认地址后自动把最新一条剩余地址设为默认） |

新增/编辑请求体：

```json
{ "receiver": "张三", "phone": "13900000000", "province": "广东省", "city": "深圳市", "district": "南山区", "detail": "科技园南路 8 号", "isDefault": false }
```

地址对象：`{ "id", "receiver", "phone", "province", "city", "district", "detail", "isDefault", "fullAddress" }`

---

## 五、购物车（需登录）

### GET /api/cart
```json
{
  "items": [{
    "id": 1, "productId": 1, "name": "...", "spec": "...", "coverImage": "...",
    "price": 6900, "quantity": 2, "stock": 318,
    "available": true, "offShelf": false, "subtotal": 13800
  }],
  "totalAmount": 13800, "totalQuantity": 2, "count": 1
}
```
`available = false` 表示库存不足，`offShelf = true` 表示已下架。这两个状态的商品不计入 `totalAmount`，也不能结算。

### POST /api/cart
加购。请求体 `{ "productId": 1, "quantity": 2 }`。已存在则累加；超出库存返回 400。

### PUT /api/cart/:id
改数量。请求体 `{ "quantity": 3 }`，传 `0` 等同删除。

### DELETE /api/cart/:id
删除单条。

### DELETE /api/cart
清空。

---

## 六、订单（需登录）

### GET /api/orders/preview
结算预览，按当前购物车计算。

```json
{
  "items": [ /* 购物车条目 */ ],
  "invalidCount": 0,
  "totalAmount": 13800,
  "shippingFee": 0,
  "payAmount": 13800,
  "freeShippingThreshold": 7900,
  "defaultAddress": { "id": 1, "receiver": "张三", "phone": "...", "fullAddress": "..." }
}
```
配送规则：商品合计满 7900 分（79 元）免配送费，否则 800 分（8 元）。

### POST /api/orders/preview
立即购买/结算预览。请求体可选 `{ "items": [{ "productId": 1, "quantity": 2 }] }`；不传 `items` 时按购物车。返回结构与 GET 相同（价格、配送费、失效数量均由服务端计算，前端不再硬编码运费阈值）。

### POST /api/orders
提交订单。

请求体 A（购物车结算）：
```json
{ "addressId": 1, "remark": "放门口", "fromCart": true }
```
请求体 B（立即购买）：
```json
{ "addressId": 1, "items": [{ "productId": 1, "quantity": 2 }] }
```

响应：
```json
{ "orderId": 1, "orderNo": "W202612071305245955", "totalAmount": 13800, "shippingFee": 0, "payAmount": 13800, "status": "pending", "expireAt": "2026-12-07 05:35:24", "payUrl": "/api/orders/1/pay", "paymentMode": "mock" }
```

业务规则：单事务内校验地址 → 校验并扣减库存 → 写订单与明细快照；`fromCart: true` 时读取购物车、创建订单、清空购物车处于同一事务，且购物车中存在已下架/库存不足商品会整单拒绝（不再静默跳过）。订单写入后 `expire_at = 当前时间 + orderExpireMinutes`。真实微信支付模式下 `payUrl` 为 `null`，请调用 `/payment`。

### GET /api/orders
订单列表。参数：`status`（`all`｜`pending`｜`paid`｜`shipped`｜`completed`｜`cancelled`）、`page`、`pageSize`。

```json
{
  "list": [{
    "id": 1, "orderNo": "W...", "orderType": "normal", "status": "paid", "statusText": "待发货",
    "totalAmount": 13800, "shippingFee": 0, "payAmount": 13800,
    "receiver": "张三", "receiverPhone": "...", "addressText": "...", "remark": "",
    "channel": "h5", "paymentMode": "mock", "paidVia": "mock", "payExpiresAt": "2026-12-07 05:35:24",
    "cancelReason": "", "refundStatus": "", "refundStatusText": "", "refundAmount": 0,
    "refundReason": "", "refundRejectReason": "", "refundRequestedAt": null, "refundedAt": null,
    "paidAt": "...", "shippedAt": null, "completedAt": null, "cancelledAt": null,
    "createdAt": "2026-12-07 05:05:24",
    "items": [{ "productId": 1, "name": "...", "spec": "...", "coverImage": "...", "price": 6900, "quantity": 2, "subtotal": 13800 }]
  }],
  "total": 1, "page": 1, "pageSize": 20, "hasMore": false
}
```
`refundStatus`: `""`（无）｜`requested`｜`processing`｜`refunded`｜`rejected`｜`failed`；退款完成时 `status` 仍为 `cancelled`，`statusText` 显示「已退款」。

### GET /api/orders/:id
订单详情，结构同上（单个对象）。

### POST /api/orders/:id/payment
获取支付参数（已登录且是订单本人）。请求体可选 `{ "channel": "miniprogram" | "app" | "h5" }`，不传则用用户注册来源渠道。

- mock 模式返回 `{ "mode": "mock", "paymentMode": "mock", "payUrl": "/api/orders/:id/pay", "payExpiresAt": "..." }`。
- 微信小程序返回 `{ "mode": "wechat", "channel": "miniprogram", "prepayId": "...", "payParams": { appId, timeStamp, nonceStr, package, signType: "RSA", paySign } }`。
- 微信 App 返回 `{ "channel": "app", "appParams": { appid, partnerid, prepayid, package, noncestr, timestamp, sign } }`（`appParams` 传给 `uni.requestPayment` 的 `orderInfo`）。
- H5 返回 `{ "channel": "h5", "h5Url": "https://..." }`，前端跳转收银台。
- 已支付/已完成订单返回当前状态与 `alreadyPaid`；已取消或已超时订单返回 409。
- 小程序未绑定 openid 返回 409 `WECHAT_OPENID_REQUIRED`，前端先调用 `/api/auth/wechat/bind`。
- 请求微信统一下单失败返回 502 `PAYMENT_GATEWAY_ERROR` / `PAYMENT_GATEWAY_UNAVAILABLE`。

### POST /api/orders/:id/pay
模拟支付成功，仅 `PAYMENT_MODE=mock` 可用（其他模式返回 409 `PAYMENT_MODE_NOT_MOCK`）。把待支付订单改为 `paid` 并记录 `paidVia=mock`；重复调用返回 `alreadyPaid: true`，不回补/不重复扣库存；订单已过支付截止时间会先超时关闭并返回 409 `ORDER_EXPIRED`。真实模式支付成功只认微信回调，不看前端跳转结果。

### POST /api/orders/:id/cancel
取消订单。请求体 `{ "reason": "选填" }`。
待支付订单可取消并回补库存；mock 支付订单也可直接取消（自动记录已退款）。已发货/已完成返回 400，请走退款申请；微信支付订单返回 409 `REFUND_REQUIRED`。重复取消幂等，不会重复回补库存；取消原因写入 `cancelReason`。

### POST /api/orders/:id/refund
用户申请整单退款。请求体 `{ "reason": "退款原因（至少 2 个字，≤200）" }`。仅 `paid`/`shipped`/`completed` 可申请；待支付订单请直接取消；重复申请返回 `alreadyRequested: true`。成功把 `refundStatus` 置为 `requested`。

### POST /api/orders/:id/refund/withdraw
撤回尚未审核的退款申请（`requested` 状态）。成功后 `refundStatus` 归零；已处理/处理中不可撤回返回 409。

### POST /api/orders/:id/complete
确认收货。仅 `shipped` 可调用。

---

## 七、订阅（需登录，方案接口游客可访问）

### GET /api/subscriptions/plans
可订阅商品与周期选项。游客可访问。

```json
{
  "cycles": [{ "value": "weekly", "label": "每周", "days": 7 }, { "value": "biweekly", "label": "每两周", "days": 14 }, { "value": "monthly", "label": "每月", "days": 30 }],
  "products": [{ "id": 1, "name": "...", "price": 6900, "spec": "...", "stock": 318, "monthlyEstimate": 29571 }]
}
```

### GET /api/subscriptions
我的订阅列表。

```json
[{
  "id": 1, "productId": 1, "productName": "...", "coverImage": "...", "spec": "...", "price": 6900,
  "quantity": 2, "cycle": "weekly", "cycleLabel": "每周", "cycleDays": 7,
  "nextRunDate": "2026-12-14", "status": "active", "deliveredCount": 1,
  "addressText": "...", "createdAt": "..."
}]
```

### POST /api/subscriptions
创建订阅。请求体：

```json
{ "productId": 1, "quantity": 2, "cycle": "weekly", "addressId": 1, "startDate": "2026-12-07" }
```

- `cycle` 必须是 `weekly`/`biweekly`/`monthly`，否则 400。
- 商品必须 `subscribable = 1` 且在售。
- `startDate` 选填，格式 `YYYY-MM-DD`；早于今天则从今天开始。

### POST /api/subscriptions/:id/pause
暂停。已取消的订阅不能暂停。

### POST /api/subscriptions/:id/resume
恢复。若 `next_run_date` 已过期，自动顺延到未来一个周期，避免补发多期。

### POST /api/subscriptions/:id/cancel
取消。

### POST /api/subscriptions/:id/deliver-now
立即配送一期，生成一张待支付订单并推进下次日期。
仅 `active` 状态可调用，否则 409。

---

## 八、运营后台（需后台工作人员）

需要以下角色之一：`admin`（全部权限）、`operator`（看板、商品、订单、订阅、图片上传）、`viewer`（看板/商品/订单/订阅/用户/审计只读）。普通顾客与未登录返回 403/401。角色由管理员在 `/api/admin/users/:id/role` 调整。

| 能力 | admin | operator | viewer |
| --- | --- | --- | --- |
| 看板/商品读/订单读/订阅读 | ✓ | ✓ | ✓ |
| 商品写、订单发货/退款、订阅跑批、图片上传 | ✓ | ✓ | — |
| 用户列表 | ✓ | — | ✓ |
| 用户状态/角色、审计日志 | ✓ | — | 审计仅读 |

所有后台写操作会写入 `admin_audit_logs`（操作人、角色、动作、对象、详情、IP、时间）。

### GET /api/admin/dashboard
```json
{
  "gmv": 13800, "orderCount": 1,
  "todayGmv": 13800, "todayOrderCount": 1,
  "userCount": 3, "activeSubscriptions": 1,
  "pendingShipment": 0, "pendingRefundCount": 0, "lowStockCount": 0,
  "statusBuckets": { "pending": 1, "paid": 0, "cancelled": 1 },
  "trend": [{ "day": "2026-12-07", "orders": 3, "gmv": 13800 }],
  "topProducts": [{ "name": "...", "qty": 2, "amount": 13800 }]
}
```
`gmv` 只统计 `paid`/`shipped`/`completed` 状态订单。`lowStockCount` 为库存 ≤ 20 的在售商品数。`pendingRefundCount` 为 `requested`/`failed` 的退款待处理数。

### GET /api/admin/products
商品列表（含下架）。参数：`keyword`、`status`（`on`/`off`）、`categoryId`、`page`、`pageSize`。
比前台多返回 `salesCount`、`createdAt`。

### POST /api/admin/products
新建商品。

```json
{
  "categoryId": 1, "name": "商品名", "subtitle": "副标题", "description": "说明",
  "tags": ["0糖0卡"], "spec": "550ml×24瓶/箱",
  "coverImage": "/static/product-electrolyte.svg", "images": ["..."],
  "price": 6900, "originPrice": 8900, "stock": 100,
  "subscribable": true, "status": "on", "sortOrder": 1
}
```

### PUT /api/admin/products/:id
编辑商品，只更新传入字段。所有金额/库存/排序字段必须为非负整数；`categoryId` 必须存在；`status` 只能是 `on`/`off`。**库存不能通过本接口修改**：若传 `stock` 且与当前库存不同，返回 409 `STOCK_MUST_USE_ADJUST`（防止旧库存快照覆盖实时库存）；与当前值相同的兼容性旧请求会被忽略。库存调整统一用下节增量接口。

### POST /api/admin/products/:id/stock
调整库存并记流水。请求体 `{ "change": 100, "refNo": "选填备注" }`（正数入库，负数出库）。使用条件更新 `stock + change >= 0`，调整后为负返回 400；成功写 `stock_logs` 并记录审计。新建商品初始库存 >0 也会记期初流水。

### DELETE /api/admin/products/:id
软下架（置 `status = 'off'`），保留历史订单关联。

### GET /api/admin/categories
分类列表（原始字段）。

### GET /api/admin/orders
全量订单。参数：`status`、`orderType`（`normal`/`subscription`）、`refundStatus`（`requested`/`processing`/`refunded`/`rejected`/`failed`）、`keyword`（订单号/收货人/手机号）、`page`、`pageSize`。
比用户端多返回 `userNickname`、`itemCount`；同时包含 `statusText`、`remark`、`paidVia`、`transactionId`、`payExpiresAt`、`cancelReason`、`refundStatus`、`refundAmount`、`refundReason`、`refundRejectReason`、`refundRequestedAt`、`refundedAt`、`shippedAt`、`completedAt`、`cancelledAt` 等字段。

### POST /api/admin/orders/:id/ship
发货。仅 `paid` 状态可发货，否则 400。若退款状态为 `requested`/`processing`/`failed` 会返回 409 `ORDER_REFUND_PENDING`，防止退款中途发货。

### POST /api/admin/orders/:id/refund/approve
同意退款。是否走微信渠道只由订单的 `paidVia` 决定（不会因当前 `PAYMENT_MODE=mock` 就把微信已付订单假退款）。模拟支付订单立即完成退款（订单置 `cancelled`、`refundStatus=refunded`、库存只回补一次）；微信支付订单调用微信退款接口，受理后 `refundStatus=processing`，以退款回调 `SUCCESS` 最终置 `refunded`（接口直接返回 SUCCESS 时立即落账）。重复同意幂等返回 `alreadyRefunded: true`。

### POST /api/admin/orders/:id/refund/retry
补偿重试微信退款。适用于 `refundStatus=processing` 或 `failed` 的微信支付订单：用同一 `out_refund_no = R{orderNo}` 再次调用退款接口（微信侧幂等），并根据返回的 SUCCESS/PROCESSING/CLOSED/ABNORMAL 修复状态与落账；不会重复退款/重复回补库存。可用在退款回调丢失、进程中断后发现订单卡住时。需要 `orders:write`。

### POST /api/admin/orders/:id/refund/reject
驳回退款申请。请求体 `{ "reason": "驳回原因（用户可见）" }`。仅 `requested` 状态可驳回，已驳回重复调用幂等。驳回不清库存、不改订单状态。

### POST /api/admin/orders/expire-now
手动补偿扫描超时未支付订单。请求体可选 `{ "limit": 200 }`。响应 `{ "checked": 2, "expired": 1, "failed": 0 }`；每个被关闭订单回补库存一次，写取消原因「支付超时自动取消」并记审计。

### GET /api/admin/subscriptions
全部订阅。参数：`status`、`page`、`pageSize`。返回含 `userNickname`、`userPhone`。

### GET /api/admin/users
用户列表。参数：`keyword`（手机号/昵称）、`page`、`pageSize`。含 `orderCount`、`totalSpent`、`activeSubscriptions`；`role` 为 `customer`/`admin`/`operator`/`viewer`。

### POST /api/admin/users/:id/status
启用/停用账号。请求体 `{ "status": "active" | "disabled" }`（其他值 400）。不能停用自己；不能停用最后一个启用中的管理员（409 `LAST_ADMIN`）。仅管理员有此权限。

### POST /api/admin/users/:id/role
调整用户后台角色。请求体 `{ "role": "customer" | "admin" | "operator" | "viewer" }`。不能改自己；不能降级最后一个启用中的管理员（409 `LAST_ADMIN`）。仅管理员。角色立即生效（鉴权每次从数据库读角色）。

### POST /api/admin/uploads/image
上传商品图片。请求体 `{ "dataUrl": "data:image/png;base64,..." }`（或 `{ base64, mimeType }`）。仅接受 PNG/JPEG/GIF/WebP 且校验真实文件魔数；SVG/伪造 MIME 返回 400；大小上限 `UPLOAD_MAX_BYTES`（默认 2MB，超出可能被 JSON 4MB 上限先拦截 413）；返回 `{ "url": "/uploads/img-....png", "size": 123, "mime": "image/png" }`，可把 url 填入商品 coverImage。

### GET /api/admin/audit-logs
后台操作审计。参数：`action`（如 `product.create`、`product.update`、`product.stock_adjust`、`order.ship`、`order.refund_approve`、`order.refund_retry`、`order.refund_reject`、`order.expire_scan`、`user.status`、`user.role_change`、`upload.image`、`subscription.run_batch`）、`keyword`（操作人/对象 ID/详情）、`page`、`pageSize`。返回 `{ list, total, page, pageSize }`，每条含 `actorName`、`actorRole`、`action`、`targetType`、`targetId`、`detail`（对象）、`ip`、`createdAt`。仅 `admin`/`viewer` 可读。

---

## 九、支付回调（微信支付服务器调用，不走用户鉴权）

### POST /api/payments/wechat/notify
微信支付结果通知。必须带 `Wechatpay-Signature` / `Wechatpay-Timestamp` / `Wechatpay-Nonce` / `Wechatpay-Serial` 头；服务端验签（5 分钟时间窗）→ AES-256-GCM 解密 → 校验 `mchid`/`appid`/`out_trade_no`/`amount.total`/币种 → 幂等置订单 `paid`（记录 `paid_via=wechat`、`transaction_id`）。成功返回 HTTP 204（微信 APIv3 约定无需应答报文），失败返回非 2xx `{ code: "FAIL", message: "失败" }` 触发微信重试。金额不符、商户不符、验签失败一律拒绝。已关闭订单收到迟到成功支付时自动发起退款并转 `processing`。

### POST /api/payments/wechat/refund-notify
微信退款结果通知。同样验签/解密；`refund_status=SUCCESS` 时最终完成退款并回补库存（若订单此前超时关闭已回补则不会二次回补）；`PROCESSING` 保持处理中；`CLOSED`/`ABNORMAL` 置 `failed` 供管理员重试。
