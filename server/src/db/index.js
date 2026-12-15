import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import config from '../config.js';

let db = null;
// 事务嵌套深度：内层事务复用外层事务，避免 SQLite 报「transaction within a transaction」
let txDepth = 0;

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
  const schemaPath = path.join(path.dirname(new URL(import.meta.url).pathname), 'schema.sql');
  const sql = fs.readFileSync(schemaPath, 'utf8');
  database.exec(sql);
}

/**
 * 事务包装：回调内抛错则整体回滚。
 * 支持嵌套调用——内层不重复 BEGIN，由最外层统一提交/回滚。
 */
export function transaction(fn) {
  const database = getDb();
  if (txDepth > 0) {
    txDepth += 1;
    try {
      return fn(database);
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
  }
}

export default getDb;