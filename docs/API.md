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
{ "success": true, "data": { "status": "up", "time": "2026-12-07T05:05:07.725Z", "paymentMode": "mock" } }
```

### POST /api/jobs/run-subscriptions
手动触发订阅跑批，为到期订阅生成待支付订单。

请求体（可选）：`{ "date": "2026-12-07" }`，不传则用今天。
响应：`{ "total": 3, "created": 2, "failed": 1 }`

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

请求体：`{ "phone": "13900000000", "password": "123456", "nickname": "选填", "channel": "h5", "openid": "选填" }`

- `phone` 必须为 11 位大陆手机号；`password` 6-32 位；`channel` 取 `app`｜`miniprogram`｜`h5`｜`web`。
- 手机号已注册返回 409。

响应：`{ "token": "...", "user": { "id": 1, "phone": "...", "nickname": "...", "role": "customer", "channel": "h5" } }`

### POST /api/auth/login
登录。游客可访问。请求体 `{ "phone", "password" }`。
账号密码错误统一返回 401「手机号或密码不正确」（不暴露手机号是否存在）。被停用账号返回 403。

### POST /api/auth/wechat
微信登录（演示桩）。请求体 `{ "openid", "nickname", "channel" }`。
> ⚠️ 当前直接信任前端传入的 `openid`。生产环境必须改为后端用 `code` 调微信 `code2Session` 换取 `openid`。

### GET /api/auth/me
当前登录用户信息。

### PATCH /api/auth/me
修改昵称/头像。请求体 `{ "nickname", "avatar" }`。

### POST /api/auth/password
修改密码。请求体 `{ "oldPassword", "newPassword" }`。

---

## 四、收货地址（需登录）

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/addresses` | 列表，默认地址排最前 |
| POST | `/api/addresses` | 新增，首条自动设为默认 |
| PUT | `/api/addresses/:id` | 编辑 |
| POST | `/api/addresses/:id/default` | 设为默认 |
| DELETE | `/api/addresses/:id` | 删除（被进行中订阅占用时返回 400） |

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
{ "orderId": 1, "orderNo": "W202612071305245955", "totalAmount": 13800, "shippingFee": 0, "payAmount": 13800, "status": "pending", "payUrl": "/api/orders/1/pay", "paymentMode": "mock" }
```

业务规则：单事务内校验地址 → 校验并扣减库存 → 写订单与明细快照；`fromCart: true` 成功后清空购物车。

### GET /api/orders
订单列表。参数：`status`（`all`｜`pending`｜`paid`｜`shipped`｜`completed`｜`cancelled`）、`page`、`pageSize`。

```json
{
  "list": [{
    "id": 1, "orderNo": "W...", "orderType": "normal", "status": "paid", "statusText": "待发货",
    "totalAmount": 13800, "shippingFee": 0, "payAmount": 13800,
    "receiver": "张三", "receiverPhone": "...", "addressText": "...", "remark": "",
    "channel": "h5", "paidAt": "...", "shippedAt": null, "completedAt": null, "cancelledAt": null,
    "createdAt": "2026-12-07 05:05:24",
    "items": [{ "productId": 1, "name": "...", "spec": "...", "coverImage": "...", "price": 6900, "quantity": 2, "subtotal": 13800 }]
  }],
  "total": 1, "page": 1, "pageSize": 20, "hasMore": false
}
```

### GET /api/orders/:id
订单详情，结构同上（单个对象）。

### POST /api/orders/:id/pay
模拟支付。把 `pending` 改为 `paid`。
> ⚠️ 演示实现，未接真实支付网关。重复调用返回 `alreadyPaid: true`，不会重复扣库存。

### POST /api/orders/:id/cancel
取消订单。请求体 `{ "reason": "选填" }`。
仅 `pending`/`paid` 可取消；取消后回补库存。已发货/已完成返回 400。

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

## 八、运营后台（需管理员）

以下接口均需 `role = 'admin'`，非管理员返回 403。

### GET /api/admin/dashboard
```json
{
  "gmv": 13800, "orderCount": 1,
  "todayGmv": 13800, "todayOrderCount": 1,
  "userCount": 3, "activeSubscriptions": 1,
  "pendingShipment": 0, "lowStockCount": 0,
  "statusBuckets": { "pending": 1, "paid": 0, "cancelled": 1 },
  "trend": [{ "day": "2026-12-07", "orders": 3, "gmv": 13800 }],
  "topProducts": [{ "name": "...", "qty": 2, "amount": 13800 }]
}
```
`gmv` 只统计 `paid`/`shipped`/`completed` 状态订单。`lowStockCount` 为库存 ≤ 20 的在售商品数。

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
编辑商品，只更新传入字段。

### POST /api/admin/products/:id/stock
调整库存并记流水。请求体 `{ "change": 100 }`（正数入库，负数出库）。调整后为负返回 400。

### DELETE /api/admin/products/:id
软下架（置 `status = 'off'`），保留历史订单关联。

### GET /api/admin/categories
分类列表（原始字段）。

### GET /api/admin/orders
全量订单。参数：`status`、`orderType`（`normal`/`subscription`）、`keyword`（订单号/收货人/手机号）、`page`、`pageSize`。
比用户端多返回 `userNickname`、`itemCount`。

### POST /api/admin/orders/:id/ship
发货。仅 `paid` 状态可发货，否则 400。

### GET /api/admin/subscriptions
全部订阅。参数：`status`、`page`、`pageSize`。返回含 `userNickname`、`userPhone`。

### GET /api/admin/users
用户列表。参数：`keyword`（手机号/昵称）、`page`、`pageSize`。含 `orderCount`、`totalSpent`、`activeSubscriptions`。

### POST /api/admin/users/:id/status
启用/停用账号。请求体 `{ "status": "active" | "disabled" }`。不能停用自己。