// 生成「厦金大桥（厦门段）」软件图标：使用 src/assets/bridge-photo.jpg（项目提供的厦金大桥效果图）
// 自动裁掉左上角水印区域、正方形裁切、圆角处理 → Electron 离屏渲染 PNG → 多尺寸 ICO。
// 用法：npx electron scripts/make-icon.cjs
const { app, BrowserWindow } = require('electron');
const path = require('node:path');
const fs = require('node:fs');

const OUT_DIR = path.resolve(__dirname, '..', 'build');
const SRC_ASSETS = path.resolve(__dirname, '..', 'src', 'assets');
const PHOTO = path.join(SRC_ASSETS, 'bridge-photo.jpg');

const SIZES = [16, 24, 32, 48, 64, 128, 256];

function buildIco(pngs) {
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
  if (!fs.existsSync(PHOTO)) {
    console.error('缺少照片：' + PHOTO);
    app.exit(1);
    return;
  }
  const photoB64 = fs.readFileSync(PHOTO).toString('base64');
  const html = `<!doctype html><html><head><meta charset="utf-8"><style>
    html,body{margin:0;padding:0;background:transparent;overflow:hidden}
    canvas{display:block;width:512px;height:512px}
  </style></head><body>
  <canvas id="c" width="512" height="512"></canvas>
  <script>
    const img = new Image();
    img.onload = () => {
      const c = document.getElementById('c');
      const ctx = c.getContext('2d');
      // 原图 1080x608，左上角有台标水印（约占 x<190），裁切 608x608 从 x=250 开始，既避开台标又居中桥塔
      const sh = img.naturalHeight;
      const sx = Math.min(img.naturalWidth - sh, Math.round(img.naturalWidth * 0.232));
      const r = 112;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(r, 0);
      ctx.arcTo(512, 0, 512, 512, r);
      ctx.arcTo(512, 512, 0, 512, r);
      ctx.arcTo(0, 512, 0, 0, r);
      ctx.arcTo(0, 0, 512, 0, r);
      ctx.closePath();
      ctx.clip();
      // 轻微提亮/提高对比度，保证小图标清晰
      ctx.drawImage(img, sx, 0, sh, sh, 0, 0, 512, 512);
      ctx.restore();
      document.title = 'ready';
    };
    img.src = 'data:image/jpeg;base64,${photoB64}';
  </script></body></html>`;

  const win = new BrowserWindow({
    width: 512,
    height: 512,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true, backgroundThrottling: false },
  });
  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  // 等待图片解码
  for (let i = 0; i < 40; i++) {
    const ready = await win.webContents.executeJavaScript('document.title === "ready"');
    if (ready) break;
    await new Promise((r) => setTimeout(r, 150));
  }
  await new Promise((r) => setTimeout(r, 300));

  const capture = await win.webContents.capturePage();
  const base = capture.resize({ width: 512, height: 512, quality: 'best' });
  fs.mkdirSync(OUT_DIR, { recursive: true });
  fs.mkdirSync(SRC_ASSETS, { recursive: true });
  fs.writeFileSync(path.join(OUT_DIR, 'icon.png'), base.toPNG());
  fs.writeFileSync(path.join(SRC_ASSETS, 'app-icon.png'), base.resize({ width: 256, height: 256, quality: 'best' }).toPNG());

  const pngs = [];
  for (const s of SIZES) {
    const img = s === 512 ? base : base.resize({ width: s, height: s, quality: 'best' });
    pngs.push({ size: s, buf: img.toPNG() });
  }
  fs.writeFileSync(path.join(OUT_DIR, 'icon.ico'), buildIco(pngs));
  console.log('icon generated from photo:', SIZES.join(','), '-> build/icon.ico');
  app.quit();
});
