/**
 * 生成演示用商品图与横幅（纯 SVG，无外部依赖）。
 * 运行：node scripts/gen-assets.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || 'assets');
fs.mkdirSync(OUT, { recursive: true });

/** 生成一张水樽/瓶身插画卡片 */
function productSvg({ from, to, accent, label, sub }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="600" viewBox="0 0 600 600">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${from}"/>
      <stop offset="100%" stop-color="${to}"/>
    </linearGradient>
    <linearGradient id="bottle" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.95"/>
      <stop offset="55%" stop-color="${accent}" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0.85"/>
    </linearGradient>
    <radialGradient id="glow" cx="0.5" cy="0.35" r="0.6">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="600" height="600" fill="url(#bg)"/>
  <circle cx="300" cy="230" r="190" fill="url(#glow)"/>
  <ellipse cx="300" cy="512" rx="112" ry="20" fill="#000" opacity="0.10"/>
  <!-- 瓶盖 -->
  <rect x="272" y="150" width="56" height="34" rx="8" fill="${accent}" opacity="0.9"/>
  <!-- 瓶颈 -->
  <path d="M282 184 h36 v34 c0 6 26 20 26 46 v186 c0 22 -18 34 -44 34 h-0 c-26 0 -44 -12 -44 -34 V264 c0 -26 26 -40 26 -46 z"
        fill="url(#bottle)" stroke="#ffffff" stroke-opacity="0.75" stroke-width="3"/>
  <!-- 标签 -->
  <rect x="234" y="300" width="132" height="112" rx="10" fill="#ffffff" opacity="0.94"/>
  <rect x="252" y="322" width="96" height="9" rx="4.5" fill="${accent}" opacity="0.9"/>
  <rect x="252" y="344" width="70" height="7" rx="3.5" fill="#0f172a" opacity="0.30"/>
  <rect x="252" y="362" width="84" height="7" rx="3.5" fill="#0f172a" opacity="0.18"/>
  <rect x="252" y="386" width="46" height="12" rx="6" fill="${accent}" opacity="0.55"/>
  <!-- 气泡 -->
  <circle cx="270" cy="258" r="6" fill="#fff" opacity="0.55"/>
  <circle cx="322" cy="284" r="9" fill="#fff" opacity="0.4"/>
  <circle cx="286" cy="430" r="7" fill="#fff" opacity="0.35"/>
  <text x="300" y="556" text-anchor="middle" font-family="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
        font-size="30" font-weight="700" fill="#0f172a" opacity="0.82">${label}</text>
  <text x="300" y="584" text-anchor="middle" font-family="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
        font-size="17" fill="#0f172a" opacity="0.50">${sub}</text>
</svg>`;
}

function bannerSvg({ from, to, title, subtitle, badge }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="520" viewBox="0 0 1200 520">
  <defs>
    <linearGradient id="b" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${from}"/>
      <stop offset="100%" stop-color="${to}"/>
    </linearGradient>
    <radialGradient id="w" cx="0.78" cy="0.3" r="0.7">
      <stop offset="0%" stop-color="#ffffff" stop-opacity="0.34"/>
      <stop offset="100%" stop-color="#ffffff" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="1200" height="520" fill="url(#b)"/>
  <rect width="1200" height="520" fill="url(#w)"/>
  <circle cx="1010" cy="270" r="150" fill="#ffffff" opacity="0.10"/>
  <circle cx="1010" cy="270" r="105" fill="#ffffff" opacity="0.13"/>
  <rect x="88" y="126" width="188" height="46" rx="23" fill="#ffffff" opacity="0.20"/>
  <text x="112" y="156" font-family="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
        font-size="22" fill="#ffffff" opacity="0.96">${badge}</text>
  <text x="88" y="268" font-family="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
        font-size="66" font-weight="800" fill="#ffffff">${title}</text>
  <text x="88" y="330" font-family="PingFang SC, Hiragino Sans GB, Microsoft YaHei, sans-serif"
        font-size="28" fill="#ffffff" opacity="0.86">${subtitle}</text>
</svg>`;
}

const palettes = {
  electrolyte: { from: '#e0f2fe', to: '#bae6fd', accent: '#0ea5e9', label: '电解质水', sub: '0 糖 0 卡 · 运动补水' },
  alkaline: { from: '#ede9fe', to: '#ddd6fe', accent: '#7c3aed', label: '弱碱性水', sub: 'pH 8.0 · 家庭装' },
  sparkling: { from: '#fce7f3', to: '#fbcfe8', accent: '#db2777', label: '气泡水', sub: '零糖 · 果香气泡' },
  'functional-tea': { from: '#dcfce7', to: '#bbf7d0', accent: '#16a34a', label: '功能茶饮', sub: 'GABA · 膳食纤维' },
  gift: { from: '#fef3c7', to: '#fde68a', accent: '#d97706', label: '礼盒装', sub: '送礼 · 企业定制' },
};

for (const [slug, p] of Object.entries(palettes)) {
  fs.writeFileSync(path.join(OUT, `product-${slug}.svg`), productSvg(p), 'utf8');
}

fs.writeFileSync(
  path.join(OUT, 'banner-subscribe.svg'),
  bannerSvg({
    from: '#0284c7',
    to: '#164e63',
    title: '订阅送水到家',
    subtitle: '每周 / 每月自动配送，冰箱永不断水',
    badge: '定期订阅 · 随时暂停',
  }),
  'utf8',
);

fs.writeFileSync(
  path.join(OUT, 'banner-electrolyte.svg'),
  bannerSvg({
    from: '#0ea5e9',
    to: '#155e75',
    title: '0 糖 0 卡 电解质水',
    subtitle: '运动后 15 分钟快速补水',
    badge: '新品上市 · 满 79 免配送',
  }),
  'utf8',
);

// 兜底占位图，图片缺失时前端可用
fs.writeFileSync(
  path.join(OUT, 'placeholder.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="400" viewBox="0 0 400 400">
  <rect width="400" height="400" fill="#f1f5f9"/>
  <path d="M200 130c-26 0-46 20-46 46 0 34 46 78 46 78s46-44 46-78c0-26-20-46-46-46z"
        fill="none" stroke="#94a3b8" stroke-width="8"/>
  <text x="200" y="330" text-anchor="middle" font-family="PingFang SC, sans-serif" font-size="20" fill="#94a3b8">图片加载中</text>
</svg>`,
  'utf8',
);

console.log(`已生成素材到 ${OUT}`);
console.log(fs.readdirSync(OUT).join('\n'));