# 部署与外部服务接入

本文说明如何从本地 mock 演示切换到真实支付、微信登录和短信验证码，以及上线前的检查项。

## 1. 环境变量

所有配置都可以写在项目根目录 `.env`（参考 [.env.example](../.env.example)）；已存在的系统环境变量优先于 `.env`。

| 变量 | 说明 | 开发默认 |
| --- | --- | --- |
| `NODE_ENV` | `production` 时启用严格启动校验 | 空 |
| `PORT` | 后端端口 | `3100` |
| `JWT_SECRET` | HS256 密钥；生产必须 ≥32 位随机串 | 内置演示值（生产拒绝启动） |
| `DB_FILE` | SQLite 文件路径 | `server/data/water.db` |
| `PAYMENT_MODE` | `mock` / `wechat` | `mock` |
| `WX_LOGIN_MODE` | `mock` / `wechat` | `mock` |
| `SMS_MODE` | `mock` / `webhook` | `mock` |
| `SMS_REQUIRE_CODE` | 注册是否必须校验验证码；不填时生产=true、开发=false | — |
| `ORDER_EXPIRE_MINUTES` | 待支付订单超时分钟数（≥1） | `30` |
| `ORDER_EXPIRY_SCAN_SECONDS` | 超时扫描间隔秒数 | `60` |
| `ORDER_EXPIRY_BATCH_SIZE` | 单次扫描上限 | `200` |
| `CORS_ORIGINS` | 允许的前端来源，逗号分隔；留空=开发期放开 | 空 |
| `TRUST_PROXY` | Express `trust proxy`，代理后填跳数（如 `1`）或可信网段；直连留空 | 空/false |
| `UPLOAD_MAX_BYTES` | 图片上传大小上限（字节） | `2097152` |

生产环境启动时会执行 `assertRuntimeConfig()`：默认 JWT 密钥、`PAYMENT_MODE=mock`、`WX_LOGIN_MODE=mock`、`SMS_MODE=mock` 都会直接导致启动失败，而不是静默“假上线”。

## 2. 微信支付 APIv3

需要准备：已开通 JSAPI/APP/H5 支付的微信支付商户号、商户 API 证书序列号、商户 API 私钥、APIv3 密钥（32 位）、外网 HTTPS 回调地址。

```dotenv
PAYMENT_MODE=wechat
WX_MCHID=1900000001
WX_SERIAL_NO=商户API证书序列号
WX_PRIVATE_KEY_PATH=./certs/apiclient_key.pem
WX_API_V3_KEY=32位字符串
WX_NOTIFY_URL=https://shop.example.com/api/payments/wechat/notify
# 可选，不配置则由上面地址推导为 .../wechat/refund-notify
WX_REFUND_NOTIFY_URL=https://shop.example.com/api/payments/wechat/refund-notify
```

回调验签公钥二选一：

1. **平台证书模式**：配置 `WX_PLATFORM_CERT_PATH=./certs/wechatpay_platform.pem`；不配置时，首次收到回调会用已有商户凭证自动请求 `/v3/certificates` 拉取平台证书并缓存 6 小时。
2. **微信支付公钥模式（新商户推荐）**：`WX_PUBLIC_KEY_ID=PUB_KEY_ID_xxx` + `WX_PUBLIC_KEY_PATH=./certs/pub_key.pem`（也可用 `WX_PUBLIC_KEY` 直接放 PEM 内容）。

多端 AppID：

| 变量 | 用途 | 不配时 |
| --- | --- | --- |
| `WX_APPID` | 小程序 AppID（登录 + JSAPI 支付） | 必填 |
| `WX_APP_APPID` | App 支付使用的 AppID（通常是开放平台移动应用） | 回退 `WX_APPID` |
| `WX_H5_APPID` | H5 支付使用的 AppID（通常是公众号） | 回退 `WX_APPID` |

支付流程：

- `POST /api/orders/:id/payment`，body 传 `{ "channel": "miniprogram" | "app" | "h5" }`（不传用用户注册来源渠道）。
- 小程序返回 `payParams` 给 `uni.requestPayment`；App 返回 `appParams` 作为 `orderInfo`；H5 返回 `h5Url` 需要跳转微信收银台。
- 小程序用户若没有 openid（例如手机号注册登录），前端会先调用 `/api/auth/wechat/bind` 绑定后再重试支付，后端统一返回错误码 `WECHAT_OPENID_REQUIRED`。
- **真实支付模式不能调用模拟支付接口 `/pay`**（会返回 409 `PAYMENT_MODE_NOT_MOCK`）。支付成功只认微信回调；前端轮询到状态变化后才能认为支付完成。
- 微信回调路径：`POST /api/payments/wechat/notify`（支付）与 `POST /api/payments/wechat/refund-notify`（退款）。两个地址必须公网 HTTPS 可达，并在微信商户平台确认无需登录鉴权。
- 回调先验证 `Wechatpay-Signature`（5 分钟时间窗防重放），再 AES-256-GCM 解密 resource，核对 `mchid`、`appid`、`out_trade_no`、`amount.total` 才入账。重复回调幂等。
- 已超时关闭的订单若收到迟到支付，不会再改回待发货，而是自动发起微信退款并标记退款处理中，避免重复占用库存。
- 退款为整单退款：管理员同意后调 `/v3/refund/domestic/refunds`，最终以退款回调 `SUCCESS` 为准。

## 3. 微信登录

```dotenv
WX_LOGIN_MODE=wechat
WX_APPID=小程序AppID
WX_APP_SECRET=小程序AppSecret
```

