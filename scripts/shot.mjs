/**
 * 精确视口截图：通过 Chrome DevTools Protocol 设置设备尺寸后截图，
 * 避免命令行 --window-size 在某些 headless 模式下不生效导致的假"溢出"。
 *
 * 用法：node scripts/shot.mjs <url> <outFile> [width] [height] [fullPage]
 * 前置：已启动带 --remote-debugging-port=9222 的 Chrome
 */
const URL_TARGET = process.argv[2] || 'http://localhost:5173/';
const OUT = process.argv[3] || '/tmp/shot.png';
const WIDTH = Number(process.argv[4] || 390);
const HEIGHT = Number(process.argv[5] || 844);
const FULL_PAGE = process.argv[6] === 'full';
const CDP = process.env.CDP_URL || 'http://localhost:9222';

import fs from 'node:fs';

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
  const target = await getTarget();
  const client = await connect(target.webSocketDebuggerUrl);

  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 2,
    mobile: true,
  });
  await client.send('Page.navigate', { url: URL_TARGET });
  await new Promise((r) => setTimeout(r, 5000));

  // 输出实际视口信息，便于核对
  const info = await client.send('Runtime.evaluate', {
    expression: `JSON.stringify({
      vw: document.documentElement.clientWidth,
      body: document.body.scrollWidth,
      root: getComputedStyle(document.documentElement).fontSize,
      title: document.title
    })`,
    returnByValue: true,
  });
  const meta = JSON.parse(info.result.value);
  console.log(`视口 ${meta.vw}px · body 宽 ${meta.body}px · 根字号 ${meta.root}`);

  const shotParams = { format: 'png', captureBeyondViewport: FULL_PAGE };
  if (FULL_PAGE) {
    const metrics = await client.send('Page.getLayoutMetrics');
    const content = metrics.cssContentSize || metrics.contentSize;
    shotParams.clip = {
      x: 0,
      y: 0,
      width: WIDTH,
      height: Math.min(content.height, 6000),
      scale: 1,
    };
  }

  const shot = await client.send('Page.captureScreenshot', shotParams);
  fs.writeFileSync(OUT, Buffer.from(shot.data, 'base64'));
  console.log(`已保存截图: ${OUT}`);

  client.close();
}

main().catch((err) => {
  console.error('截图失败:', err.message);
  process.exit(1);
});
