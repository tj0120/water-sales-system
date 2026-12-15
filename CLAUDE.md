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
├── docs/
│   ├── API.md                # 完整接口文档
│   ├── ARCHITECTURE.md       # 架构与业务规则说明
│   └── DEVELOPMENT.md        # 二次开发指南
├── server/                   # 后端服务
│   ├── src/
│   │   ├── server.js         # 入口：挂载路由与静态资源
│   │   ├── config.js         # 端口、密钥、支付模式
│   │   ├── db/
│   │   │   ├── index.js      # 连接、迁移、嵌套事务封装
│   │   │   ├── schema.sql    # 全部表结构
│   │   │   └── seed.js       # 演示数据
│   │   ├── lib/              # auth.js（令牌/密码）、http.js（响应/校验）
│   │   ├── middleware/       # auth.js（登录/管理员鉴权）、error.js
│   │   ├── routes/           # catalog / auth / addresses / cart / orders / subscriptions / admin
│   │   └── services/         # order.js（下单核心）、subscription.js、scheduler.js
│   └── data/water.db         # SQLite 数据文件（已 gitignore）
├── app/                      # uni-app 多端前端
│   ├── src/
│   │   ├── pages.json        # 页面路由与 tabBar
│   │   ├── manifest.json     # 多端打包配置
│   │   ├── App.vue           # 全局样式变量
│   │   ├── pages/            # 14 个页面
│   │   ├── utils/            # request.js（接口层）、format.js
│   │   └── store/            # 轻量全局状态
│   └── dist/build/           # 编译产物（mp-weixin / h5）
├── admin/                    # 运营管理后台
│   └── src/
│       ├── api.js            # 后台接口封装
│       └── views/            # 看板 / 商品 / 订单 / 订阅 / 用户
├── assets/                   # SVG 商品图与横幅
└── scripts/                  # 素材生成、冒烟测试、页面截图与布局诊断
```

---

## 启动与验证

```bash
# 1. 安装依赖（首次）
npm run install:all

# 2. 初始化演示数据（含 10 个商品、管理员与样例用户）
npm run seed

# 3. 启动后端（同时托管管理后台）
npm start
#   API      http://localhost:3100/api
#   后台      http://localhost:3100/admin
#   前台商城  http://localhost:3100/  （H5 构建产物存在时自动托管）

# 4. 另开终端启动多端前端开发服务
npm run dev:app        # H5，默认 http://localhost:5173
npm run build:mp       # 编译微信小程序到 app/dist/build/mp-weixin

