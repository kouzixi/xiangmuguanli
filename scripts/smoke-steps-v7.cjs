// 冒烟（v7 / 2.3.0）：附近同事（局域网传输与共享）页面 + 设置 + 共享链接 / 二维码 / 移除 / 追加 / 停止
const DIR = 'C:/Users/Administrator/AppData/Local/Temp/xjjt-smoke-fixtures';

module.exports = [
  {
    label: 'v7-goto-nearby',
    wait: 1800,
    code: `location.hash = '#/nearby'; 'nav'`,
  },
  {
    label: 'v7-nearby-ui',
    wait: 900,
    code: `JSON.stringify({
  hasTitle: document.body.innerText.includes('附近同事'),
  hasPills: ['局域网高速传输','文件及文件夹共享','无需注册登录'].every(t => document.body.innerText.includes(t)),
  hasEmptyInvite: document.body.innerText.includes('邀请同事安装软件，就能在这里互传文件'),
  hasFeatures: document.body.innerText.includes('局域网高速文件传输') && document.body.innerText.includes('文件及文件夹共享'),
  hasLocalDevice: document.body.innerText.includes('让同事看到我') && document.body.innerText.includes('设备码'),
  hasShareCard: document.body.innerText.includes('发给没装软件的同事或手机') && document.body.innerText.includes('选好文件，这里出现二维码和链接'),
  hasSettings: document.body.innerText.includes('接收位置') && document.body.innerText.includes('按地址连接'),
  hasEmptyHistory: document.body.innerText.includes('还没有收发过文件'),
  errors: window.__errors
})`,
  },
  {
    label: 'v7-settings',
    wait: 500,
    code: `(async function(){
  const d = window.__pk.desktop;
  const s = await d.nearbyUpdateSettings({ name: '测控中心测试机', visible: true, concurrency: 2 });
  return JSON.stringify({ name: s.settings.name, visible: s.settings.visible, enabled: s.device.enabled, hasIP: !!s.device.ip, deviceIdLen: s.device.deviceId.length, port: s.device.port > 0 });
})()`,
  },
  {
    label: 'v7-share-start',
    wait: 1200,
    code: `(async function(){
  const d = window.__pk.desktop;
  const dir = ${JSON.stringify(DIR)} + '/';
  const r = await d.nearbyShare([dir + 'note-utf8.txt', dir + 'sample.pdf']);
  const s = await d.nearbyState();
  return JSON.stringify({ ok: r.ok, files: s.share ? s.share.files.length : 0, total: s.share ? s.share.totalBytes : 0, hasUrl: !!(s.share && s.share.url.includes('/share/')), errors: window.__errors });
})()`,
  },
  {
    label: 'v7-share-qr-ui',
    wait: 1200,
    code: `JSON.stringify({
  hasQr: !!document.querySelector('img.nb-qr'),
  qrPrefix: ((document.querySelector('img.nb-qr') || {}).src || '').slice(0, 22),
  shareLink: document.body.innerText.includes('/share/'),
  errors: window.__errors
})`,
  },
  {
    label: 'v7-share-remove-add',
    wait: 800,
    code: `(async function(){
  const d = window.__pk.desktop;
  const dir = ${JSON.stringify(DIR)} + '/';
  const r1 = await d.nearbyShareRemove(0);
  const s1 = await d.nearbyState();
  const r2 = await d.nearbyShareAdd([dir + 'sample.docx']);
  const s2 = await d.nearbyState();
  return JSON.stringify({ removeOk: r1.ok, afterRemove: s1.share ? s1.share.files.length : 0, addOk: r2.ok, afterAdd: s2.share ? s2.share.files.length : 0, names: s2.share ? s2.share.files.map(f => f.name) : [] });
})()`,
  },
  {
    label: 'v7-share-stop',
    wait: 700,
    code: `(async function(){
  const d = window.__pk.desktop;
  await d.nearbyStopShare();
  const s = await d.nearbyState();
  return JSON.stringify({ shareNull: s.share === null });
})()`,
  },
  {
    label: 'v7-share-stop-ui',
    wait: 900,
    code: `JSON.stringify({
  placeholderBack: document.body.innerText.includes('选好文件，这里出现二维码和链接'),
  qrGone: !document.querySelector('img.nb-qr'),
  errors: window.__errors
})`,
  },
  {
    label: 'v7-final-errors',
    wait: 300,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
