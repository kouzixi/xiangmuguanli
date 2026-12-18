// 生成「厦金大桥（厦门段）」软件图标：SVG 设计 → Electron 离屏渲染 PNG → 多尺寸 ICO。
// 用法：npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const OUT_DIR = path.resolve(__dirname, '..', 'build');
const SRC_ASSETS = path.resolve(__dirname, '..', 'src', 'assets');

const SIZES = [16, 24, 32, 48, 64, 128, 256];

// 512×512 图标：海面日出 + 斜拉桥（厦金大桥标志性门形桥塔 + 扇形拉索）+ 远山
const SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="512" height="512" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b2e6b"/>
      <stop offset="0.42" stop-color="#1a5fc4"/>
      <stop offset="0.68" stop-color="#3f8fdc"/>
      <stop offset="0.72" stop-color="#ffb65c"/>
      <stop offset="0.78" stop-color="#ff8a3d"/>
      <stop offset="0.84" stop-color="#1f5fa8"/>
      <stop offset="1" stop-color="#0a2a56"/>
    </linearGradient>
    <radialGradient id="sun" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0" stop-color="#fff6d6"/>
      <stop offset="0.55" stop-color="#ffd166"/>
      <stop offset="1" stop-color="#ff9e3d"/>
    </radialGradient>
    <linearGradient id="sea" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#2a7fc9"/>
      <stop offset="1" stop-color="#0a2a56"/>
    </linearGradient>
    <linearGradient id="deck" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#f4f8ff"/>
      <stop offset="1" stop-color="#c8d9f2"/>
    </linearGradient>
    <linearGradient id="tower" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#ffffff"/>
      <stop offset="1" stop-color="#bcd2ee"/>
    </linearGradient>
    <clipPath id="round">
      <rect x="0" y="0" width="512" height="512" rx="112" ry="112"/>
    </clipPath>
  </defs>

  <g clip-path="url(#round)">
    <!-- 天空 -->
    <rect x="0" y="0" width="512" height="512" fill="url(#sky)"/>

    <!-- 朝阳 -->
    <circle cx="382" cy="300" r="78" fill="url(#sun)" opacity="0.95"/>
    <circle cx="382" cy="300" r="112" fill="#ffd166" opacity="0.14"/>

    <!-- 远山（厦门岛 / 大嶝岛海岸线） -->
    <path d="M0 330 C60 292 118 288 176 318 C214 336 240 338 282 322 C330 303 372 306 414 324 C452 340 486 334 512 322 L512 372 L0 372 Z" fill="#0e3f7d" opacity="0.62"/>
    <path d="M0 352 C74 330 142 332 214 348 C286 364 350 356 420 344 C456 338 488 342 512 350 L512 392 L0 392 Z" fill="#0a3068" opacity="0.78"/>

    <!-- 海面 -->
    <rect x="0" y="350" width="512" height="162" fill="url(#sea)"/>

    <!-- 桥面 -->
    <rect x="0" y="330" width="512" height="16" rx="6" fill="url(#deck)"/>
    <rect x="0" y="346" width="512" height="6" fill="#7fa8d6" opacity="0.9"/>

    <!-- 桥塔（门形斜拉塔） -->
    <!-- 左塔：近景 -->
    <path d="M214 132 L230 132 L246 342 L218 342 Z" fill="url(#tower)"/>
    <path d="M296 132 L312 132 L292 342 L264 342 Z" fill="url(#tower)"/>
    <!-- 横梁 -->
    <rect x="222" y="198" width="84" height="16" rx="6" fill="url(#tower)"/>
    <rect x="226" y="262" width="76" height="12" rx="6" fill="url(#tower)" opacity="0.92"/>
    <!-- 塔顶造型 -->
    <path d="M214 132 Q255 96 312 132 Q282 120 255 118 Q236 120 214 132 Z" fill="#ffffff"/>

    <!-- 拉索：左侧扇形 -->
    <g stroke="#eaf3ff" stroke-width="4.5" stroke-linecap="round" opacity="0.95">
      <line x1="224" y1="150" x2="28" y2="326"/>
      <line x1="224" y1="166" x2="64" y2="326"/>
      <line x1="224" y1="182" x2="100" y2="326"/>
      <line x1="224" y1="198" x2="136" y2="326"/>
      <line x1="224" y1="214" x2="172" y2="326"/>
      <line x1="224" y1="230" x2="206" y2="326"/>
    </g>
    <!-- 拉索：右侧扇形 -->
    <g stroke="#eaf3ff" stroke-width="4.5" stroke-linecap="round" opacity="0.95">
      <line x1="304" y1="150" x2="486" y2="326"/>
      <line x1="304" y1="166" x2="450" y2="326"/>
      <line x1="304" y1="182" x2="414" y2="326"/>
      <line x1="304" y1="198" x2="378" y2="326"/>
      <line x1="304" y1="214" x2="342" y2="326"/>
      <line x1="304" y1="230" x2="308" y2="326"/>
    </g>

    <!-- 桥塔倒影 -->
    <g opacity="0.22" fill="#dce9fb">
      <rect x="218" y="366" width="28" height="92" rx="6"/>
      <rect x="264" y="366" width="28" height="92" rx="6"/>
    </g>
    <!-- 桥面倒影 -->
    <rect x="0" y="362" width="512" height="10" fill="#ffffff" opacity="0.16"/>

    <!-- 水面波光 -->
    <g stroke="#bfe0ff" stroke-linecap="round" opacity="0.35">
      <line x1="40" y1="398" x2="150" y2="398" stroke-width="7"/>
      <line x1="210" y1="420" x2="330" y2="420" stroke-width="7"/>
      <line x1="360" y1="404" x2="470" y2="404" stroke-width="7"/>
      <line x1="90" y1="448" x2="180" y2="448" stroke-width="7"/>
      <line x1="300" y1="462" x2="420" y2="462" stroke-width="7"/>
    </g>

    <!-- 太阳在水面的反光 -->
    <g fill="#ffd98a" opacity="0.55">
      <rect x="356" y="384" width="52" height="6" rx="3"/>
      <rect x="344" y="400" width="76" height="6" rx="3"/>
      <rect x="362" y="416" width="40" height="6" rx="3"/>
    </g>

    <!-- 内描边高光 -->
    <rect x="10" y="10" width="492" height="492" rx="104" ry="104" fill="none" stroke="#ffffff" stroke-opacity="0.25" stroke-width="6"/>
  </g>