# 5. 端到端验证（需后端已启动）
npm test
```

**演示账号**

| 角色 | 手机号 | 密码 | 用途 |
| --- | --- | --- | --- |
| 管理员 | 13800000000 | admin123 | 登录 `/admin` 运营后台 |
| 顾客 | 13900000000 | 123456 | 前台商城下单、订阅 |

---

## 代码约定（修改代码前必读）

1. **金额一律用「分」存储和传输**，整数。只有展示层用 `formatMoney` / `yuan` 转成元。新增字段不要用浮点。
2. **所有数据库写操作走 `transaction()`**（`server/src/db/index.js`）。它支持嵌套：内层事务复用外层，不会重复 `BEGIN`。
3. **库存扣减必须用条件更新**：`UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?`，再检查 `changes === 0` 判定是否抢占失败。不要先查后改，会有并发超卖。
4. **订单必须存商品快照**（`order_items` 里存 `product_name`、`price`、`spec`），商品改价不影响历史订单。
5. **下单、支付、取消都要幂等**：重复支付返回 `alreadyPaid: true`，取消已取消的订单返回 `alreadyCancelled: true`，不重复回补库存。
6. **接口统一响应结构**：成功 `{ success: true, data }`，失败 `{ success: false, error: { code, message } }`。新增接口复用 `ok()` 与 `ApiError`。
7. **权限分三层**：`optionalAuth`（游客可浏览商品）、`requireAuth`（用户操作）、`requireAdmin`（后台接口）。新增 `/api/admin/*` 路由必须挂 `requireAdmin`。
8. **小程序端不能用 `window`/`document`/`localStorage`**，统一用 `uni.*`。条件编译用 `// #ifdef MP-WEIXIN`、`// #ifdef H5`、`// #ifdef APP-PLUS`。
9. **后台前端与管理端接口路径**固定 `/api/admin/*`，前台接口不带 `admin` 前缀，改动时两边要同步。

---

## 订阅配送机制（最容易改错的部分）

- 订阅表存 `cycle`（`weekly`/`biweekly`/`monthly`）和 `next_run_date`（下次生成订单的日期，`YYYY-MM-DD`）。
- `services/subscription.js` 的 `generateOrderForSubscription()` 生成一张**待支付**订单，然后把 `next_run_date` 推进一个周期，并让 `delivered_count + 1`。
- `services/scheduler.js` 每日跑批：查 `next_run_date <= 今天` 且 `status = 'active'` 的订阅，逐条生成订单。用 `job_runs` 表唯一索引做幂等，重启不会重复生成。
- **订阅不预扣款**：每次生成订单后用户自行支付，因此「订阅」不是自动续费，产品文案也不要说成自动扣款。
- 恢复暂停的订阅时，若 `next_run_date` 已过期，要顺延到未来，避免一次性补发多期订单。

---

## 已知边界与待补能力

当前是**可运行、可演示、已通过端到端测试**的完整骨架，以下属于未实现部分，二次开发时应优先补齐：

1. **支付是模拟的**。`POST /api/orders/:id/pay` 直接把订单标记为已支付，没有接真实支付网关。接入微信支付/支付宝时需要：统一下单 → 返回支付参数 → 接收异步回调验签 → 用订单号做幂等。
2. **短信验证码未接入**。注册登录只用手机号 + 密码，没有验证码校验与频率限制。
3. **微信登录是桩实现**。`POST /api/auth/wechat` 直接把前端传来的 `openid` 当身份，真实环境必须由后端用 `code` 调微信接口换取 `openid`，且不能信任前端传值。
4. **无库存并发压测**。条件更新已防超卖，但未做高并发验证。
5. **后台无角色细分**。只有 `admin` 一个角色，没有运营/客服/仓管权限区分，也没有操作审计日志。
6. **商品图片走本地 `/static`**。没有对象存储上传能力，后台新增商品需手填图片路径。
7. **无退款流程**。取消订单只回补库存，不涉及退款。
8. **未做小程序审核相关配置**。`appid` 为 `touristappid`，需替换为真实 AppID；服务器域名需在小程序后台配置。

---

## 修改代码时的要求

- 改接口时**同步更新 `docs/API.md`**，这是唯一的接口契约来源。
- 改业务规则（尤其是库存、金额、订阅周期）时**同步更新 `docs/ARCHITECTURE.md`** 对应章节。
- 新增页面要同时改 `app/src/pages.json`，否则小程序端不会编译进去。
- 改完跑 `npm test`（54 项端到端检查），全绿再交付。只改后台样式可跳过。
- 数据库结构变更写在 `schema.sql` 并保持 `CREATE TABLE IF NOT EXISTS` 幂等；本项目没有迁移框架，改字段需手动处理已有数据文件。

---

## 常用调试

```bash
# 重置数据库（清空后重新灌演示数据）
npm run reset

# 手动触发订阅跑批（也可在后台「订阅管理」点按钮）
curl -X POST http://localhost:3100/api/jobs/run-subscriptions -H 'Content-Type: application/json' -d '{}'

# 页面渲染检查（需先启动 Chrome 远程调试）
node scripts/diagnose-layout.mjs http://localhost:5173/ 390
node scripts/shot.mjs http://localhost:5173/ /tmp/home.png 390 844 full
```