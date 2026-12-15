import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../config.js';

let db = null;
// 事务嵌套深度：内层事务复用外层事务，避免 SQLite 报「transaction within a transaction」
let txDepth = 0;
let savepointSeq = 0;

export function getDb() {
  if (db) return db;
  fs.mkdirSync(path.dirname(config.dbFile), { recursive: true });
  db = new DatabaseSync(config.dbFile);
  db.exec('PRAGMA journal_mode = WAL;');
  db.exec('PRAGMA foreign_keys = ON;');
  migrate(db);
  return db;
}

function migrate(database) {
  const schemaPath = path.join(path.dirname(fileURLToPath(import.meta.url)), 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  database.exec(sql);
  // 补列/回填/建唯一索引整体放入事务：失败时不会留下半迁移状态
  database.exec('BEGIN IMMEDIATE');
  try {
    applyColumnMigrations(database);
    database.exec('COMMIT');
  } catch (err) {
    try {
      database.exec('ROLLBACK');
    } catch {
      /* 保留原始迁移异常 */
    }
    throw err;
  }
}

/**
 * 轻量字段迁移：schema.sql 使用 CREATE TABLE IF NOT EXISTS，不会给已有表补列。
 * 这里按「缺什么补什么」幂等执行，保证旧 water.db 升级后也能直接运行。
 */
const COLUMN_MIGRATIONS = [
  ['users', 'token_version', 'INTEGER NOT NULL DEFAULT 0'],
  ['orders', 'paid_via', "TEXT NOT NULL DEFAULT ''"],
  ['orders', 'transaction_id', 'TEXT'],
  ['orders', 'expire_at', 'TEXT'],
  ['orders', 'cancel_reason', "TEXT NOT NULL DEFAULT ''"],
  ['orders', 'refund_status', "TEXT NOT NULL DEFAULT ''"],
  ['orders', 'refund_amount', 'INTEGER NOT NULL DEFAULT 0'],
  ['orders', 'refund_reason', "TEXT NOT NULL DEFAULT ''"],
  ['orders', 'refund_reject_reason', "TEXT NOT NULL DEFAULT ''"],
  ['orders', 'refund_id', 'TEXT'],
  ['orders', 'refund_requested_at', 'TEXT'],
  ['orders', 'refunded_at', 'TEXT'],
];

function applyColumnMigrations(database) {
  for (const [table, column, ddl] of COLUMN_MIGRATIONS) {
    const columns = database.prepare(`PRAGMA table_info(${table})`).all();
    if (!columns.some((c) => c.name === column)) {
      database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    }
  }
  // 为旧订单补齐支付截止时间，并按配置的时长回填
  const minutes = Math.max(1, Math.floor(Number(config.orderExpireMinutes) || 30));
  database
    .prepare(
      `UPDATE orders SET expire_at = datetime(created_at, '+' || ? || ' minutes')
       WHERE expire_at IS NULL AND status = 'pending'`,
    )
    .run(minutes);
  database.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_orders_transaction_unique
       ON orders(transaction_id) WHERE transaction_id IS NOT NULL AND transaction_id <> ''`,
  );
  // 旧版接口曾信任前端 openid，可能留下重复绑定。建唯一索引前保留最早账号，
  // 清空其余重复绑定并记录，避免升级启动直接因 UNIQUE constraint 失败。
  const duplicateOpenids = database
    .prepare(
      `SELECT openid, GROUP_CONCAT(id) AS ids FROM users
       WHERE openid IS NOT NULL AND openid <> ''
       GROUP BY openid HAVING COUNT(*) > 1`,
    )
    .all();
  for (const row of duplicateOpenids) {
    const ids = String(row.ids)
      .split(',')
      .map(Number)
      .sort((a, b) => a - b);
    const keep = ids.shift();
    if (ids.length > 0) {
      database
        .prepare(`UPDATE users SET openid = NULL WHERE id IN (${ids.map(() => '?').join(',')})`)
        .run(...ids);
      console.warn(
        `[db] 发现重复 openid，已保留用户 ${keep} 的绑定，清空用户 ${ids.join(',')} 的重复 openid`,
      );
    }
  }
  database.exec(
    `CREATE UNIQUE INDEX IF NOT EXISTS idx_users_openid_unique
       ON users(openid) WHERE openid IS NOT NULL AND openid <> ''`,
  );
  database.exec('CREATE INDEX IF NOT EXISTS idx_orders_refund ON orders(refund_status)');
}

/**
 * 事务包装：回调内抛错则整体回滚。
 * 支持嵌套调用——内层不重复 BEGIN，由最外层统一提交/回滚。
 */
export function transaction(fn) {
  const database = getDb();
  if (txDepth > 0) {
    // 内层用 SAVEPOINT：即使调用方 catch 了内层异常后继续执行外层事务，
    // 失败子操作的部分写入也必须完整回滚，不能“带伤”提交。
    const savepoint = `sp_${++savepointSeq}`;
    database.exec(`SAVEPOINT ${savepoint}`);
    txDepth += 1;
    try {
      const result = fn(database);
      database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      return result;
    } catch (err) {
      try {
        database.exec(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        database.exec(`RELEASE SAVEPOINT ${savepoint}`);
      } catch {
        /* 保留原始业务异常 */
      }
      throw err;
    } finally {
      txDepth -= 1;
    }
  }

  database.exec('BEGIN IMMEDIATE');
  txDepth = 1;
  try {
    const result = fn(database);
    database.exec('COMMIT');
    return result;
  } catch (err) {
    database.exec('ROLLBACK');
    throw err;
  } finally {
    txDepth = 0;
  }
}

export function closeDb() {
  if (db) {
    db.close();
    db = null;
    txDepth = 0;
    savepointSeq = 0;
  }
}

export default getDb;
