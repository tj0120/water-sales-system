# 清泉功能水 · 互联网销售系统

功能水的线上销售系统，**一套代码覆盖手机 App、微信小程序、公众号 H5、网页端**，后端 Node.js，附带运营管理后台。

业务核心是「零售 + 定期订阅配送」：既能单次下单，也能设成每周/每两周/每月自动送水，随时暂停取消。

---

## 快速开始

```bash
npm run install:all   # 安装依赖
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

演示账号：

| 角色 | 手机号 | 密码 |
| --- | --- | --- |
| 管理员 | 13800000000 | admin123 |
| 顾客 | 13900000000 | 123456 |

---

## 功能范围

**前台（四端共用）**
- 首页：分类导航、轮播、订阅入口、商品推荐
- 商品：列表（分类/关键词/排序/分页）、详情、加购、立即购买
- 购物车：数量调整、库存校验、满 79 元免配送费提示
- 下单：地址选择、金额试算、订单备注
- 订单：列表（状态筛选）、详情、模拟支付、取消（自动回补库存）、确认收货
- 订阅：选商品定周期、费用预估、我的订阅（暂停/恢复/取消/立即配送一期）
- 账号：注册、登录、微信登录（小程序）、地址管理、昵称修改

**运营后台**
- 数据看板：成交额、订单数、订阅数、待发货、库存预警、7 日趋势、订单状态分布、热销 TOP5
- 商品管理：新增/编辑/上下架/库存调整（带流水）
- 订单管理：查询、详情、发货
- 订阅管理：查看全部订阅、手动跑批
- 用户管理：查询、启用/停用

---

## 技术栈

- 后端：Node.js 22 + Express 4（ESM）
- 数据库：`node:sqlite`（Node 内置，零外部依赖）
- 多端前端：uni-app 3 + Vue 3
- 管理后台：Vue 3 + Vue Router + Vite（无 UI 库）
- 鉴权：自签 HS256 Token + scrypt 密码哈希

---

## 构建与部署

```bash
npm run build:admin   # 后台 → admin/dist，后端自动挂 /admin
npm run build:h5      # 前台 → 发布到 server/public，后端自动挂 /
npm run build:mp      # 微信小程序 → app/dist/build/mp-weixin
npm run build:app     # App 资源（用 HBuilderX 打包安装包）
npm run build:all     # 后台 + H5 一起构建
```

微信小程序：用微信开发者工具导入 `app/dist/build/mp-weixin`，并把 `app/src/manifest.json` 里的 `appid` 换成自己的。

---

## 测试

```bash
npm test              # 54 项端到端检查（需后端已启动）
```

覆盖注册登录、权限隔离、购物车、下单扣库存、支付幂等、取消回补、订阅生成订单、跑批、伪造令牌拦截等。

---

## 文档

| 文件 | 内容 |
| --- | --- |
| [CLAUDE.md](CLAUDE.md) | 项目指令与代码约定（AI 助手优先读这个） |
| [docs/API.md](docs/API.md) | 完整接口文档 |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | 架构、数据模型与业务规则 |
| [docs/DEVELOPMENT.md](docs/DEVELOPMENT.md) | 二次开发指南 |

---

## 重要说明

当前是**可运行、已通过端到端测试的完整骨架**，但以下能力尚未接入真实服务：

- 支付为模拟流程，不会产生真实扣款
- 微信登录是桩实现，未接 `code2Session`
- 无短信验证码
- 无退款流程

上线前请阅读 `docs/DEVELOPMENT.md` 的「上线前必须处理的事」一节。

## 免责声明

项目中的商品名称、功能宣称仅用于演示。功能水属于普通食品，不具有疾病预防或治疗功能；实际经营时宣传用语须符合《广告法》与《食品安全法》，不得宣称保健或治疗功效。