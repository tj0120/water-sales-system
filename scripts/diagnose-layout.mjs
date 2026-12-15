/**
 * 布局诊断：通过 Chrome DevTools Protocol 打开页面，
 * 找出所有右边界超出视口的元素，用于定位横向溢出根因。
 *
 * 用法：node scripts/diagnose-layout.mjs [url] [deviceWidth]
 * 前置：已启动带 --remote-debugging-port=9222 的 Chrome
 */
const URL_TARGET = process.argv[2] || 'http://localhost:5173/';
const WIDTH = Number(process.argv[3] || 390);
const CDP = process.env.CDP_URL || 'http://localhost:9222';

async function getTarget() {
  const res = await fetch(`${CDP}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' });
  if (!res.ok) {
    // 兼容不同版本：退回到 list 的第一个页面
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

const MEASURE_SCRIPT = `(() => {
  const vw = document.documentElement.clientWidth;
  const all = [...document.querySelectorAll('body *')];
  const offenders = [];
  for (const el of all) {
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) continue;
    if (r.right > vw + 1 || r.left < -1) {
      offenders.push({
        tag: el.tagName.toLowerCase(),
        cls: (typeof el.className === 'string' ? el.className : '').slice(0, 60),
        left: Math.round(r.left),
        right: Math.round(r.right),
        width: Math.round(r.width),
      });
    }
  }
  return JSON.stringify({
    viewport: vw,
    bodyScrollWidth: document.body.scrollWidth,
    htmlScrollWidth: document.documentElement.scrollWidth,
    rootFontSize: getComputedStyle(document.documentElement).fontSize,
    offenderCount: offenders.length,
    offenders: offenders.slice(0, 25),
  }, null, 2);
})()`;

async function main() {
  const target = await getTarget();
  const client = await connect(target.webSocketDebuggerUrl);

  await client.send('Page.enable');
  await client.send('Runtime.enable');
  await client.send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await client.send('Page.navigate', { url: URL_TARGET });
  // 等待渲染与接口返回
  await new Promise((r) => setTimeout(r, 4500));

  const result = await client.send('Runtime.evaluate', {
    expression: MEASURE_SCRIPT,
    returnByValue: true,
  });

  const data = JSON.parse(result.result.value);
  console.log(`目标地址: ${URL_TARGET}`);
  console.log(`视口宽度: ${data.viewport}  body 滚动宽度: ${data.bodyScrollWidth}  根字号: ${data.rootFontSize}`);
  console.log(`溢出元素数: ${data.offenderCount}\n`);
  if (data.offenderCount > 0) {
    console.log('元素'.padEnd(10), 'left'.padStart(6), 'right'.padStart(6), 'width'.padStart(6), ' class');
    for (const o of data.offenders) {
      console.log(
        o.tag.padEnd(10),
        String(o.left).padStart(6),
        String(o.right).padStart(6),
        String(o.width).padStart(6),
        ` ${o.cls}`,
      );
    }
  } else {
    console.log('未发现横向溢出 ✓');
  }

  client.close();
}

main().catch((err) => {
  console.error('诊断失败:', err.message);
  process.exit(1);
});
