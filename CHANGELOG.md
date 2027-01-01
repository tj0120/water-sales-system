# 更新日志 Changelog

本项目遵循 [Keep a Changelog](https://keepachangelog.com/zh-CN/1.0.0/) 与 [Semantic Versioning](https://semver.org/lang/zh-CN/)。

## [Unreleased]

### 计划中
- 真实短信/微信支付/微信登录沙箱联调（需要真实商户凭证）
- 多实例部署支持（数据库迁移、共享限流）
- 部分退款/换货/物流轨迹
- 公众号 H5 OAuth 登录

## [1.0.0] - 2026-12-16

首个开源发布版本。

### 新增

#### 支付与退款
- 微信支付 APIv3：JSAPI（小程序）、APP、H5 统一下单与调起参数
- 支付回调：Wechatpay-Signature 验签（5 分钟时间窗）+ AES-256-GCM 解密 + 商户号/AppID/金额核对 + 幂等入账
- 退款状态机：用户申请/撤回 → 管理员同意/驳回 → mock 即时退款 / 微信退款回调确认
- 迟到支付处理：已关闭订单收到微信成功支付后自动发起退款，不重复占用库存
- 待支付订单超时自动关闭（启动即扫 + 定时扫描 + 后台手动补偿）

#### 认证与账号安全
- 短信验证码：注册 / 验证码登录 / 找回密码；HMAC 摘要存储、一次性消费、限频、限尝试次数
- 微信登录：后端用 code 调 jscode2session 换 openid（不再信任前端 openid）；已登录账号可绑定微信
- 修改密码 / 重置密码后，此前签发的全部令牌立即失效（token_version）
- 登录 / 注册 / 发码按 IP 与账号双层限流

#### 后台运营
- RBAC 角色：admin（管理员）/ operator（运营）/ viewer（只读审计）
- 后台操作审计日志（操作人、动作、对象、详情、IP）
- 商品图片上传（PNG/JPEG/GIF/WebP，魔数校验拒 SVG）
- 订单退款审核（同意 / 驳回 / 失败重试）
- 用户管理：启停账号、调整后台角色（保护最后一个管理员）

#### 健壮性
- 嵌套事务改用 SAVEPOINT 回滚，订阅跑批单条失败不影响其他且不留脏数据
- 购物车结算原子化事务（校验 + 建单 + 扣库存 + 清车同一事务）
- 编辑商品禁止覆盖实时库存（409 STOCK_MUST_USE_ADJUST，改用增量接口）
- 旧库自动迁移：新增字段幂等补列、重复 openid 清洗后建唯一索引
- Express `trust proxy` 配置（TRUST_PROXY），代理部署下限流/审计/客户端 IP 正确
- 微信支付回调豁免全局限流，避免微信批量通知被误拦

### 修复
- 修复看板「今日销售」与 7 日趋势的 UTC/本地时区偏差
- 修复开发模式 Vite 代理缺少 `/uploads` 导致上传图片 404
- 修复 H5 支付返回后 URL 残留 `pay=1` 可能重复拉起收银台

### 文档
- 新增 `docs/DEPLOYMENT.md`：环境变量、微信支付/登录/短信接入、上线检查单
- 更新 `README.md`、`docs/API.md`、`docs/ARCHITECTURE.md`、`docs/DEVELOPMENT.md`
- 新增 `CONTRIBUTING.md`、`SECURITY.md`、`CODE_OF_CONDUCT.md`

### 已知边界
- 默认开发模式为 mock 支付/登录/短信；生产必须配置真实凭证（见 docs/DEPLOYMENT.md）
- 仅整单退款，无部分退款/换货/物流轨迹/发票/优惠券
- SQLite + 内存限流 + 单进程调度器，不支持直接多实例
- 小程序真实 AppID 与 request 合法域名需按部署文档配置