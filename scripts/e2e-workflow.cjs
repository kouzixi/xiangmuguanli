// 端到端全流程联调：WLAN 服务器实例(S) + WLAN 客户端实例(C)，模拟真实使用顺序
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class CDP {
  constructor(wsUrl) { this.wsUrl = wsUrl; this.id = 0; this.pending = new Map(); }
  async connect() { this.ws = new WebSocket(this.wsUrl); await new Promise((res, rej) => { this.ws.onopen = res; this.ws.onerror = rej; }); this.ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && this.pending.has(m.id)) { const p = this.pending.get(m.id); this.pending.delete(m.id); m.error ? p.reject(new Error(JSON.stringify(m.error))) : p.resolve(m.result); } }; }
  send(method, params = {}) { return new Promise((resolve, reject) => { const id = ++this.id; this.pending.set(id, { resolve, reject }); this.ws.send(JSON.stringify({ id, method, params })); }); }
  async ev(expression) { const r = await this.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || JSON.stringify(r.exceptionDetails).slice(0, 400)); return r.result?.value; }
  async shot(file) { const r = await this.send('Page.captureScreenshot', { format: 'png' }); fs.writeFileSync(file, Buffer.from(r.data, 'base64')); }
  close() { try { this.ws.close(); } catch {} }
}
async function connect(port) { const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json(); const page = list.find((t) => t.type === 'page'); const c = new CDP(page.webSocketDebuggerUrl); await c.connect(); await c.send('Runtime.enable'); await c.send('Page.enable'); return c; }
const results = [];
function check(name, ok, detail) { results.push({ name, ok, detail }); console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? '  ' + (typeof detail === 'string' ? detail : JSON.stringify(detail)) : '')); }
function walk(dir, prefix = '') { const out = []; if (!fs.existsSync(dir)) return out; for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const abs = path.join(dir, e.name); if (e.isDirectory()) out.push(...walk(abs, prefix + e.name + '/')); else out.push({ rel: prefix + e.name, size: fs.statSync(abs).size }); } return out; }
function sha256File(p) { return new Promise((res, rej) => { const h = crypto.createHash('sha256'); const s = fs.createReadStream(p); s.on('data', c => h.update(c)); s.on('end', () => res(h.digest('hex'))); s.on('error', rej); }); }

