/**
 * 后台登录并截图：注入管理员令牌后打开看板，验证后台能加载真实数据。
 * 用法：node scripts/admin-shot.mjs [baseUrl] [outFile] [route]
 * 前置：已启动带 --remote-debugging-port=9222 的 Chrome
 */
import fs from 'node:fs';

const BASE = process.argv[2] || 'http://localhost:3100';
const OUT = process.argv[3] || '/tmp/admin-dash.png';
const ROUTE = process.argv[4] || '/';
const CDP = process.env.CDP_URL || 'http://localhost:9222';

async function getTarget() {
  const res = await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
  if (!res.ok) {
    const list = await (await fetch(`${CDP}/json/list`)).json();
    const page = list.find((t) => t.type === 'page');
    if (!page) throw new Error('没有可用的页面目标');
    return page;
  }
  return res.json();
}

function connect(wsUrl) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(wsUrl);
    let id = 0;
    const pending = new Map();

    ws.addEventListener('open', () => {
      resolve({
        send(method, params = {}) {
          id += 1;
          const msgId = id;
          ws.send(JSON.stringify({ id: msgId, method, params }));
          return new Promise((res, rej) => {
            pending.set(msgId, { res, rej });
            setTimeout(() => {
              if (pending.has(msgId)) {
                pending.delete(msgId);
                rej(new Error(`CDP 超时: ${method}`));
              }
            }, 30000);
          });
        },
        close: () => ws.close(),
      });
    });

    ws.addEventListener('message', (event) => {
      const msg = JSON.parse(event.data);
      if (msg.id && pending.has(msg.id)) {
        const { res, rej } = pending.get(msg.id);
        pending.delete(msg.id);
        if (msg.error) rej(new Error(msg.error.message));
        else res(msg.result);
      }
    });

    ws.addEventListener('error', () => reject(new Error('WebSocket 连接失败')));
  });
}

async function main() {
  // 先登录拿真实令牌
  const loginRes = await fetch(`${BASE}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ phone: '13800000000', password: 'admin123' }),
  });
  const loginBody = await loginRes.json();
  if (!loginBody?.success) throw new Error('管理员登录失败');
  const token = loginBody.data.token;
  const role = loginBody.data.user.role;
  const userId = loginBody.data.user.id;
  console.log(`管理员登录成功: ${loginBody.data.user.nickname}`);

  const target = await getTarget();
  const client = await connect(target.webSocketDebuggerUrl);
  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 980,
    deviceScaleFactor: 1.5,
    mobile: false,
  });

  // 先打开同源页面，写入令牌，再跳转到目标路由
  await client.send('Page.navigate', { url: `${BASE}/admin/` });
  await new Promise((r) => setTimeout(r, 2200));

  await client.send('Runtime.evaluate', {
    expression: `
      localStorage.setItem('admin_token', ${JSON.stringify(token)});
      localStorage.setItem('admin_name', '运营管理员');
      localStorage.setItem('admin_role', ${JSON.stringify(role)});
      localStorage.setItem('admin_user_id', ${JSON.stringify(String(userId))});
      location.hash = '#${ROUTE}';
      location.reload();
    `,
  });
  await new Promise((r) => setTimeout(r, 5500));

  const probe = await client.send('Runtime.evaluate', {
    expression: `JSON.stringify({
      hash: location.hash,
      hasLogin: document.body.innerText.includes('运营后台'),
      cards: document.querySelectorAll('.card').length,
      rows: document.querySelectorAll('tbody tr').length,
      text: document.body.innerText.slice(0, 200)
    })`,
    returnByValue: true,
  });
  console.log('页面状态:', probe.result.value);

  const shot = await client.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: true,
    clip: (await client.send('Page.getLayoutMetrics')).cssContentSize
      ? {
          x: 0,
          y: 0,
          width: 1440,
          height: Math.min((await client.send('Page.getLayoutMetrics')).cssContentSize.height, 4000),
          scale: 1,
        }
      : undefined,
  });
  fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log(`已保存截图: ${OUT}`);
  client.close();
}

main().catch((err) => {
  console.error('失败:', err.message);
  process.exit(1);
});
