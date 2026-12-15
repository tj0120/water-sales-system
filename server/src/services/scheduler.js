import config from '../config.js';
import { transaction } from '../db/index.js';
import { runDueSubscriptions } from './subscription.js';
import { expirePendingOrders } from './order.js';

const JOB_NAME = 'subscription_daily';
const CHECK_INTERVAL_MS = 60 * 60 * 1000; // 每小时检查一次是否到期

function todayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/**
 * 执行当日订阅跑批。
 * 用 job_runs 表的唯一索引做幂等保护，服务重启后不会重复生成订单。
 */
export function runDailyJob(force = false) {
  const date = todayStr();
  const result = transaction((tx) => {
    const existing = tx
      .prepare('SELECT id FROM job_runs WHERE job_name = ? AND run_date = ?')
      .get(JOB_NAME, date);
    if (existing && !force) {
      return { skipped: true, reason: '今日已执行', date };
    }

    const runResult = runDueSubscriptions(date);
    const summary = JSON.stringify({
      total: runResult.total,
      created: runResult.created.length,
      failed: runResult.failed.length,
    });
    if (existing) {
      tx.prepare("UPDATE job_runs SET result = ?, created_at = datetime('now') WHERE id = ?").run(
        summary,
        existing.id,
      );
    } else {
      tx.prepare('INSERT INTO job_runs (job_name, run_date, result) VALUES (?, ?, ?)').run(
        JOB_NAME,
        date,
        summary,
      );
    }
    return { skipped: false, ...runResult };
  });
  if (result.skipped) return result;
  console.log(`[scheduler] ${date} 订阅跑批完成: 到期 ${result.total}, 生成订单 ${result.created.length}, 失败 ${result.failed.length}`);
  return result;
}

/** 启动调度器：立即跑一次，之后每小时检查 */
export function startSubscriptionScheduler() {
  try {
    runDailyJob();
  } catch (err) {
    console.error('[scheduler] 首次跑批失败:', err.message);
  }
  const timer = setInterval(() => {
    try {
      runDailyJob();
    } catch (err) {
      console.error('[scheduler] 跑批失败:', err.message);
    }
  }, CHECK_INTERVAL_MS);
  timer.unref?.();
  return timer;
}

/** 扫描超时未支付订单并自动关单；单次最多处理 orderExpiryBatchSize 条 */
export function expireOrdersOnce() {
  const result = expirePendingOrders();
  if (result.expired.length > 0) {
    console.log(`[scheduler] 已关闭 ${result.expired.length} 笔超时未支付订单`);
  }
  return result;
}

/** 订单超时扫描器：启动立即跑一次，之后按配置间隔运行（默认 60 秒） */
export function startOrderExpiryScheduler() {
  try {
    expireOrdersOnce();
  } catch (err) {
    console.error('[scheduler] 首次扫描超时订单失败:', err.message);
  }
  const timer = setInterval(() => {
    try {
      expireOrdersOnce();
    } catch (err) {
      console.error('[scheduler] 扫描超时订单失败:', err.message);
    }
  }, config.orderExpiryScanSeconds * 1000);
  timer.unref?.();
  return timer;
}