</svg>`;

function buildIco(pngs) {
  // pngs: [{ size, buf }]
  const count = pngs.length;
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(count, 4);
  const entries = [];
  let offset = 6 + 16 * count;
  for (const p of pngs) {
    const e = Buffer.alloc(16);
    e.writeUInt8(p.size >= 256 ? 0 : p.size, 0);
    e.writeUInt8(p.size >= 256 ? 0 : p.size, 1);
    e.writeUInt8(0, 2);
    e.writeUInt8(0, 3);
    e.writeUInt16LE(1, 4);
    e.writeUInt16LE(32, 6);
    e.writeUInt32LE(p.buf.length, 8);
    e.writeUInt32LE(offset, 12);
    offset += p.buf.length;
    entries.push(e);
  }
  return Buffer.concat([header, ...entries, ...pngs.map((p) => p.buf)]);
}

app.whenReady().then(async () => {
  const win = new BrowserWindow({
    width: 512,
    height: 512,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;background:transparent;overflow:hidden}svg{display:block}</style></head><body>${SVG}</body></html>`;
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  await new Promise((r) => setTimeout(r, 400));

  const capture = await win.webContents.capturePage();
  const base = capture.resize({ width: 512, height: 512 });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(SRC_ASSETS, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), base.toPNG());
  fs.writeFileSync(path.join(SRC_ASSETS, 'app-icon.png'), base.resize({ width: 256, height: 256 }).toPNG());

  const pngs = [];
  for (const s of SIZES) {
    const img = s === 512 ? base : base.resize({ width: s, height: s });
    pngs.push({ size: s, buf: img.toPNG() });
  }
  fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), buildIco(pngs));
  console.log('icon generated:', SIZES.join(','), '-> build/icon.ico');
  app.quit();
});
