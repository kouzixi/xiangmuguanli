// 附近同事：局域网设备自动发现（UDP 广播 + 心跳）、点对点文件/文件夹传输（HTTP 流式上传）、
// 手机扫码下载（本地 HTTP 共享页 + 随机令牌）、收发进度与历史事件。
// 说明：局域网传输使用 HTTP（同网段），不宣称加密；共享链接使用随机 128bit 令牌 + 仅允许访问已选文件（按索引映射，杜绝目录穿越）。
const dgram = require('node:dgram');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { app, dialog, shell, clipboard, ipcMain } = require('electron');

const APP_TAG = 'xjjt-nearby';
const DEFAULT_UDP_PORT = 47810;
const PEER_TIMEOUT_MS = 14000;
const BEACON_INTERVAL_MS = 2500;

let mainWindowGetter = () => null;
let settings = null;
let settingsFile = '';
let httpServer = null;
let httpPort = 0;
let udpSocket = null;
let boundUdpPort = 0;
let beaconTimer = null;
let scanTimer = null;
let emitTimer = null;
let started = false;

/** deviceId -> peer { deviceId, name, ip, port, lastSeen, manual, online } */
const peers = new Map();
/** batchId -> { batchId, saveDir, singleFile, files: [{relPath,size}], from, doneFiles, doneBytes, ... } */
const offers = new Map();
/** transferId -> active transfer object */
const active = new Map();
/** 分享状态 */
let share = null;
let shareDownloadCount = 0;
let shareLastDownload = null;

const SMART_NAMES = new Set(); // 预留

// ------------------------------------------------------------------
// 基础工具
// ------------------------------------------------------------------

function nowIso() {
  return new Date().toISOString();
}

function defaultSettings() {
  return {
    deviceId: crypto.randomUUID(),
    name: os.hostname() || '这台电脑',
    visible: true,
    enabled: true,
    receiveDir: path.join(app.getPath('downloads'), '厦金大桥测控中心接收'),
    concurrency: 2,
    udpPort: DEFAULT_UDP_PORT,
    httpPort: 47811,
    manualPeers: [],
    downloadUrl: 'https://github.com/kouzixi/xiangmuguanli/releases',
  };
}

function loadSettings() {
  settingsFile = path.join(app.getPath('userData'), 'nearby.json');
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) || {};
  } catch {
    raw = {};
  }
  const def = defaultSettings();
  settings = { ...def, ...raw };
  if (!settings.deviceId) settings.deviceId = def.deviceId;
  if (!Array.isArray(settings.manualPeers)) settings.manualPeers = [];
  settings.concurrency = Math.max(1, Math.min(4, Number(settings.concurrency) || 2));
  settings.udpPort = Math.max(1024, Math.min(65535, Number(settings.udpPort) || DEFAULT_UDP_PORT));
  settings.httpPort = Math.max(1024, Math.min(65535, Number(settings.httpPort) || 47811));
  if (!settings.receiveDir) settings.receiveDir = def.receiveDir;
  saveSettings();
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2), 'utf8');
  } catch (e) {
    console.error('[nearby] save settings failed', e);
  }
}

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* ignore */
  }
}

function sanitizeSegment(s) {
  const v = String(s ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^\.+$/, '_')
    .trim();
  return (v || '未命名').slice(0, 120);
}

