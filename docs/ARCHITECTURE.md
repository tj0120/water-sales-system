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
                 └─────┬──────────────┬──────┘
                       │              │
              ┌────────▼───────┐ ┌────▼──────────────┐
              │  SQLite 数据库  │ │ 定时任务（订阅跑批）│
              │  node:sqlite   │ │ setInterval 每小时 │
              └────────────────┘ └───────────────────┘
                       ▲
              ┌────────┴─────────┐
              │  Vue3 运营后台    │  /admin
              └──────────────────┘
```

**多端策略**：手机 App、小程序、H5、网页共用 `app/src` 下一套 Vue 3 源码，靠 uni-app 条件编译处理差异。之所以能用一套代码覆盖四端，是因为业务全部是标准电商交互（列表、详情、表单、支付跳转），没有依赖平台特有的原生能力。若后续要接扫码、推送、地图，再按 `// #ifdef` 分端实现。

**后台为什么独立**：运营后台是纯桌面 Web 场景（宽屏表格、批量操作），用 uni-app 反而受限，因此单独用 Vue 3 + Vite 构建，产物由后端挂在 `/admin`。

---

## 二、数据模型

```
users ──┬─< addresses ──< subscriptions >── products ──< categories
        ├─< cart_items >── products
        ├─< orders ──< order_items >── products
        └─< subscriptions ──< orders（订阅生成的订单）
                                     └──< stock_logs
```

| 表 | 职责 | 关键设计 |
| --- | --- | --- |
| `users` | 用户与管理员 | `role` 区分 `customer`/`admin`；`channel` 记录注册来源端，用于多端运营分析 |
| `categories` | 商品分类 | 用 `slug` 做稳定标识 |
| `products` | 商品 | 金额单位为分；`subscribable` 决定能否订阅；`status` 软下架 |
| `addresses` | 收货地址 | `is_default`；被进行中订阅引用时禁止删除 |
| `cart_items` | 购物车 | `UNIQUE(user_id, product_id)` 保证同商品只有一行 |
| `orders` | 订单主表 | 存收货信息快照；`order_type` 区分普通/订阅；各状态时间戳分开存 |
| `order_items` | 订单明细 | 存 `product_name`/`price`/`spec` **快照**，商品改价不影响历史订单 |
| `subscriptions` | 订阅计划 | 存 `cycle` + `next_run_date`，按日期驱动生成订单 |
| `stock_logs` | 库存流水 | 每次扣减/回补都留痕，便于对账排查 |
| `job_runs` | 跑批幂等 | `UNIQUE(job_name, run_date)` 保证每日只跑一次 |

**为什么金额用分**：JavaScript 浮点数做 `0.1 + 0.2` 会得到 `0.30000000000000004`，金额累加必然出错。全链路用整数分，只在展示层转元。

---

## 三、核心流程

### 3.1 下单（`services/order.js: createOrder`）

单个事务内完成，任何一步失败整体回滚：

1. 校验地址归属当前用户
2. 合并同商品行（避免重复行导致库存校验失真）
3. 逐个校验商品在售、库存充足
4. 计算商品合计 → 配送费 → 实付
5. 写 `orders`（收货信息快照）+ `order_items`（商品快照）
6. **条件扣减库存**并写 `stock_logs`

关键点：库存扣减用

```sql
UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?
```

再看 `changes === 0`。这样并发下不会超卖——后到的请求因 `stock >= ?` 不成立而失败，整个事务回滚。先查后改的写法在并发下会超卖。

### 3.2 支付与取消的幂等

- `markPaid`：若订单已是 `paid`/`shipped`/`completed`，直接返回 `alreadyPaid: true`，不改库存、不改状态。这样支付回调重复推送、用户连点都不会重复处理。
- `cancelOrder`：若已是 `cancelled`，返回 `alreadyCancelled: true`，不重复回补库存。仅 `pending`/`paid` 可取消——已发货的实物订单不能直接取消。

### 3.3 订阅配送

订阅不是「自动扣款」，而是**按周期自动生成待支付订单**：

```
创建订阅 → next_run_date = 今天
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

- **不预扣款**：用户每次看到订单再付，避免「钱被默默划走」的信任问题，也省去支付协议签约环节。代价是用户可能不付导致订单堆积，需要后续加「超时未付自动取消」。
- **恢复时顺延**：暂停期间 `next_run_date` 会过期，恢复时若直接跑批会一次性补发多期。因此 `resume` 里判断 `next_run_date < 今天` 就顺延一个周期。
- **跑批幂等**：`job_runs` 唯一索引保证同一天只执行一次，服务重启也不会重复生成。
- **单条失败不影响其他**：跑批逐条 try/catch，某条订阅库存不足只记入 `failed`，其余照常生成。

### 3.4 鉴权

三层中间件：

| 中间件 | 行为 | 用在哪 |
| --- | --- | --- |
| `optionalAuth` | 有令牌就解析，没有也放行 | 游客可浏览的接口 |
| `requireAuth` | 必须登录，账号被停用则 403 | 购物车、订单、地址、订阅 |
| `requireAdmin` | 在 `requireAuth` 基础上校验 `role === 'admin'` | 全部 `/api/admin/*` |

令牌是自签 HS256（`lib/auth.js`），没引 `jsonwebtoken` 只为减少依赖。密码用 `scrypt` 加盐哈希，校验用 `timingSafeEqual` 防时序攻击。

---

## 四、四端差异处理

| 能力 | H5 / 网页 | 小程序 | App |
| --- | --- | --- | --- |
| 接口地址 | 空串（Vite 代理） | `http://localhost:3100`（需换真实域名） | 同小程序 |
| 登录方式 | 手机号密码 | 手机号密码 + 微信一键登录 | 手机号密码 |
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

---

## 五、目录职责边界

| 位置 | 放什么 | 不要放什么 |
| --- | --- | --- |
| `server/src/routes/` | 参数解析、调 service、拼响应 | 复杂业务逻辑、SQL 事务 |
| `server/src/services/` | 跨路由复用的业务规则（下单、订阅、跑批） | HTTP 相关代码 |
| `server/src/lib/` | 无状态的工具函数 | 数据库访问 |
| `app/src/pages/` | 页面与交互 | 接口地址硬编码（走 `utils/request.js`） |
| `app/src/store/` | 登录态、购物车角标 | 业务数据缓存 |

---

## 六、扩展时的注意事项

**加一个新状态**（例如「退款中」）：要同步改后端状态机、前端 `STATUS_TEXT`/`STATUS_COLOR`（`utils/format.js`）、后台状态映射（`views/Orders.vue`），三处漏一处就会显示为空。

**加一个新端**（例如支付宝小程序）：`manifest.json` 加配置，`pages.json` 不用改（页面通用），在 `utils/request.js` 的 `getChannel` 加分支。

**改配送费规则**：`services/order.js` 顶部的 `FREE_SHIPPING_THRESHOLD` / `SHIPPING_FEE` 是唯一来源，前端只读接口返回的 `freeShippingThreshold`，不要在页面里写死 7900。

**加商品字段**：`schema.sql` 加列 → `routes/catalog.js` 的 `serializeProduct` 加映射 → 后台 `serializeAdminProduct` 加映射 → 前端页面按需展示。四个位置都要改。