后端用前端 `uni.login` 拿到的 `code` 调 `jscode2session` 换 openid（绝不信任前端传来的 openid）。前端在 `app/src/store/index.js` 中 `wechatLogin()` 已按此流程实现；`mockKey` 只在 mock 模式下用于在本地稳定复现同一个调试用户，真实模式忽略。

公众号 H5 OAuth 登录不在当前范围内；H5 支持手机号密码 / 验证码登录。小程序内手机号登录的用户可通过 `/api/auth/wechat/bind` 绑定微信，用于 JSAPI 支付。

## 4. 短信验证码

`SMS_MODE=mock` 不发真实短信；开发环境接口会返回 `debugCode` 方便自动化与本地调试。生产使用 `SMS_MODE=webhook`：

```dotenv
SMS_MODE=webhook
SMS_WEBHOOK_URL=https://sms-gateway.example.com/send
SMS_WEBHOOK_SECRET=与网关约定的签名密钥
SMS_REQUIRE_CODE=1
```

后端向 `SMS_WEBHOOK_URL` 发送 `POST application/json`：

```json
{
  "phone": "13900000000",
  "code": "123456",
  "purpose": "register",
  "template": "water_verification",
  "expiresInSeconds": 300
}
```

请求头 `X-SMS-Signature` 是原始请求体的 HMAC-SHA256（hex，key 为 `SMS_WEBHOOK_SECRET`）。网关返回 2xx 即视为发送成功；其他状态会返回 502 且不占用重发额度。

安全特性：只存 HMAC 摘要；5 分钟过期；一次性消费；最多 5 次尝试；同手机号 60 秒重发限制、每日 10 条上限；接口层还有 IP 与手机号两层独立限流桶。

## 5. 前端与静态资源

- 后台角色细分只对 `/admin` 生效；`requireStaff` 放行 admin/operator/viewer，具体路由由 `requirePermission` 控制。
- 图片上传写入 `server/data/uploads/`，通过 `/uploads/*` 暴露。只接受 PNG/JPEG/GIF/WebP 且校验文件魔数；SVG 被拒绝。容器部署要挂载持久卷。
- H5 与后台构建产物由后端直接托管：`npm run build:all`。
- 非 H5 接口地址通过 `VITE_API_BASE` 配置（在 `app/` 目录的 `.env` 中写 `VITE_API_BASE=https://api.example.com`），不配则回退 `http://localhost:3100`。H5 默认走同源空地址。参考 `app/.env.example`。
- 小程序 `app/src/manifest.json` 的 `mp-weixin.appid` 目前是 `touristappid`，必须换成真实 AppID，并在微信公众平台配置 request 合法域名（HTTPS）。

## 6. 数据库与运维

- 启动时自动执行 `schema.sql` 与幂等字段迁移（`db/index.js:applyColumnMigrations`），旧的 `water.db` 可以直接升级后启动；升级前先备份。
- SQLite 使用 WAL 模式；备份时同时备份 `water.db`、`water.db-wal`、`water.db-shm`，或先停服务再复制。
- 内置两个定时任务：订阅每日跑批（`job_runs` 防重）、待支付订单超时扫描。它们随单进程后端运行；**不要**在同一数据库上跑多个无锁实例，否则可能出现 SQLite 写锁冲突与任务竞争。需要多实例时先迁移数据库与分布式锁/队列。
- 内存限流只适合单实例；多实例需换 Redis 等共享限流。
- 反向代理建议：`client_max_body_size 4m;`（上传 JSON 上限 4MB），将 `/api/payments/wechat/*` 原样转发（不要二次 JSON 解析或改动请求体，否则验签失败）。**挂在 Nginx/负载均衡后必须设 `TRUST_PROXY=1`（按实际代理层数）并确保代理传递 `X-Forwarded-For`**，否则限流、审计和 H5 支付获取的客户端 IP 都会是代理 IP。
- 健康检查：`GET /api/health` 返回支付/登录/短信模式与订单超时配置（不包含密钥）。
- 生产日志只输出非敏感错误摘要；支付网关的 code/message 会写 `console.error`，不要打印完整请求或私钥。

## 7. 上线前检查单

- [ ] `NODE_ENV=production`，`JWT_SECRET` 为随机长串
- [ ] `.env` 权限限制、证书目录加入忽略/只读挂载
- [ ] `PAYMENT_MODE=wechat`，商户号/序列号/私钥/APIv3 密钥/回调地址齐全
- [ ] 微信商户平台和公众平台配置好回调域名、request 合法域名
- [ ] `WX_LOGIN_MODE=wechat`，`WX_APPID`/`WX_APP_SECRET` 已配
- [ ] `SMS_MODE=webhook`，短信网关验签/限频与模板审核完成
- [ ] `SMS_REQUIRE_CODE=1`
- [ ] `app/` 的 `VITE_API_BASE` 改为正式 HTTPS 域名；小程序 AppID 替换 `touristappid`
- [ ] 关闭演示账号或改掉默认密码；不要对生产库执行 `npm run reset` / `seed --force`
- [ ] 备份数据库与 uploads；确认 HTTPS、防火墙、进程守护
- [ ] 真实小额支付 → 回调 → 发货 → 退款回调全链路在正式环境各跑一遍

## 8. 当前边界（有意保留）

- 只做整单退款，无部分退款、换货、物流轨迹、发票。
- 无优惠券、积分、拼团、分销。
- 公众号 OAuth 登录未接入；H5 以手机号密码/验证码为主。
- 没有对接真实的短信、微信支付、微信登录沙箱联调；相关签名、解密、金额校验、幂等与回调状态迁移已用单元测试模拟覆盖，上线仍需真实凭证走一遍。
- 限流与调度是单进程内存/SQLite 方案，不是多实例分布式架构。