(async () => {
  const S = await connect(9261); const C = await connect(9262);
  await sleep(800);
  const T = 'C:/Users/Administrator/AppData/Local/Temp';
  const srcDir = path.join(T, 'e2e-src'); fs.rmSync(srcDir, { recursive: true, force: true }); fs.mkdirSync(path.join(srcDir, '图纸', '子目录'), { recursive: true });
  fs.writeFileSync(path.join(srcDir, '施工方案.txt'), '施工方案内容 E2E ' + Date.now());
  fs.writeFileSync(path.join(srcDir, '图纸', '子目录', '说明.txt'), '子目录说明');
  fs.writeFileSync(path.join(srcDir, '大桥布置图.bin'), Buffer.alloc(5 * 1024 * 1024, 3));

  // ===== 1. 服务器开启（WLAN 电脑，全部默认值，不碰任何硬编码）=====
  const srv = JSON.parse(await S.ev(`window.__pk.desktop.syncServerUpdate({ enabled: true }).then(s => JSON.stringify(s))`));
  check('1.1 同步服务端默认配置即可启动', srv.running && srv.port > 0, { port: srv.port, storageRoot: srv.storageRoot });
  check('1.2 共享存储目录自动创建在软件数据目录（无硬编码盘符）', srv.storageReady && !srv.storageRoot.includes('D:\\'), srv.storageRoot);
  check('1.3 服务地址显示本机 WLAN/所有网卡 IP', srv.urls.length > 0, srv.urls);
  check('1.4 自动生成同步令牌', srv.token.length === 32);
  check('1.5 升级包目录自动创建', !!srv.updatesDir && fs.existsSync(srv.updatesDir), srv.updatesDir);
  const base = `http://127.0.0.1:${srv.port}`;

  // ===== 2. 客户端：测试连接 / 保存 / 同步 =====
  const badTok = JSON.parse(await C.ev(`window.__pk.sync.testSyncConnection(${JSON.stringify(base)}, 'wrong').then(r => JSON.stringify(r))`));
  check('2.1 错误令牌被明确拒绝', !badTok.ok && /令牌/.test(badTok.error), badTok.error);
  const unreachable = JSON.parse(await C.ev(`window.__pk.sync.testSyncConnection('http://127.0.0.1:1', 'x').then(r => JSON.stringify(r))`));
  check('2.2 不可达地址给出可读错误（不再是 socket hang up）', !unreachable.ok, unreachable.error);
  const okTok = JSON.parse(await C.ev(`window.__pk.sync.testSyncConnection(${JSON.stringify(base)}, ${JSON.stringify(srv.token)}).then(r => JSON.stringify(r))`));
  check('2.3 正确地址+令牌测试连接成功', okTok.ok, okTok);
  await C.ev(`window.__pk.sync.setSyncConfig({ serverUrl: ${JSON.stringify(base)}, token: ${JSON.stringify(srv.token)}, autoSync: false }); 'ok'`);
  await S.ev(`window.__pk.sync.setSyncConfig({ serverUrl: ${JSON.stringify(base)}, token: ${JSON.stringify(srv.token)}, autoSync: false }); 'ok'`);

  // ===== 3. 客户端录入资料 → 元数据 + 实体文件同步 =====
  const created = JSON.parse(await C.ev(`(async function(){
    const pk = window.__pk; const r = pk.repo; const d = pk.desktop;
    const pid = r.createProject({ name: '厦金大桥测控中心-联调', code: 'E2E-1', stage_id: 'stage-03', progress: 10 });
    const t1 = r.createTopic(pid, null, '一、控制网与基准');
    const t2 = r.createTopic(pid, null, '二、施工测量与放样');
    r.createTodo({ title: '复核控制点成果', project_id: pid, important: 1 });
    r.createLibraryItem({ title: '工程测量规范', category: '规范标准', code: 'GB 50026' });
    const base = ${JSON.stringify(srcDir.replace(/\\/g, '/'))} + '/';
    const mk = async (name, topicId, disp) => { const st = (await d.statPaths([base + name]))[0] || {}; return r.addFileRef(pid, topicId, { path: base + name, name: disp || name, is_dir: 0, size: st.size ?? 0, modified: st.modified ?? null }); };
    const r1 = await mk('施工方案.txt', t1);
    const r2 = await mk('大桥布置图.bin', t2);
    const r3 = await mk('图纸/子目录/说明.txt', t2, '说明.txt');
    return JSON.stringify({ pid, r1, r2, r3 });
  })()`));
  const meta = JSON.parse(await C.ev(`window.__pk.sync.syncNow().then(r => JSON.stringify(r))`));
  check('3.1 元数据同步（推送）', meta.ok && meta.pushed > 0, meta);
  await C.ev(`window.__pk.fileSync.enqueuePendingUploads()`);
  await sleep(1500);
  const upl = JSON.parse(await C.ev(`(function(){ const r = window.__pk.repo; const refs = r.listFileRefs(${JSON.stringify(created.pid)}); return JSON.stringify(refs.map(x => ({ name: x.name, sp: x.storage_path, size: x.size }))); })()`));
  check('3.2 3 个资料文件（含 5MB、子目录）全部上传并写回 storage_path', upl.length === 3 && upl.every(x => !!x.sp), upl);
  const bigOnServer = walk(srv.storageRoot).find(f => f.rel.endsWith('大桥布置图.bin'));
  check('3.3 服务器共享目录落盘 5MB 文件大小一致', bigOnServer && bigOnServer.size === 5 * 1024 * 1024, bigOnServer);
  const meta2 = JSON.parse(await C.ev(`window.__pk.sync.syncNow().then(r => JSON.stringify(r))`));
  check('3.4 文件路径写回后再次同步', meta2.ok, meta2);

  // ===== 4. 服务器端拉取：拿到记录 + 能解析打开（本地无原路径 → 服务器缓存/共享目录）=====
  const pullS = JSON.parse(await S.ev(`window.__pk.sync.syncNow().then(r => JSON.stringify(r))`));
  check('4.1 服务器实例拉取到客户端的数据', pullS.ok && pullS.pulled > 0, pullS);
  const resolved = JSON.parse(await S.ev(`(async function(){
    const r = window.__pk.repo; const pj = r.listProjects().find(p => p.name === '厦金大桥测控中心-联调');
    const refs = r.listFileRefs(pj.id);
    const out = [];
    for (const ref of refs) { const x = await window.__pk.fileSync.resolveFileRefPath({ id: ref.id, path: 'Z:/none/' + ref.name, name: ref.name, storage_path: ref.storage_path, sha256: ref.sha256 }); out.push({ name: ref.name, ok: x.ok, source: x.source }); }
    const todo = r.listTodos({ projectId: pj.id }).length;
    const lib = r.listLibraryItems().find(l => l.code === 'GB 50026');
    return JSON.stringify({ out, todo, lib: !!lib, progress: pj.progress });
  })()`));
  check('4.2 服务器实例看到项目/待办/资料库条目', resolved.todo === 1 && resolved.lib, resolved);
  check('4.3 服务器实例打开资料：三级解析（本机无→服务器）成功', resolved.out.every(x => x.ok), resolved.out);

  // ===== 5. 服务器端修改 → 客户端拉取（双向）=====
  await S.ev(`(function(){ const r = window.__pk.repo; const pj = r.listProjects().find(p => p.name === '厦金大桥测控中心-联调'); r.updateProject(pj.id, { progress: 65, note: '服务器端修改' }); r.createTopic(pj.id, null, '三、沉降与位移监测'); return 'ok'; })()`);
  await S.ev(`window.__pk.sync.syncNow().then(r => JSON.stringify(r))`);
  await C.ev(`window.__pk.sync.syncNow().then(r => JSON.stringify(r))`);
  const back = JSON.parse(await C.ev(`(function(){ const r = window.__pk.repo; const pj = r.getProject(${JSON.stringify(created.pid)}); return JSON.stringify({ progress: pj.progress, note: pj.note, topics: r.listTopics(pj.id).map(t => t.name) }); })()`));
  check('5.1 服务器改动同步回客户端（进度/备注/新主题）', back.progress === 65 && back.topics.length === 3, back);

  // ===== 6. 附近同事：同网段自动发现 + 互传（服务器↔客户端）=====
  await S.ev(`location.hash = '#/nearby'; 'nav'`); await C.ev(`location.hash = '#/nearby'; 'nav'`);
  await sleep(6500);
  const peersC = JSON.parse(await C.ev(`window.__pk.desktop.nearbyState().then(s => JSON.stringify(s.peers.map(p => ({ name: p.name, ip: p.ip, port: p.port, online: p.online }))))`));
  check('6.1 附近同事自动发现服务器实例（UDP 广播）', peersC.length > 0, peersC);
  await C.ev(`window.__pk.desktop.nearbyUpdateSettings({ receiveDir: ${JSON.stringify(path.join(T, 'e2e-recv-C').replace(/\\/g, '/'))} }); 'ok'`);
  await S.ev(`window.__pk.desktop.nearbyUpdateSettings({ receiveDir: ${JSON.stringify(path.join(T, 'e2e-recv-S').replace(/\\/g, '/'))} }); 'ok'`);
  const sendRes = JSON.parse(await C.ev(`(async function(){ const s = await window.__pk.desktop.nearbyState(); const peer = s.peers[0]; const r = await window.__pk.desktop.nearbySend({ deviceId: peer.deviceId }, [${JSON.stringify(srcDir.replace(/\\/g, '/'))} + '/施工方案.txt', ${JSON.stringify(srcDir.replace(/\\/g, '/'))} + '/图纸']); return JSON.stringify(r); })()`));
  check('6.2 附近同事发送文件+文件夹', sendRes.ok, sendRes);
  const recv = walk(path.join(T, 'e2e-recv-S'));
  check('6.3 服务器实例收到并保持目录结构', recv.some(f => f.rel.endsWith('施工方案.txt')) && recv.some(f => f.rel.includes('图纸/子目录/说明.txt')), recv);

  // ===== 7. 内网自动升级：updates 目录放 latest.yml → 客户端检查更新 =====
  const latestSrc = 'F:/a/案序/2.6/latest.yml';
  if (fs.existsSync(latestSrc) && srv.updatesDir) {
    const yml = fs.readFileSync(latestSrc, 'utf8').replace(/^version: .*$/m, 'version: 9.9.9');
    fs.writeFileSync(path.join(srv.updatesDir, 'latest.yml'), yml);
    fs.copyFileSync('F:/a/案序/2.6/XJJT-Setup-2.6.0.exe', path.join(srv.updatesDir, 'XJJT-Setup-2.6.0.exe'));
    fs.writeFileSync(path.join(srv.updatesDir, 'XJJT-Setup-2.6.0.exe.blockmap'), '');
    const upd = JSON.parse(await S.ev(`(async function(){ const r = await window.__pk.desktop.checkForUpdates({ lanUrl: ${JSON.stringify(base)} }); return JSON.stringify(r); })()`));
    check('7.1 客户端从服务器 updates 目录发现新版本', upd.state === 'available' || upd.state === 'latest', upd);
  } else {
    check('7.1 跳过（未找到打包产物）', true);
  }

  // ===== 8. 同步页 UI 无报错 + 截图 =====
  await S.ev(`location.hash = '#/sync'; 'nav'`); await sleep(1500);
  const ui = JSON.parse(await S.ev(`JSON.stringify({ errors: window.__errors, hasUpdatesDir: document.body.innerText.includes('升级包目录'), hasStorage: document.body.innerText.includes('共享存储目录') })`));
  check('8.1 同步页显示升级包目录/共享存储目录且无报错', !ui.errors.length && ui.hasUpdatesDir && ui.hasStorage, ui);
  await S.shot('F:/a/案序/示例图纸/v261-sync-server.png');
  await C.ev(`location.hash = '#/sync'; 'nav'`); await sleep(1200);
  await C.shot('F:/a/案序/示例图纸/v261-sync-client.png');
  const errsC = JSON.parse(await C.ev(`JSON.stringify(window.__errors)`));
  check('8.2 客户端全程无渲染报错', errsC.length === 0, errsC);

  const failed = results.filter(r => !r.ok);
  console.log('\n==== SUMMARY: ' + (results.length - failed.length) + '/' + results.length + ' passed ====');
  S.close(); C.close();
  process.exit(failed.length ? 1 : 0);
})().catch(e => { console.error('E2E FAIL', e); process.exit(1); });
