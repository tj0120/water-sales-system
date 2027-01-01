# 贡献指南 Contributing

感谢你愿意为「清泉功能水 · 互联网销售系统」贡献力量！

## 行为准则

参与本项目即表示你同意遵循 [贡献者行为准则](CODE_OF_CONDUCT.md)。请友善、专业地沟通。

## 我们能接收什么贡献

- 🐛 修复 Bug 并附带回归测试
- ✨ 新功能（请先开 Issue 讨论再实现，避免返工）
- 📝 文档改进（Docs、API 说明、示例）
- 🧪 测试补充（单元 / 端到端）
- 🌐 多端适配（App / 小程序 / H5 / 网页）

## 开始之前

1. 阅读 [README.md](README.md) 和 [docs/](docs/)（重点是 [ARCHITECTURE.md](docs/ARCHITECTURE.md) 与 [API.md](docs/API.md)）。
2. 检查 [Issues](https://github.com/tj0120/water-sales-system/issues) 是否已有人在做相同的事。
3. 小改动可直接提 PR；较大的改动请先开 Issue 描述方案。

## 开发环境

```bash
npm run install:all   # 安装 server / app / admin 依赖
npm run seed          # 初始化演示数据
npm start             # 启动后端 http://localhost:3100
```

需要 Node.js >= 22.5（依赖 Node 内置 `node:sqlite`）。

## 代码约定（必须遵守）

1. **金额一律用「分」存储和传输**（整数），展示层才转元。
2. **所有数据库写操作走 `transaction()`**，支持嵌套事务（SAVEPOINT）。
3. **库存扣减必须用条件更新**：`UPDATE products SET stock = stock - ? WHERE id = ? AND stock >= ?`，再检查 `changes === 0`，禁止先查后改。
4. **订单必须存商品快照**（名称/价格/规格），商品改价不影响历史订单。
5. **下单、支付、取消、退款都要幂等**，不能重复回补库存。
6. **接口统一响应结构**：`{ success: true, data }` 与 `{ success: false, error: { code, message } }`。
7. **后台权限**：`/api/admin/*` 必须挂 `requireStaff` + `requirePermission`，写操作写审计日志。
8. 小程序端不能用 `window`/`document`/`localStorage`，统一用 `uni.*` + 条件编译。
9. **支付/退款状态只能走 service**：回调先验签、解密、核对金额，再走 `markPaidByOrderNo` / `settleWechatRefund`。
10. 不要提交密钥、开放 token、`water.db`、node_modules、构建产物。

## 提交流程

1. Fork 本仓库并创建分支：`git checkout -b feat/xxx`。
2. 修改代码，遵循上面的约定。
3. 新增接口同步更新 `docs/API.md`；改业务规则同步更新 `docs/ARCHITECTURE.md`；新增页面同步更新 `app/src/pages.json`。
4. 运行测试并保证全绿：

```bash
npm run test:unit     # 单元测试（无需启动服务）
npm start             # 启动后端
npm run test:e2e      # 端到端测试（需后端已启动）
```

5. 提交信息建议使用简洁的描述（如 `fix: 修复购物车并发超卖`、`feat: 接入微信支付回调`）。
6. 推送分支并创建 Pull Request，描述改动内容、测试结果与影响范围。

## 提交信息规范（Conventional Commits）

- `feat:` 新功能
- `fix:` 缺陷修复
- `docs:` 文档
- `test:` 测试
- `refactor:` 重构（不改变行为）
- `perf:` 性能
- `style:` 样式/格式
- `build:` 构建或依赖
- `chore:` 杂项

## 测试要求

- Bug 修复：附带能复现问题的测试。
- 新功能：附带覆盖主要链路的测试（优先 `server/test/` 下的 node:test 单测，或在 `scripts/feature-test.mjs` 的端到端）。
- 改动涉及微信支付 / 退款 / 校验码等安全模块时，保持并扩展对应的单测（`server/test/payment-wechat.test.mjs` 等）。

## 问题反馈

使用 [Issue 模板](.github/ISSUE_TEMPLATE/bug_report.md) 提交 Bug，请包含：复现步骤、期望行为、实际行为、环境（Node 版本 / 端类型）、相关日志。

## 征求同意

- 涉及**破坏性变更**（数据库结构、接口、状态机）的 PR 需要更充分的讨论和迁移说明。
- 涉及**支付资金安全**的改动需要额外保守，必须通过 code review 与测试双重把关。

再次感谢你的贡献！💧