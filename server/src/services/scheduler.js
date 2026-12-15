import { getDb } from '../db/index.js';
import { runDueSubscriptions } from './subscription.js';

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
  const db = getDb();
  const date = todayStr();
  const existing = db
    .prepare('SELECT id FROM job_runs WHERE job_name = ? AND run_date = ?')
    .get(JOB_NAME, date);
  if (existing && !force) {
    return { skipped: true, reason: '今日已执行', date };
  }

  const result = runDueSubscriptions(date);
  const summary = JSON.stringify({ total: result.total, created: result.created.length, failed: result.failed.length });
  if (existing) {
    db.prepare('UPDATE job_runs SET result = ?, created_at = datetime(\'now\') WHERE id = ?').run(
      summary,
      existing.id,
    );
  } else {
    db.prepare('INSERT INTO job_runs (job_name, run_date, result) VALUES (?, ?, ?)').run(JOB_NAME, date, summary);
  }
  console.log(`[scheduler] ${date} 订阅跑批完成: 到期 ${result.total}, 生成订单 ${result.created.length}, 失败 ${result.failed.length}`);
  return { skipped: false, ...result };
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