function safeRelParts(relPath) {
  const parts = String(relPath ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..');
  const out = parts.slice(0, 20).map(sanitizeSegment);
  return out.length ? out : ['未命名'];
}

function uniquePath(p) {
  if (!fs.existsSync(p)) return p;
  const dir = path.dirname(p);
  const ext = path.extname(p);
  const base = path.basename(p, ext);
  for (let i = 1; i < 10000; i++) {
    const cand = path.join(dir, `${base} (${i})${ext}`);
    if (!fs.existsSync(cand)) return cand;
  }
  return path.join(dir, `${base}-${Date.now()}${ext}`);
}

function uniqueDir(dir) {
  if (!fs.existsSync(dir)) return dir;
  const base = path.basename(dir);
  for (let i = 1; i < 10000; i++) {
    const cand = path.join(path.dirname(dir), `${base} (${i})`);
    if (!fs.existsSync(cand)) return cand;
  }
  return `${dir}-${Date.now()}`;
}

function formatSize(n) {
  if (!Number.isFinite(n)) return '—';
  if (n < 1024) return `${n} B`;
  const units = ['KB', 'MB', 'GB', 'TB'];
  let v = n / 1024;
  let i = 0;
  while (v >= 1024 && i < units.length - 1) {
    v /= 1024;
    i++;
  }
  return `${v.toFixed(v >= 100 ? 0 : v >= 10 ? 1 : 2)} ${units[i]}`;
}

function getNetworkInfo() {
  const nics = [];
  const ips = [];
  const ifaces = os.networkInterfaces();
  for (const [name, list] of Object.entries(ifaces)) {
    for (const info of list || []) {
      if (info.family !== 'IPv4' || info.internal) continue;
      nics.push({ name, address: info.address, netmask: info.netmask, mac: info.mac || '' });
      ips.push(info.address);
    }
  }
  // 优先常见局域网网段
  const sortScore = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  ips.sort((a, b) => sortScore(a) - sortScore(b));
  // 排除虚拟网卡常见网段靠后即可；取第一个作为主 IP
  return { nics, ips, primaryIp: ips[0] || '127.0.0.1' };
}

// ------------------------------------------------------------------
// 状态推送
// ------------------------------------------------------------------

function serializeTransfer(t) {
  return {
    id: t.id,
    direction: t.direction,
    peerName: t.peerName || '',
    peerId: t.peerId || '',
    name: t.name || '',
    fileCount: t.fileCount || 1,
    doneFiles: t.doneFiles || 0,
    totalBytes: t.totalBytes || 0,
    doneBytes: t.doneBytes || 0,
    speed: Math.max(0, Math.round(t.speed || 0)),
    status: t.status || 'transferring',
    error: t.error || null,
    savePath: t.savePath || null,
    startedAt: t.startedAt || Date.now(),
  };
}

function serializePeer(p) {
  return {
    deviceId: p.deviceId,
    name: p.name,
    ip: p.ip,
    port: p.port,
    manual: !!p.manual,
    online: p.manual ? Date.now() - (p.lastSeen || 0) < 16000 : true,
    lastSeen: p.lastSeen || 0,
  };
}

function serializeShare() {
  if (!share) return null;
  const { nics, primaryIp } = getNetworkInfo();
  const host = primaryIp || '127.0.0.1';
  return {
    token: share.token,
    url: `http://${host}:${httpPort}/share/${share.token}/`,
    createdAt: share.createdAt,
    files: share.files.map((f, i) => ({ index: i, name: f.relPath || f.name, size: f.size })),
    totalBytes: share.totalBytes,
    downloads: shareDownloadCount,
    lastDownload: shareLastDownload,
    ips: nics.map((n) => n.address),
  };
}

function getPublicState() {
  const { nics, ips, primaryIp } = getNetworkInfo();
  return {
    device: {
      deviceId: settings.deviceId,
      name: settings.name,
      ip: primaryIp,
      ips,
      nics,
      port: httpPort,
      udpPort: boundUdpPort || settings.udpPort,
      visible: !!settings.visible,
      enabled: !!settings.enabled,
    },
    settings: {
      name: settings.name,
      visible: !!settings.visible,
      enabled: !!settings.enabled,
      receiveDir: settings.receiveDir,
      concurrency: settings.concurrency,
      udpPort: settings.udpPort,
      httpPort: settings.httpPort,
      downloadUrl: settings.downloadUrl,
      manualPeers: settings.manualPeers,
    },
    peers: [...peers.values()]
      .filter((p) => p.deviceId !== settings.deviceId)
      .map(serializePeer)
      .sort((a, b) => Number(b.online) - Number(a.online) || a.name.localeCompare(b.name)),
    activeTransfers: [...active.values()].map(serializeTransfer),
    share: serializeShare(),
  };
}

function emitState() {
  emitTimer = null;
  const win = mainWindowGetter();
  if (win && !win.isDestroyed()) {
    try {
      win.webContents.send('nearby:state', getPublicState());
    } catch {
      /* ignore */
    }
  }
}

function scheduleEmit() {
  if (emitTimer) return;
  emitTimer = setTimeout(emitState, 180);
}

function emitHistory(event) {
  const win = mainWindowGetter();
  if (win && !win.isDestroyed()) {
    try {
      win.webContents.send('nearby:event', event);
    } catch {
      /* ignore */
    }
  }
}

// ------------------------------------------------------------------
// UDP 设备发现
// ------------------------------------------------------------------

function broadcastAddresses(nics) {
  const set = new Set(['255.255.255.255']);
  for (const n of nics) {
    try {
      const ip = n.address.split('.').map((x) => parseInt(x, 10));
      const mask = n.netmask.split('.').map((x) => parseInt(x, 10));
      if (ip.length === 4 && mask.length === 4) {
        set.add(ip.map((v, i) => (v | (~mask[i] & 255)) & 255).join('.'));
      }
    } catch {
      /* ignore */
    }
  }
  return [...set];
}

function startDiscovery() {
  if (udpSocket) return;
  try {
    udpSocket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
  } catch (e) {
    console.error('[nearby] udp create failed', e);
    return;
  }
  udpSocket.on('error', (err) => {
    console.error('[nearby] udp error', err && err.message ? err.message : err);
    try {
      udpSocket.close();
    } catch {
      /* ignore */
    }
    udpSocket = null;
    scheduleEmit();
  });
  udpSocket.on('message', (buf, rinfo) => {
    try {
      if (!buf || buf.length > 4096) return;
      const msg = JSON.parse(buf.toString('utf8'));
      if (!msg || msg.app !== APP_TAG || !msg.deviceId) return;
      if (msg.deviceId === settings.deviceId) return;
      const port = Number(msg.port);
      if (!Number.isFinite(port) || port <= 0) return;
      const existing = peers.get(msg.deviceId);
      peers.set(msg.deviceId, {
        deviceId: String(msg.deviceId),
        name: String(msg.name || '未知设备').slice(0, 60),
        ip: rinfo.address,
        port,
        lastSeen: Date.now(),
        manual: existing ? existing.manual : false,
        online: true,
      });
      scheduleEmit();
    } catch {
      /* ignore malformed */
    }
  });
  udpSocket.bind(settings.udpPort, () => {
    try {
      udpSocket.setBroadcast(true);
    } catch {
      /* ignore */
    }
    boundUdpPort = settings.udpPort;
    scheduleEmit();
  });
}

function stopDiscovery() {
  if (beaconTimer) {
    clearInterval(beaconTimer);
    beaconTimer = null;
  }
  if (udpSocket) {
    try {
      udpSocket.close();
    } catch {
      /* ignore */
    }
    udpSocket = null;
  }
  boundUdpPort = 0;
}

function sendBeacon() {
  if (!settings.enabled || !settings.visible || !udpSocket || !httpPort) return;
  const { nics } = getNetworkInfo();
  const payload = Buffer.from(
    JSON.stringify({
      app: APP_TAG,
      v: 1,
      deviceId: settings.deviceId,
      name: settings.name,
      port: httpPort,
      ips: nics.map((n) => n.address),
    }),
    'utf8',
  );
  const targets = broadcastAddresses(nics);
  for (const addr of targets) {
    try {
      udpSocket.send(payload, 0, payload.length, settings.udpPort, addr, () => {});
    } catch {
      /* ignore */
    }
  }
}

function cleanupPeers() {
  const now = Date.now();
  let changed = false;
  for (const [id, p] of [...peers.entries()]) {
    if (!p.manual && now - p.lastSeen > PEER_TIMEOUT_MS) {
      peers.delete(id);
      changed = true;
    }
  }
  if (changed) scheduleEmit();
}

// ------------------------------------------------------------------
// 手动连接（按 IP + 端口）
// ------------------------------------------------------------------

function httpJson(host, port, method, urlPath, bodyObj, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const payload = bodyObj ? Buffer.from(JSON.stringify(bodyObj), 'utf8') : null;
    const req = http.request(
      {
        host,
        port,
        path: urlPath,
        method,
        headers: payload
          ? { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': payload.length }
          : {},
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total > 2 * 1024 * 1024) {
            req.destroy(new Error('响应过大'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          try {
            const text = Buffer.concat(chunks).toString('utf8');
            const data = text ? JSON.parse(text) : {};
            resolve({ status: res.statusCode || 0, data });
          } catch (e) {
            reject(new Error('响应解析失败'));
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('连接超时')));
    req.on('error', (e) => reject(e));
    if (payload) req.write(payload);
    req.end();
  });
}

async function probePeer(ip, port, timeoutMs = 2500) {
  const r = await httpJson(ip, port, 'GET', '/ping', null, timeoutMs);
  if (r.status !== 200 || !r.data || r.data.app !== APP_TAG || !r.data.deviceId) {
    throw new Error('对方不是运行本软件的设备');
  }
  return r.data;
}

async function addManualPeer(ipRaw, portRaw) {
  const ip = String(ipRaw || '').trim();
  const port = Number(portRaw);
  if (!ip) return { ok: false, error: '请输入对方 IP 地址' };
  if (!Number.isFinite(port) || port < 1 || port > 65535) return { ok: false, error: '端口号需在 1-65535 之间' };
  if (ip === '127.0.0.1' || ip === 'localhost') {
    // 允许本地调试，但仍校验端口
  }
  try {
    const info = await probePeer(ip, port);
    if (info.deviceId === settings.deviceId) return { ok: false, error: '这是本机，不需要连接自己' };
    peers.set(info.deviceId, {
      deviceId: info.deviceId,
      name: info.name || '未知设备',
      ip,
      port,
      lastSeen: Date.now(),
      manual: true,
      online: true,
    });
    const exists = settings.manualPeers.some((p) => p.ip === ip && Number(p.port) === port);
    if (!exists) {
      settings.manualPeers.push({ ip, port });
      saveSettings();
    }
    scheduleEmit();
    return { ok: true, deviceId: info.deviceId, name: info.name || '未知设备' };
  } catch (e) {
    return { ok: false, error: '连接失败：' + (e && e.message ? e.message : String(e)) };
  }
}

async function probeManualPeers() {
  if (!settings.enabled) return;
  for (const mp of settings.manualPeers) {
    try {
      const info = await probePeer(mp.ip, Number(mp.port), 1800);
      peers.set(info.deviceId, {
        deviceId: info.deviceId,
        name: info.name || '未知设备',
        ip: mp.ip,
        port: Number(mp.port),
        lastSeen: Date.now(),
        manual: true,
        online: true,
      });
    } catch {
      // 标记离线但保留手动设备条目，方便用户看到并重试
      for (const p of peers.values()) {
        if (p.manual && p.ip === mp.ip && p.port === Number(mp.port)) p.lastSeen = 0;
      }
    }
  }
  scheduleEmit();
}

// ------------------------------------------------------------------
// HTTP 服务：接收文件 + 共享下载
// ------------------------------------------------------------------

function readJsonBody(req, limit = 2 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > limit) {
        reject(new Error('数据过大'));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('JSON 格式错误'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': body.length, 'Cache-Control': 'no-store' });
  res.end(body);
}

function escapeHtml(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function sharePageHtml() {
  const info = getPublicState().share;
  if (!share || !info) return '';
  const rows = info.files
    .map(
      (f) =>
        `<li><span class="name">${escapeHtml(f.name)}</span><span class="size">${escapeHtml(formatSize(f.size))}</span><a class="btn" href="/share/${share.token}/file/${f.index}">下载</a></li>`,
    )
    .join('');
  return `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width, initial-scale=1"/>
<title>${escapeHtml(settings.name)} 分享的文件</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,'Segoe UI','Microsoft YaHei',sans-serif;background:#f5f6fb;color:#252525}
.wrap{max-width:720px;margin:0 auto;padding:24px 16px}
.card{background:#fff;border-radius:16px;padding:20px;box-shadow:0 4px 18px rgba(15,23,42,.06)}
h1{font-size:20px;margin:0 0 6px}.sub{color:#777;font-size:13px;margin-bottom:16px;word-break:break-all}
ul{list-style:none;padding:0;margin:0}li{display:flex;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid #eaeaea}
li:last-child{border-bottom:none}.name{flex:1;min-width:0;word-break:break-all;font-size:14px}.size{color:#777;font-size:12px;flex:none}
.btn{flex:none;background:#565ad9;color:#fff;text-decoration:none;padding:7px 14px;border-radius:8px;font-size:13px}
.foot{margin-top:14px;color:#999;font-size:12px;text-align:center}
</style></head>
<body><div class="wrap"><div class="card"><h1>${escapeHtml(settings.name)} 分享的文件</h1>
<div class="sub">共 ${share.files.length} 个文件 · 合计 ${escapeHtml(formatSize(share.totalBytes))} · 同一局域网内可直接下载</div>
<ul>${rows}</ul><div class="foot">由「厦金大桥测控中心项目管理」附近同事功能分享 · 关闭软件或停止共享后链接失效</div></div></div></body></html>`;
}

async function handleHttp(req, res) {
  const urlObj = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
  const pathname = urlObj.pathname;

  // ---- 心跳/身份 ----
  if (req.method === 'GET' && pathname === '/ping') {
    sendJson(res, 200, { app: APP_TAG, v: 1, deviceId: settings.deviceId, name: settings.name, port: httpPort });
    return;
  }

  // ---- 分享页面 ----
  if (pathname.startsWith('/share/')) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405);
      res.end();
      return;
    }
    const rest = pathname.slice('/share/'.length);
    const parts = rest.split('/').filter(Boolean);
    const token = parts[0] || '';
    if (!share || token !== share.token) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('分享链接已失效');
      return;
    }
    if (parts.length === 1) {
      const html = Buffer.from(sharePageHtml(), 'utf8');
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length, 'Cache-Control': 'no-store' });
      res.end(html);
      return;
    }
    if (parts[1] === 'file' && parts.length >= 3) {
      const idx = Number(parts[2]);
      const file = Number.isInteger(idx) ? share.files[idx] : null;
      if (!file || !file.absPath) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('文件不存在');
        return;
      }
      let st;
      try {
        st = fs.statSync(file.absPath);
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('文件已被移动或删除');
        return;
      }
      if (!st.isFile()) {
        res.writeHead(404);
        res.end();
        return;
      }
      const downloadName = path.basename(file.relPath || file.name);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': st.size,
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(downloadName)}`,
        'Cache-Control': 'no-store',
      });
      shareDownloadCount += 1;
      shareLastDownload = nowIso();
      scheduleEmit();
      const rs = fs.createReadStream(file.absPath);
      rs.on('error', () => {
        try {
          res.destroy();
        } catch {
          /* ignore */
        }
      });
      rs.pipe(res);
      return;
    }
    res.writeHead(404);
    res.end();
    return;
  }

  // ---- 发送前询问（是否接收）----
  if (req.method === 'POST' && pathname === '/api/offer') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch {
      sendJson(res, 400, { ok: false, error: '请求格式错误' });
      return;
    }
    const { batchId, batchName, singleFile, files, totalBytes, from } = body || {};
    if (!batchId || !Array.isArray(files) || !files.length || files.length > 20000) {
      sendJson(res, 400, { ok: false, error: '清单无效' });
      return;
    }
    if (!from || from.deviceId === settings.deviceId) {
      sendJson(res, 400, { ok: false, error: '无效的发送方' });
      return;
    }
    const senderName = String(from.name || '未知设备').slice(0, 60);
    let accept = false;
    if (process.env.SMOKE_TEST === '1' || process.env.NEARBY_AUTO_ACCEPT === '1') {
      accept = true;
    } else {
      const win = mainWindowGetter();
      const preview = files
        .slice(0, 8)
        .map((f) => `${f.relPath || f.name}  (${formatSize(Number(f.size) || 0)})`)
        .join('\n');
      const more = files.length > 8 ? `\n… 共 ${files.length} 个文件` : '';
      try {
        const r = await dialog.showMessageBox(win, {
          type: 'question',
          title: '收到文件',
          message: `「${senderName}」想给你发送 ${files.length} 个文件（${formatSize(Number(totalBytes) || 0)}）`,
          detail: `${preview}${more}\n\n保存到：${settings.receiveDir}`,
          buttons: ['接收', '拒绝'],
          defaultId: 0,
          cancelId: 1,
          noLink: true,
        });
        accept = r.response === 0;
      } catch {
        accept = false;
      }
    }
    if (!accept) {
      sendJson(res, 200, { ok: true, accept: false });
      return;
    }
    ensureDir(settings.receiveDir);
    const batchNameSafe = sanitizeSegment(batchName || senderName);
    const isSingle = !!singleFile && files.length === 1;
    const saveDir = isSingle ? settings.receiveDir : uniqueDir(path.join(settings.receiveDir, batchNameSafe));
    ensureDir(saveDir);
    offers.set(String(batchId), {
      batchId: String(batchId),
      saveDir,
      singleFile: isSingle,
      files: files.map((f) => ({ relPath: String(f.relPath || f.name || '未命名'), size: Number(f.size) || 0 })),
      from: { deviceId: String(from.deviceId), name: senderName },
      doneFiles: 0,
      doneBytes: 0,
      createdAt: Date.now(),
    });
    const t = {
      id: String(batchId),
      direction: 'receive',
      peerName: senderName,
      peerId: String(from.deviceId),
      name: isSingle ? String(files[0].relPath || files[0].name || batchNameSafe) : batchNameSafe,
      fileCount: files.length,
      doneFiles: 0,
      totalBytes: Number(totalBytes) || files.reduce((a, f) => a + (Number(f.size) || 0), 0),
      doneBytes: 0,
      status: 'transferring',
      error: null,
      savePath: saveDir,
      startedAt: Date.now(),
      _lastTime: Date.now(),
      _lastBytes: 0,
      speed: 0,
    };
    active.set(t.id, t);
    emitHistory({
      type: 'transfer-start',
      item: {
        id: t.id,
        direction: 'receive',
        peer_name: senderName,
        peer_id: t.peerId,
        name: t.name,
        file_count: t.fileCount,
        total_bytes: t.totalBytes,
        status: 'transferring',
        save_path: t.savePath,
        created_at: nowIso(),
      },
    });
    scheduleEmit();
    sendJson(res, 200, { ok: true, accept: true, savePath: saveDir });
    return;
  }

  // ---- 流式上传单个文件 ----
  if (req.method === 'POST' && pathname === '/api/upload') {
    const batchId = urlObj.searchParams.get('batch') || '';
    const relPath = urlObj.searchParams.get('path') || '';
    const offer = offers.get(batchId);
    if (!offer) {
      sendJson(res, 404, { ok: false, error: '传输批次不存在或已结束' });
      return;
    }
    const parts = safeRelParts(relPath);
    let target;
    if (offer.singleFile) {
      target = uniquePath(path.join(offer.saveDir, parts[parts.length - 1]));
    } else {
      const dirPart = parts.slice(0, -1);
      const targetDir = path.join(offer.saveDir, ...dirPart);
      if (!targetDir.startsWith(offer.saveDir)) {
        sendJson(res, 400, { ok: false, error: '非法路径' });
        return;
      }
      ensureDir(targetDir);
      target = uniquePath(path.join(targetDir, parts[parts.length - 1]));
    }
    ensureDir(path.dirname(target));
    const hash = crypto.createHash('sha256');
    let bytes = 0;
    let reported = 0;
    let finished = false;
    const t = active.get(batchId);
    const out = fs.createWriteStream(target);
    const finishError = (msg) => {
      if (finished) return;
      finished = true;
      try {
        out.destroy();
      } catch {
        /* ignore */
      }
      try {
        if (fs.existsSync(target)) fs.unlinkSync(target);
      } catch {
        /* ignore */
      }
      try {
        sendJson(res, 500, { ok: false, error: msg });
      } catch {
        /* ignore */
      }
    };
    out.on('error', (e) => finishError('写入失败：' + (e && e.message ? e.message : String(e))));
    req.on('aborted', () => finishError('接收被中断'));
    req.on('error', (e) => finishError('接收中断：' + (e && e.message ? e.message : String(e))));
    req.on('data', (chunk) => {
      bytes += chunk.length;
      hash.update(chunk);
      if (t) {
        const delta = bytes - reported;
        if (delta > 0) {
          reported = bytes;
          t.doneBytes += delta;
          const now = Date.now();
          const dt = now - (t._lastTime || t.startedAt);
          if (dt >= 300) {
            const db = t.doneBytes - (t._lastBytes || 0);
            const inst = db / (dt / 1000);
            t.speed = t.speed ? t.speed * 0.6 + inst * 0.4 : inst;
            t._lastTime = now;
            t._lastBytes = t.doneBytes;
            scheduleEmit();
          }
        }
      }
      if (!out.write(chunk)) {
        // 磁盘写入跟不上时暂停读取，避免大文件把内存打满
        req.pause();
        out.once('drain', () => req.resume());
      }
    });
    req.on('end', () => {
      if (finished) return;
      out.end(() => {
        if (finished) return;
        finished = true;
        const digest = hash.digest('hex');
        offer.doneFiles += 1;
        if (t) {
          t.doneFiles = offer.doneFiles;
          if (offer.singleFile) t.savePath = target;
        }
        if (offer.doneFiles >= offer.files.length) {
          if (t) {
            t.status = 'done';
            t.speed = 0;
          }
          emitHistory({
            type: 'transfer-end',
            id: String(batchId),
            status: 'done',
            save_path: t ? t.savePath : offer.saveDir,
            finished_at: nowIso(),
          });
          if (t) {
            setTimeout(() => {
              active.delete(batchId);
              offers.delete(batchId);
              scheduleEmit();
            }, 1200);
          } else {
            offers.delete(batchId);
          }
        }
        scheduleEmit();
        sendJson(res, 200, { ok: true, path: target, size: bytes, sha256: digest });
      });
    });
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Not Found');
}

function startHttpServer(forceRandom = false) {
  if (httpServer) return;
  const server = http.createServer((req, res) => {
    handleHttp(req, res).catch((e) => {
      console.error('[nearby] http handler error', e);
      try {
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: '服务内部错误' });
        else res.end();
      } catch {
        /* ignore */
      }
    });
  });
  httpServer = server;
  server.on('error', (e) => {
    console.error('[nearby] http server error', e && e.message ? e.message : e);
    try {
      server.close();
    } catch {
      /* ignore */
    }
    if (httpServer === server) httpServer = null;
    httpPort = 0;
    if (e && e.code === 'EADDRINUSE' && !forceRandom) {
      // 固定端口被占用时回退到随机端口，保证功能可用
      startHttpServer(true);
      return;
    }
    scheduleEmit();
  });
  const port = forceRandom ? 0 : settings.httpPort;
  server.listen(port, '0.0.0.0', () => {
    try {
      httpPort = server.address().port;
    } catch {
      httpPort = 0;
    }
    scheduleEmit();
    // 端口就绪后立即广播一次
    sendBeacon();
  });
}

function stopHttpServer() {
  if (httpServer) {
    try {
      httpServer.close();
    } catch {
      /* ignore */
    }
    httpServer = null;
  }
  httpPort = 0;
}

// ------------------------------------------------------------------
// 发送端：收集文件、offer、并发上传
// ------------------------------------------------------------------

function collectSendFiles(inputPaths) {
  const files = [];
  const cleaned = [];
  for (const raw of inputPaths || []) {
    const p = String(raw || '');
    if (!p) continue;
    try {
      const st = fs.statSync(p);
      cleaned.push({ abs: p, isDir: st.isDirectory(), name: path.basename(p) });
    } catch {
      /* 跳过不存在路径 */
    }
  }
  const singleDir = cleaned.length === 1 && cleaned[0].isDir;
  for (const item of cleaned) {
    if (!item.isDir) {
      files.push({ absPath: item.abs, relPath: item.name, size: safeStatSize(item.abs) });
      continue;
    }
    const prefix = singleDir ? '' : item.name + '/';
    walkDir(item.abs, prefix, files);
  }
  return { files, cleaned, singleDir };
}

function safeStatSize(p) {
  try {
    return fs.statSync(p).size;
  } catch {
    return 0;
  }
}

function walkDir(dir, prefix, out) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const ent of entries) {
    const abs = path.join(dir, ent.name);
    if (ent.isDirectory()) {
      walkDir(abs, prefix + ent.name + '/', out);
    } else if (ent.isFile()) {
      out.push({ absPath: abs, relPath: prefix + ent.name, size: safeStatSize(abs) });
    }
  }
}

function updateSpeed(t, doneBytes) {
  t.doneBytes = doneBytes;
  const now = Date.now();
  const dt = now - (t._lastTime || t.startedAt);
  if (dt >= 300) {
    const delta = doneBytes - (t._lastBytes || 0);
    const inst = delta / (dt / 1000);
    t.speed = t.speed ? t.speed * 0.6 + inst * 0.4 : inst;
    t._lastTime = now;
    t._lastBytes = doneBytes;
  }
  scheduleEmit();
}

function uploadOne(ip, port, batchId, file, onProgress) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    let sent = 0;
    const req = http.request(
      {
        host: ip,
        port,
        path: `/api/upload?batch=${encodeURIComponent(batchId)}&path=${encodeURIComponent(file.relPath)}`,
        method: 'POST',
        headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': file.size },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () => {
          try {
            const data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
            if (res.statusCode !== 200 || !data.ok) reject(new Error(data.error || `对方返回错误（${res.statusCode}）`));
            else if (data.sha256 && data.sha256 !== hash.digest('hex')) reject(new Error('文件完整性校验失败'));
            else resolve(data);
          } catch (e) {
            reject(new Error('对方响应异常'));
          }
        });
      },
    );
    req.on('error', (e) => reject(e));
    const rs = fs.createReadStream(file.absPath);
    rs.on('error', (e) => {
      try {
        req.destroy(e);
      } catch {
        /* ignore */
      }
      reject(new Error('读取文件失败：' + (e && e.message ? e.message : String(e))));
    });
    rs.on('data', (chunk) => {
      sent += chunk.length;
      hash.update(chunk);
      onProgress(sent);
    });
    rs.pipe(req);
  });
}

async function sendPaths(target, inputPaths) {
  const targetId = target && typeof target === 'object' ? target.deviceId : target;
  const peer = [...peers.values()].find((p) => p.deviceId === targetId) || (target && target.ip ? target : null);
  if (!peer && targetId && typeof targetId === 'string' && targetId.startsWith('manual:')) {
    // ignore
  }
  if (!peer) return { ok: false, error: '设备不在线或已被移除' };
  if (!settings.enabled || !peer.ip || !peer.port) return { ok: false, error: '附近同事功能未开启' };
  const { files, cleaned, singleDir } = collectSendFiles(inputPaths || []);
  if (!files.length) return { ok: false, error: '没有可发送的文件' };
  const totalBytes = files.reduce((a, f) => a + (f.size || 0), 0);
  const batchId = crypto.randomUUID();
  const first = cleaned[0];
  const singleFile = files.length === 1 && !singleDir;
  let batchName;
  if (singleDir) batchName = first.name;
  else if (singleFile) batchName = files[0].relPath;
  else batchName = `${settings.name}_${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}`;

  let offerRes;
  try {
    offerRes = await httpJson(
      peer.ip,
      peer.port,
      'POST',
      '/api/offer',
      {
        batchId,
        batchName,
        singleFile,
        totalBytes,
        from: { deviceId: settings.deviceId, name: settings.name },
        files: files.map((f) => ({ relPath: f.relPath, size: f.size })),
      },
      10 * 60 * 1000,
    );
  } catch (e) {
    return { ok: false, error: '联系对方失败：' + (e && e.message ? e.message : String(e)) };
  }
  if (!offerRes.data || !offerRes.data.accept) {
    const reason = offerRes.data && offerRes.data.error ? String(offerRes.data.error) : '对方拒绝了接收';
    return { ok: false, canceled: true, error: reason };
  }

  const t = {
    id: batchId,
    direction: 'send',
    peerName: peer.name,
    peerId: peer.deviceId,
    name: batchName,
    fileCount: files.length,
    doneFiles: 0,
    totalBytes,
    doneBytes: 0,
    status: 'transferring',
    error: null,
    savePath: null,
    startedAt: Date.now(),
    _lastTime: Date.now(),
    _lastBytes: 0,
    speed: 0,
    canceled: false,
  };
  active.set(batchId, t);
  emitHistory({
    type: 'transfer-start',
    item: {
      id: t.id,
      direction: 'send',
      peer_name: peer.name,
      peer_id: peer.deviceId,
      name: batchName,
      file_count: files.length,
      total_bytes: totalBytes,
      status: 'transferring',
      save_path: null,
      paths_json: JSON.stringify(inputPaths || []),
      created_at: nowIso(),
    },
  });
  scheduleEmit();

  const fail = (err) => {
    t.status = 'failed';
    t.error = err;
    t.speed = 0;
    emitHistory({ type: 'transfer-end', id: batchId, status: 'failed', error: err, finished_at: nowIso() });
    setTimeout(() => {
      active.delete(batchId);
      scheduleEmit();
    }, 1500);
    scheduleEmit();
    return { ok: false, error: err, transferId: batchId };
  };

  // 并发上传（限制 settings.concurrency）
  let failed = null;
  let uploadedBytes = 0;
  const queue = files.slice();
  const worker = async () => {
    while (queue.length && !t.canceled && !failed) {
      const f = queue.shift();
      try {
        await uploadOne(peer.ip, peer.port, batchId, f, (sent) => {
          updateSpeed(t, uploadedBytes + sent);
        });
        uploadedBytes += f.size;
        t.doneFiles += 1;
        t.doneBytes = Math.min(totalBytes, uploadedBytes);
        scheduleEmit();
      } catch (e) {
        if (!failed) failed = e;
      }
    }
  };
  const workers = [];
  const n = Math.max(1, Math.min(settings.concurrency || 2, files.length));
  for (let i = 0; i < n; i++) workers.push(worker());
  await Promise.all(workers);

  if (failed) {
    return fail(failed && failed.message ? failed.message : String(failed));
  }
  if (t.canceled) {
    t.status = 'canceled';
    t.speed = 0;
    emitHistory({ type: 'transfer-end', id: batchId, status: 'canceled', finished_at: nowIso() });
    setTimeout(() => {
      active.delete(batchId);
      scheduleEmit();
    }, 1200);
    scheduleEmit();
    return { ok: false, canceled: true, transferId: batchId };
  }
  t.status = 'done';
  t.doneFiles = files.length;
  t.doneBytes = totalBytes;
  t.speed = 0;
  emitHistory({ type: 'transfer-end', id: batchId, status: 'done', finished_at: nowIso() });
  scheduleEmit();
  setTimeout(() => {
    active.delete(batchId);
    scheduleEmit();
  }, 1500);
  return { ok: true, transferId: batchId };
}

// ------------------------------------------------------------------
// 分享（扫码下载）
// ------------------------------------------------------------------

function startShare(inputPaths) {
  const { files, cleaned, singleDir } = collectSendFiles(inputPaths || []);
  if (!files.length) return { ok: false, error: '请选择要分享的文件或文件夹' };
  const token = crypto.randomBytes(16).toString('hex');
  share = {
    token,
    files: files.map((f) => ({
      absPath: f.absPath,
      relPath: singleDir && cleaned[0] ? `${sanitizeSegment(cleaned[0].name)}/${f.relPath}` : f.relPath,
      name: path.basename(f.absPath),
      size: f.size,
    })),
    totalBytes: files.reduce((a, f) => a + (f.size || 0), 0),
    createdAt: nowIso(),
  };
  shareDownloadCount = 0;
  shareLastDownload = null;
  scheduleEmit();
  return { ok: true };
}

/** 向当前分享里追加文件/文件夹（保留原链接与二维码） */
function addShare(inputPaths) {
  if (!share) return startShare(inputPaths);
  const { files, cleaned, singleDir } = collectSendFiles(inputPaths || []);
  if (!files.length) return { ok: false, error: '请选择要添加的文件或文件夹' };
  const seen = new Map(share.files.map((f) => [f.absPath, f]));
  for (const f of files) {
    seen.set(f.absPath, {
      absPath: f.absPath,
      relPath: singleDir && cleaned[0] ? `${sanitizeSegment(cleaned[0].name)}/${f.relPath}` : f.relPath,
      name: path.basename(f.absPath),
      size: f.size,
    });
  }
  share.files = [...seen.values()];
  share.totalBytes = share.files.reduce((a, f) => a + (f.size || 0), 0);
  scheduleEmit();
  return { ok: true };
}

function removeShareFile(index) {
  if (!share) return { ok: false, error: '当前没有共享' };
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= share.files.length) return { ok: false, error: '文件不存在' };
  share.files.splice(i, 1);
  if (!share.files.length) {
    share = null;
    shareDownloadCount = 0;
    shareLastDownload = null;
  } else {
    share.totalBytes = share.files.reduce((a, f) => a + (f.size || 0), 0);
  }
  scheduleEmit();
  return { ok: true };
}

function stopShare() {
  share = null;
  shareDownloadCount = 0;
  shareLastDownload = null;
  scheduleEmit();
  return { ok: true };
}

// ------------------------------------------------------------------
// 生命周期 & IPC
// ------------------------------------------------------------------

function startServices() {
  if (started) return;
  started = true;
  startHttpServer();
  startDiscovery();
  if (beaconTimer) clearInterval(beaconTimer);
  beaconTimer = setInterval(() => {
    sendBeacon();
    cleanupPeers();
  }, BEACON_INTERVAL_MS);
  if (scanTimer) clearInterval(scanTimer);
  scanTimer = setInterval(() => {
    void probeManualPeers();
  }, 6000);
  setTimeout(() => void probeManualPeers(), 1500);
}

function stopServices() {
  if (!started) return;
  started = false;
  if (beaconTimer) {
    clearInterval(beaconTimer);
    beaconTimer = null;
  }
  if (scanTimer) {
    clearInterval(scanTimer);
    scanTimer = null;
  }
  stopDiscovery();
  stopHttpServer();
  peers.clear();
  share = null;
  scheduleEmit();
}

function applyEnabled() {
  if (settings.enabled) startServices();
  else stopServices();
}

function setupNearby(opts = {}) {
  mainWindowGetter = opts.getWindow || (() => null);
  loadSettings();
  ensureDir(settings.receiveDir);

  if (process.env.NEARBY_UDP_PORT) {
    settings.udpPort = Number(process.env.NEARBY_UDP_PORT) || DEFAULT_UDP_PORT;
  }

  ipcMain.handle('nearby:state', () => getPublicState());

  ipcMain.handle('nearby:update-settings', (_e, patch) => {
    if (!patch || typeof patch !== 'object') return getPublicState();
    if (typeof patch.name === 'string' && patch.name.trim()) settings.name = patch.name.trim().slice(0, 40);
    if (typeof patch.visible === 'boolean') settings.visible = patch.visible;
    if (typeof patch.enabled === 'boolean') {
      settings.enabled = patch.enabled;
      applyEnabled();
    }
    if (patch.concurrency !== undefined) settings.concurrency = Math.max(1, Math.min(4, Number(patch.concurrency) || 2));
    if (patch.httpPort !== undefined) {
      const next = Math.max(1024, Math.min(65535, Number(patch.httpPort) || 47811));
      if (next !== settings.httpPort) {
        settings.httpPort = next;
        if (settings.enabled) {
          stopHttpServer();
          startHttpServer();
        }
      }
    }
    if (typeof patch.receiveDir === 'string' && patch.receiveDir.trim()) {
      settings.receiveDir = patch.receiveDir.trim();
      ensureDir(settings.receiveDir);
    }
    saveSettings();
    if (settings.enabled && settings.visible) sendBeacon();
    scheduleEmit();
    return getPublicState();
  });

  ipcMain.handle('nearby:pick-receive-dir', async () => {
    const win = mainWindowGetter();
    const r = await dialog.showOpenDialog(win, { title: '选择接收文件的保存位置', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    settings.receiveDir = r.filePaths[0];
    ensureDir(settings.receiveDir);
    saveSettings();
    scheduleEmit();
    return { ok: true, path: settings.receiveDir };
  });

  ipcMain.handle('nearby:open-receive-dir', async () => {
    ensureDir(settings.receiveDir);
    const err = await shell.openPath(settings.receiveDir);
    return { ok: !err, error: err || null };
  });

  ipcMain.handle('nearby:send', async (_e, target, paths) => {
    try {
      return await sendPaths(target, paths || []);
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  });

  ipcMain.handle('nearby:cancel', (_e, transferId) => {
    const t = active.get(String(transferId));
    if (!t) return { ok: false, error: '任务不存在' };
    t.canceled = true;
    return { ok: true };
  });

  ipcMain.handle('nearby:share', (_e, paths) => {
    if (!settings.enabled) return { ok: false, error: '请先开启附近同事功能' };
    return startShare(paths || []);
  });

  ipcMain.handle('nearby:share-add', (_e, paths) => {
    if (!settings.enabled) return { ok: false, error: '请先开启附近同事功能' };
    return addShare(paths || []);
  });

  ipcMain.handle('nearby:share-remove', (_e, index) => removeShareFile(index));

  ipcMain.handle('nearby:stop-share', () => stopShare());

  ipcMain.handle('nearby:manual-add', async (_e, ip, port) => addManualPeer(ip, port));

  ipcMain.handle('nearby:refresh', async () => {
    await probeManualPeers();
    if (settings.enabled && settings.visible) sendBeacon();
    scheduleEmit();
    return getPublicState();
  });

  ipcMain.handle('nearby:copy-text', (_e, text) => {
    try {
      clipboard.writeText(String(text ?? ''));
      return { ok: true };
    } catch (e) {
      return { ok: false, error: e && e.message ? e.message : String(e) };
    }
  });

  // 自动启动
  if (settings.enabled) startServices();
  else scheduleEmit();

  app.on('before-quit', () => {
    stopServices();
  });

  return getPublicState();
}

// 供 preload 计算拖拽文件路径（webUtils.getPathForFile 需要在渲染/预加载侧调用，这里不涉及）
module.exports = { setupNearby, getPublicState };
