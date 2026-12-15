import express from 'express';
import cors from 'cors';
import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import config, { assertRuntimeConfig } from './config.js';
import { getDb } from './db/index.js';
import { notFoundHandler, errorHandler } from './middleware/error.js';
import { ok, badRequest } from './lib/http.js';
import catalogRoutes from './routes/catalog.js';
import authRoutes from './routes/auth.js';
import addressRoutes from './routes/addresses.js';
import cartRoutes from './routes/cart.js';
import orderRoutes from './routes/orders.js';
import subscriptionRoutes from './routes/subscriptions.js';
import adminRoutes from './routes/admin.js';
import paymentRoutes from './routes/payments.js';
import { runDueSubscriptions } from './services/subscription.js';
import { startSubscriptionScheduler, startOrderExpiryScheduler } from './services/scheduler.js';
import { requireStaff } from './middleware/auth.js';
import { requirePermission } from './middleware/permission.js';
import { rateLimit } from './middleware/rate-limit.js';
import { writeAudit } from './lib/audit.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp() {
  const app = express();
  app.set('trust proxy', config.trustProxy);
  app.use(cors(config.corsOrigins.length ? { origin: config.corsOrigins } : undefined));
  // 保留原始报文给微信支付回调验签；同时把上传图片的 JSON 上限放宽到 4MB
  app.use(
    express.json({
      limit: '4mb',
      verify: (req, res, buf) => {
        req.rawBody = buf;
      },
    }),
  );
  app.use(express.urlencoded({ extended: true }));
  app.use(
    '/api',
    rateLimit({
      scope: 'api',
      windowMs: 60 * 1000,
      max: 600,
      message: '请求过于频繁，请稍后重试',
      // 微信支付回调由微信服务器发起，不能因同 IP 批量通知被误限流
      skip: (req) =>
        req.path.startsWith('/payments/wechat/') || req.path.startsWith('/api/payments/wechat/'),
    }),
  );

  // 静态资源：演示用图片与前台页面
  app.use('/static', express.static(path.join(config.projectRoot, 'assets')));
  app.use('/uploads', express.static(path.join(config.projectRoot, 'server', 'data', 'uploads')));

  app.get('/api/health', (req, res) =>
    ok(res, {
      status: 'up',
      time: new Date().toISOString(),
      paymentMode: config.paymentMode,
      wechatLoginMode: config.wechatLogin.mode,
      smsMode: config.sms.mode,
      orderExpireMinutes: config.orderExpireMinutes,
    }),
  );

  app.use('/api', catalogRoutes);
  app.use('/api/auth', authRoutes);
  app.use('/api/addresses', addressRoutes);
  app.use('/api/cart', cartRoutes);
  app.use('/api/orders', orderRoutes);
  app.use('/api/subscriptions', subscriptionRoutes);
  app.use('/api/admin', adminRoutes);
  app.use('/api/payments', paymentRoutes);

  // 手动触发订阅跑批，便于演示与运维补偿
  app.post(
    '/api/jobs/run-subscriptions',
    requireStaff,
    requirePermission('subscriptions:write'),
    async (req, res, next) => {
    try {
      const date = req.body?.date;
      if (date !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
        return next(badRequest('date 格式应为 YYYY-MM-DD'));
      }
      if (date) {
        const [y, m, d] = String(date).split('-').map(Number);
        const parsed = new Date(y, m - 1, d);
        if (parsed.getFullYear() !== y || parsed.getMonth() !== m - 1 || parsed.getDate() !== d) {
          return next(badRequest('date 不是有效日期'));
        }
      }
      const result = runDueSubscriptions(date);
      writeAudit(req, 'subscription.run_batch', {
        targetType: 'subscription',
        detail: { date: result.date, total: result.total, created: result.created.length, failed: result.failed.length },
      });
      return ok(res, {
        date: result.date,
        total: result.total,
        created: result.created.length,
        failed: result.failed.length,
        failedDetails: result.failed,
      });
    } catch (err) {
      return next(err);
    }
    },
  );

  // 管理后台静态页面
  const adminDist = path.join(config.projectRoot, 'admin', 'dist');
  if (fs.existsSync(adminDist)) {
    app.use('/admin', express.static(adminDist));
    app.get('/admin/*', (req, res) => res.sendFile(path.join(adminDist, 'index.html')));
  } else {
    app.get('/admin', (req, res) =>
      res
        .status(503)
        .type('text/plain')
        .send('管理后台尚未构建。请在 admin 目录执行 npm install && npm run build'),
    );
  }

  // 前台商城（H5 / 网页端）：由 scripts/publish-h5.mjs 把 uni-app 构建产物复制到 server/public
  const webDist = path.join(config.projectRoot, 'server', 'public');
  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist));
    // 前端使用 hash 路由，这里只需兜底到首页
    app.get('/', (req, res) => res.sendFile(path.join(webDist, 'index.html')));
  } else {
    app.get('/', (req, res) =>
      res
        .status(200)
        .type('text/html')
        .send(
          `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>清泉功能水</title>
           <style>body{font-family:-apple-system,"PingFang SC",sans-serif;max-width:640px;margin:80px auto;padding:0 24px;line-height:1.9;color:#0f172a}
           code{background:#f1f5f9;padding:2px 6px;border-radius:4px}a{color:#0284c7}</style></head><body>
           <h2>清泉功能水 · 后端服务运行中</h2>
           <p>接口地址：<a href="/api/health">/api/health</a>　运营后台：<a href="/admin">/admin</a></p>
           <p>前台商城尚未构建。执行 <code>npm run build:h5</code> 后重启服务，即可在根路径访问。</p>
           <p>开发模式请另开终端执行 <code>npm run dev:app</code>，默认 <code>http://localhost:5173</code>。</p>
           </body></html>`,
        ),
    );
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}

const isDirectRun = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  assertRuntimeConfig();
  getDb();
  const app = createApp();
  app.listen(config.port, () => {
    console.log(`\n功能水销售系统后端已启动`);
    console.log(`  接口地址: http://localhost:${config.port}/api`);
    console.log(`  管理后台: http://localhost:${config.port}/admin`);
    console.log(`  数据库:   ${config.dbFile}`);
    console.log(`  支付模式: ${config.paymentMode}\n`);
    startSubscriptionScheduler();
    startOrderExpiryScheduler();
  });
}

export default createApp;
