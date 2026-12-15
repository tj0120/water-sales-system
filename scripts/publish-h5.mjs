/**
 * 把 uni-app 编译出的 H5 产物复制到 server/public，
 * 让后端在 http://localhost:3100/ 直接托管前台商城（公众号 H5 / 网页端同源访问）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, '..');
const src = path.join(root, 'app', 'dist', 'build', 'h5');
const dest = path.join(root, 'server', 'public');

if (!fs.existsSync(src)) {
  console.error(`未找到 H5 构建产物: ${src}`);
  console.error('请先执行 npm run build:h5（或 npm --prefix app run build:h5）');
  process.exit(1);
}

fs.rmSync(dest, { recursive: true, force: true });
fs.mkdirSync(dest, { recursive: true });
fs.cpSync(src, dest, { recursive: true });

const files = fs.readdirSync(dest);
console.log(`已发布 H5 到 ${dest}`);
console.log(`包含: ${files.join(', ')}`);
console.log('启动后端后访问 http://localhost:3100/ 即可打开前台商城');