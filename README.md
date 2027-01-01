# 清泉功能水 · 互联网销售系统

功能水的线上销售系统，**一套代码覆盖手机 App、微信小程序、公众号 H5、网页端**，后端 Node.js，附带运营管理后台。

业务核心是「零售 + 定期订阅配送」：既能单次下单，也能设成每周/每两周/每月自动送水，随时暂停、恢复、取消。

---

## 快速开始

```bash
npm run install:all   # 安装依赖（首次）
npm run seed          # 初始化演示数据
npm start             # 启动，访问 http://localhost:3100
```

另开终端做前端开发：

```bash
npm run dev:app       # 前台 H5 热更新，http://localhost:5173
npm run dev:admin     # 后台热更新，http://localhost:5174
```

| 入口 | 地址 |
| --- | --- |
| 前台商城 | `http://localhost:3100/`（需先 `npm run build:h5`） |
| 运营后台 | `http://localhost:3100/admin` |
| 接口 | `http://localhost:3100/api` |

演示账号（`npm run seed` 后可用）：

| 角色 | 手机号 | 密码 | 权限 |
| --- | --- | --- | --- |
| 管理员 | 13800000000 | admin123 | 全部后台能力 |
| 运营 | 13700000000 | operator123 | 看板/商品/订单/订阅/上传，不能改用户与看审计 |
| 只读审计 | 13600000000 | viewer123 | 看板、订单、商品、用户、审计只读 |
| 顾客 | 13900000000 | 123456 | 前台下单、订阅 |

---

## 功能范围

**前台（四端共用）**
- 首页：分类导航、轮播、订阅入口、商品推荐
- 商品：列表（分类/关键词/排序/分页）、详情、加购、立即购买
- 购物车：数量调整、库存校验、满 79 元免配送费
- 下单：地址选择、金额由服务端试算、订单备注；待支付订单超时自动关闭
- 订单：列表、详情、支付（mock / 微信支付 APIv3）、取消、确认收货、申请/撤回退款
- 订阅：选商品定周期、我的订阅（暂停/恢复/取消/立即配送一期）
- 账号：手机号密码登录、短信验证码登录/注册/找回密码、微信登录与绑定、地址管理、昵称修改

**运营后台**
- 数据看板：成交额、订单数、订阅数、待发货、待处理退款、库存预警、7 日趋势、热销 TOP5
- 商品管理：新增/编辑/上下架/库存调整（记流水），支持上传本地图片
- 订单管理：查询、详情、发货、退款审核（同意/驳回）、关闭超时未付订单
- 订阅管理：查看全部订阅、手动跑批
- 用户管理：查询、启用/停用、调整后台角色（管理员）
- 操作审计：记录后台写操作（操作人、对象、详情、IP）

**后端能力**
- 真实微信支付 APIv3：JSAPI（小程序）、APP、H5 统一下单；回调验签 + AES-256-GCM 解密 + 金额/商户核对
- 退款状态机：用户申请 → 管理员审核 → 模拟支付即时退款 / 微信退款回调确认；库存只回补一次
- 订单超时任务：超时自动取消并回补库存；关闭后的迟到支付自动进入退款
- 短信验证码：只存 HMAC 摘要、一次性消费、尝试次数上限、发送频控；支持 webhook 短信网关
- 认证安全：scrypt 密码哈希、HS256 令牌、token_version 让改密/重置后旧令牌立即失效、登录/注册/发码限流
- 后台 RBAC：admin / operator / viewer 三角色 + 审计日志

---

## 技术栈

- 后端：Node.js 22 + Express 4（ESM）
- 数据库：`node:sqlite`（Node 内置，零外部依赖）
- 多端前端：uni-app 3 + Vue 3
- 管理后台：Vue 3 + Vue Router + Vite（无 UI 库）
- 鉴权：自签 HS256 Token + scrypt 密码哈希
- 微信支付：Node 内置 `crypto` + `fetch` 直连 APIv3，无额外 SDK 依赖

---

## 构建与部署

```bash
npm run build:admin   # 后台 → admin/dist，后端自动挂 /admin
npm run build:h5      # 前台 → 发布到 server/public，后端自动挂 /
npm run build:mp      # 微信小程序 → app/dist/build/mp-weixin
npm run build:app     # App 资源（用 HBuilderX 打包安装包）
npm run build:all     # 后台 + H5 一起构建
```

微信小程序：用微信开发者工具导入 `app/dist/build/mp-weixin`，把 `app/src/manifest.json` 的 `appid` 换成真实值；接口域名与支付配置按 [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) 设置。

本地默认是 **mock 支付 / mock 微信登录 / mock 短信**，可零外部依赖演示完整流程。上线前把 `.env.example` 复制为 `.env`，切换为真实配置；`NODE_ENV=production` 时启动会拒绝演示密钥与 mock 模式。

---

## 测试

```bash
npm run test:unit     # 16 项：支付签名/回调解密、超时关单、退款幂等、旧库迁移等（无需启动服务）
npm run test:e2e      # 112 项：54 项基础冒烟 + 58 项扩展能力（需后端已启动）
npm test              # 单元 + 端到端一起跑
```

覆盖注册登录、权限隔离、购物车、下单扣库存、支付幂等、取消回补、订阅生成订单、跑批、短信验证码/密码重置、微信登录 mock、退款审核与库存幂等、角色权限、审计日志、图片上传、伪造令牌拦截等。

页面截图与布局诊断（需开启 Chrome 调试端口可设 `CDP_URL`，默认 `http://localhost:9222`）：

```bash
node scripts/admin-shot.mjs http://localhost:3100 /tmp/dash.png /
node scripts/shot.mjs http://localhost:3100/ /tmp/home.png 390 844 full
node scripts/diagnose-layout.mjs http://localhost:3100/ 390
```

---

## 文档

| 文件 | 内容 |
| --- | --- |
| [CLAUDE.md](CLAUDE.md) | 项目指令与代码约定（AI 助手优先读这个） |
| [docs/API.md](docs/API.md) | 完整接口文档 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 架构、数据模型与业务规则 |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | 二次开发指南 |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | 环境变量、微信支付/登录/短信接入与上线清单 |
| [.env.example](.env.example) | 可复制为 `.env` 的配置模板 |

---

## 参与贡献

欢迎提交 Issue 与 Pull Request！请阅读：

- [贡献指南](CONTRIBUTING.md)
- [贡献者行为准则](CODE_OF_CONDUCT.md)
- [安全政策](SECURITY.md)

---

## 重要说明

- 默认 mock 模式仅用于本地开发；生产必须配置真实支付、微信登录、短信与随机 `JWT_SECRET`。
- 真实支付上线需要微信支付商户号、证书、APIv3 密钥、外网 HTTPS 回调域名；详见部署文档。
- 当前退款是**整单退款**，不支持部分退款/换货/物流轨迹。
- 多实例部署时需替换 SQLite 与内存限流为共享存储；单实例部署可直接使用。
- 本系统没有短信/微信支付/登录的沙箱联调用例（需要真实凭证）；核心签名、解密、金额校验与回调幂等已用单元测试覆盖。

## 免责声明

项目中的商品名称、功能宣称仅用于演示。功能水属于普通食品，不具有疾病预防或治疗功能；实际经营时宣传用语须符合《广告法》与《食品安全法》，不得宣称保健或治疗功效。开源使用本代码时的商业宣传责任由使用者自行承担。

---

## License

本项目基于 [MIT](LICENSE) 许可证开源。版权所有 © 2027 tj0120。
