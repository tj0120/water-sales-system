/**
 * 数据库重置：删除数据文件后重新建表并灌入演示数据。
 * 仅用于开发环境，会丢失全部业务数据。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dataDir = path.resolve(__dirname, '../../data');
const files = ['water.db', 'water.db-wal', 'water.db-shm'];

let removed = 0;
for (const name of files) {
  const full = path.join(dataDir, name);
  if (fs.existsSync(full)) {
    fs.unlinkSync(full);
    removed += 1;
  }
}
console.log(`已清理数据库文件 ${removed} 个`);

const { seed } = await import('./seed.js');
const result = seed({ force: true });
console.log(`数据库已重建: ${JSON.stringify(result, null, 2)}`);