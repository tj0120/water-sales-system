import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'water-migration-'));
const dbFile = path.join(tmpDir, 'old.db');
process.env.DB_FILE = dbFile;

// 模拟旧版 users 表：没有 token_version，且有两个重复的非空 openid
const legacy = new DatabaseSync(dbFile);
legacy.exec(`
  CREATE TABLE users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phone TEXT NOT NULL UNIQUE,
    nickname TEXT NOT NULL DEFAULT '',
    avatar TEXT NOT NULL DEFAULT '',
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL DEFAULT 'customer',
    status TEXT NOT NULL DEFAULT 'active',
    channel TEXT NOT NULL DEFAULT 'h5',
    openid TEXT,
    created_at TEXT NOT NULL DEFAULT (datetime('now'))
  );
  CREATE INDEX idx_users_openid ON users(openid);
  INSERT INTO users (phone, nickname, password_hash, openid) VALUES ('13900000001', '旧用户一', 'x', 'same-openid');
  INSERT INTO users (phone, nickname, password_hash, openid) VALUES ('13900000002', '旧用户二', 'x', 'same-openid');
  INSERT INTO users (phone, nickname, password_hash, openid) VALUES ('13900000003', '旧用户三', 'x', NULL);
`);
legacy.close();

const { getDb, closeDb } = await import('../src/db/index.js');
const db = getDb();

after(() => {
  closeDb();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('旧库升级自动补列/建新表，重复 openid 不再导致启动失败', () => {
  const userColumns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
  assert.ok(userColumns.includes('token_version'));
  const orderColumns = db.prepare('PRAGMA table_info(orders)').all().map((c) => c.name);
  for (const name of ['paid_via', 'transaction_id', 'expire_at', 'refund_status', 'refund_amount', 'refund_id']) {
    assert.ok(orderColumns.includes(name), `旧库应自动补齐 orders.${name}`);
  }
  const tables = db
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table'")
    .all()
    .map((r) => r.name);
  assert.ok(tables.includes('verification_codes'));
  assert.ok(tables.includes('admin_audit_logs'));
  assert.ok(tables.includes('subscriptions'));
  assert.ok(tables.includes('job_runs'));

  const users = db.prepare('SELECT id, phone, openid FROM users ORDER BY id').all();
  assert.equal(users[0].openid, 'same-openid', '保留最早用户的绑定');
  assert.equal(users[1].openid, null, '重复绑定应被清空而不是让启动失败');
  assert.equal(users[2].openid, null);
  // 唯一索引建立后，再插入重复 openid 应被数据库拒绝
  assert.throws(() =>
    db
      .prepare("INSERT INTO users (phone, password_hash, openid) VALUES ('13900000004', 'x', 'same-openid')")
      .run(),
  );
});
