// 同步服务端（内置于软件，某台常开电脑开启「本机作为同步服务端」即可）
// 极简增量同步服务：变更日志 append-only JSONL + 递增 seq 游标；令牌鉴权；局域网 HTTP。
// 客户端在渲染进程里通过 sync:request 代理请求，避免 file:// 页面直接 fetch 的 CORS 限制。
const http = require('node:http');
const https = require('node:https');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { app, dialog, ipcMain } = require('electron');

const APP_TAG = 'xjjt-sync';
const SYNC_PROTOCOL = 2; // 客户端协议版本：旧客户端连新服务端会被要求升级
const DEFAULT_PORT = 8787;
const MAX_PULL_LIMIT = 1000;
const CHUNK_SIZE = 8 * 1024 * 1024; // 8MB 分片，大文件可断点续传

let settingsFile = '';
let settings = null;
let server = null;
let actualPort = 0;
let serverError = null;
let mainWindowGetter = () => null;
let libraryDirGetter = () => '';
/** 内存里的变更日志：[{seq,tbl,rowId,payload,deviceId,createdAt}] */
let changes = [];
let seq = 0;
let loadedDataDir = '';
/** 文件索引：`${kind}:${sha256}` -> { kind, storageRel, sha256, size, name, createdAt } */
let filesIndex = {};
let loadedIndexDir = '';

function nowIso() {
  return new Date().toISOString();
}

/** 解码请求头里的设备名（客户端为兼容非 ASCII 做了 encodeURIComponent） */
function decodeHeaderText(v) {
  const s = String(v || '');
  if (!s) return '';
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function defaultSettings() {
  // 不硬编码任何机器相关的路径：共享存储目录默认放在软件数据目录下，用户可在界面改成任意盘 / 共享目录
  const base = app.getPath('userData');
  return {
    enabled: false,
    port: DEFAULT_PORT,
    token: crypto.randomBytes(16).toString('hex'),
    dataDir: path.join(base, 'sync-server'),
    storageRoot: path.join(base, 'shared'),
  };
}

function loadSettings() {
  settingsFile = path.join(app.getPath('userData'), 'sync.json');
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(settingsFile, 'utf8')) || {};
  } catch {
    raw = {};
  }
  const def = defaultSettings();
  settings = { ...def, ...raw };
  if (!settings.token) settings.token = def.token;
  settings.port = Math.max(1024, Math.min(65535, Number(settings.port) || DEFAULT_PORT));
  if (!settings.dataDir) settings.dataDir = def.dataDir;
  if (typeof settings.storageRoot !== 'string' || !settings.storageRoot.trim()) settings.storageRoot = def.storageRoot;
  saveSettings();
}

function saveSettings() {
  try {
    fs.mkdirSync(path.dirname(settingsFile), { recursive: true });
    fs.writeFileSync(settingsFile, JSON.stringify(settings, null, 2), 'utf8');
  } catch (e) {
    console.error('[sync] save settings failed', e);
  }
}

function dataFile() {
  return path.join(settings.dataDir, 'changes.jsonl');
}

function ensureDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
  } catch {
    /* ignore */
  }
}

function storageRoot() {
  const r = String(settings.storageRoot || '').trim();
  return r;
}

function tmpUploadDir() {
  const root = storageRoot();
  return root ? path.join(root, '.sync-tmp') : '';
}

function indexFilePath() {
  return path.join(settings.dataDir, 'files-index.json');
}

function loadFilesIndex() {
  if (loadedIndexDir === settings.dataDir) return;
  loadedIndexDir = settings.dataDir;
  filesIndex = {};
  try {
    const raw = JSON.parse(fs.readFileSync(indexFilePath(), 'utf8'));
    if (raw && typeof raw === 'object') filesIndex = raw;
  } catch {
    filesIndex = {};
  }
}

function saveFilesIndex() {
  try {
    ensureDir(settings.dataDir);
    const tmp = indexFilePath() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(filesIndex, null, 2), 'utf8');
    fs.renameSync(tmp, indexFilePath());
  } catch (e) {
    console.error('[sync] save files index failed', e);
  }
}

function sanitizeSegment(s) {
  const v = String(s ?? '')
    .replace(/[\\/:*?"<>|\u0000-\u001f]/g, '_')
    .replace(/^\.+$/, '_')
    .trim();
  return (v || '未命名').slice(0, 120);
}

function sanitizeRelDir(relDir) {
  return String(relDir ?? '')
    .replace(/\\/g, '/')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..')
    .slice(0, 10)
    .map(sanitizeSegment)
    .join('/');
}

function emitFileEvent(ev) {
  const win = mainWindowGetter();
  if (win && !win.isDestroyed()) {
    try {
      win.webContents.send('sync:file-event', ev);
    } catch {
      /* ignore */
    }
  }
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function loadStore() {
  if (loadedDataDir === settings.dataDir) return;
  loadedDataDir = settings.dataDir;
  changes = [];
  seq = 0;
  ensureDir(settings.dataDir);
  const file = dataFile();
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    return;
  }
  const lines = text.split('\n');
  for (const line of lines) {
    const t = line.trim();
    if (!t) continue;
    try {
      const rec = JSON.parse(t);
      if (!rec || !rec.tbl || rec.rowId === undefined || typeof rec.seq !== 'number') continue;
      changes.push(rec);
      if (rec.seq > seq) seq = rec.seq;
    } catch {
      /* 忽略损坏行（比如写到一半断电） */
    }
  }
  // 保持 seq 单调
  seq = Math.max(seq, changes.length);
}

function getIps() {
  const ips = [];
  try {
    const ifaces = os.networkInterfaces();
    for (const list of Object.values(ifaces)) {
      for (const info of list || []) {
        if (info.family === 'IPv4' && !info.internal) ips.push(info.address);
      }
    }
  } catch {
    /* ignore */
  }
  const score = (ip) => (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ? 2 : 3);
  ips.sort((a, b) => score(a) - score(b));
  return ips;
}

function getServerState() {
  const port = actualPort || settings.port;
  const ips = getIps();
  const ip = ips[0] || '';
  const token = settings.token || '';
  // 连接码：同事在「同步队列」页「粘贴连接码」即可一键接入（含地址 / 端口 / 令牌 / 本机名）
  const connectCode = `xjjt://sync?host=${ip}&port=${port}&token=${token}&name=${encodeURIComponent(os.hostname())}`;
  return {
    enabled: !!settings.enabled,
    running: !!server && !!actualPort,
    port: actualPort || settings.port,
    configuredPort: settings.port,
    token: settings.token,
    connectCode,
    dataDir: settings.dataDir,
    dataFile: dataFile(),
    changeCount: changes.length,
    seq,
    error: serverError,
    urls: ips.map((ip) => `http://${ip}:${port}`),
    storageRoot: settings.storageRoot || '',
    storageReady: !!(settings.storageRoot && fs.existsSync(settings.storageRoot)),
    updatesDir: settings.storageRoot ? path.join(settings.storageRoot, 'updates') : '',
  };
}

function sendJson(res, status, obj) {
  const body = Buffer.from(JSON.stringify(obj), 'utf8');
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readJsonBody(req, limit = 50 * 1024 * 1024) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let total = 0;
    req.on('data', (c) => {
      total += c.length;
      if (total > limit) {
        reject(new Error('请求数据过大'));
        try {
          req.destroy();
        } catch {
          /* ignore */
        }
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

function hashFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(filePath, { highWaterMark: 1024 * 1024 });
    rs.on('data', (c) => hash.update(c));
    rs.on('error', reject);
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

async function handleRequest(req, res) {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const pathname = urlObj.pathname;

  // ---- 软件更新（内网更新源；electron-updater generic provider 会直接 GET latest.yml 和安装包，不需要令牌）----
  if (req.method === 'GET' && pathname === '/api/update/latest.yml') {
    const root = storageRoot();
    if (!root) {
      sendJson(res, 404, { ok: false, error: '服务端未设置共享存储目录' });
      return;
    }
    try {
      const data = fs.readFileSync(path.join(root, 'updates', 'latest.yml'));
      res.writeHead(200, {
        'Content-Type': 'text/yaml; charset=utf-8',
        'Content-Length': data.length,
        'Cache-Control': 'no-store',
      });
      res.end(data);
    } catch {
      sendJson(res, 404, { ok: false, error: '服务器共享存储目录下还没有 updates/latest.yml（请在服务端「软件更新」处查看放置位置）' });
    }
    return;
  }
  if (req.method === 'GET' && pathname.startsWith('/api/update/')) {
    let name = '';
    try {
      name = decodeURIComponent(pathname.slice('/api/update/'.length));
    } catch {
      name = '';
    }
    if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
      sendJson(res, 400, { ok: false, error: '文件名无效' });
      return;
    }
    const root = storageRoot();
    if (!root) {
      sendJson(res, 404, { ok: false, error: '服务端未设置共享存储目录' });
      return;
    }
    const abs = path.join(root, 'updates', name);
    let st;
    try {
      st = fs.statSync(abs);
    } catch {
      sendJson(res, 404, { ok: false, error: '更新文件不存在' });
      return;
    }
    if (!st.isFile()) {
      sendJson(res, 404, { ok: false, error: '更新文件不存在' });
      return;
    }
    res.writeHead(200, {
      'Content-Type': 'application/octet-stream',
      'Content-Length': st.size,
      'Cache-Control': 'no-store',
    });
    const rs = fs.createReadStream(abs);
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

  // 鉴权（除更新文件 / 根路径外，所有接口都要令牌）
  const token = String(req.headers['x-sync-token'] || '');
  if (token !== settings.token) {
    sendJson(res, 401, { ok: false, error: '同步令牌不正确' });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true, app: APP_TAG, v: 1, protocol: SYNC_PROTOCOL, seq, changes: changes.length, name: os.hostname() });
    return;
  }

  // 同步协议版本校验：升级后的服务端拒绝过旧客户端写入，避免新旧表结构混写
  if (req.method === 'POST' && pathname === '/api/sync/push' || req.method === 'GET' && pathname === '/api/sync/pull') {
    const proto = Number(req.headers['x-sync-protocol'] || 0) || 0;
    if (proto < SYNC_PROTOCOL) {
      sendJson(res, 426, {
        ok: false,
        protocol: SYNC_PROTOCOL,
        error: '服务器已升级，本机客户端版本过旧，请先在「同步队列 › 软件更新」里检查更新并安装最新版后再同步',
      });
      return;
    }
  }

  if (req.method === 'POST' && pathname === '/api/sync/push') {
    let body;
    try {
      body = await readJsonBody(req);
    } catch (e) {
      sendJson(res, 400, { ok: false, error: e && e.message ? e.message : '请求格式错误' });
      return;
    }
    const list = Array.isArray(body.changes) ? body.changes : [];
    if (!list.length) {
      sendJson(res, 200, { ok: true, seqs: [], seq });
      return;
    }
    if (list.length > 500) {
      sendJson(res, 400, { ok: false, error: '单次推送数量过多（最多 500 条）' });
      return;
    }
    const deviceId = String(body.deviceId || '');
    // 设备名：优先 body.deviceName，其次请求头 X-Device-Name（客户端会对非 ASCII 做 encodeURIComponent）
    const headerName = decodeHeaderText(req.headers['x-device-name']);
    const deviceName = String(body.deviceName || headerName || '').slice(0, 120);
    const lines = [];
    const results = [];
    for (const ch of list) {
      if (!ch || typeof ch.tbl !== 'string' || !/^[a-z_]+$/.test(ch.tbl)) {
        sendJson(res, 400, { ok: false, error: '无效的表名' });
        return;
      }
      if (ch.rowId === undefined || ch.rowId === null) {
        sendJson(res, 400, { ok: false, error: '缺少 rowId' });
        return;
      }
      const payload = ch.payload;
      if (!payload || typeof payload !== 'object') {
        sendJson(res, 400, { ok: false, error: '缺少 payload' });
        return;
      }
      seq += 1;
      const rec = {
        seq,
        tbl: ch.tbl,
        rowId: String(ch.rowId),
        payload,
        deviceId,
        deviceName,
        createdAt: nowIso(),
      };
      changes.push(rec);
      lines.push(JSON.stringify(rec));
      results.push({ tbl: rec.tbl, rowId: rec.rowId, seq: rec.seq });
    }
    try {
      ensureDir(settings.dataDir);
      fs.appendFileSync(dataFile(), lines.join('\n') + '\n', 'utf8');
    } catch (e) {
      // 写盘失败：回滚内存里刚追加的记录
      for (let i = 0; i < results.length; i++) {
        changes.pop();
        seq -= 1;
      }
      sendJson(res, 500, { ok: false, error: '服务端保存失败：' + (e && e.message ? e.message : String(e)) });
      return;
    }
    sendJson(res, 200, { ok: true, results, seq });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/sync/pull') {
    const cursor = Math.max(0, parseInt(urlObj.searchParams.get('cursor') || '0', 10) || 0);
    const limit = Math.max(1, Math.min(MAX_PULL_LIMIT, parseInt(urlObj.searchParams.get('limit') || '300', 10) || 300));
    const out = [];
    let nextCursor = cursor;
    let hasMore = false;
    for (let i = 0; i < changes.length; i++) {
      const c = changes[i];
      if (c.seq <= cursor) continue;
      if (out.length >= limit) {
        hasMore = true;
        break;
      }
      out.push({
        seq: c.seq,
        tbl: c.tbl,
        rowId: c.rowId,
        payload: c.payload,
        deviceId: c.deviceId,
        deviceName: c.deviceName || '',
        createdAt: c.createdAt,
      });
      nextCursor = c.seq;
    }
    sendJson(res, 200, { ok: true, changes: out, nextCursor, hasMore, seq });
    return;
  }

  if (req.method === 'GET' && pathname === '/') {
    sendJson(res, 200, { ok: true, app: APP_TAG, message: '厦金大桥测控中心项目管理 · 同步服务' });
    return;
  }

  // ================= 文件同步（资料实体 / 资料库附件） =================
  if (pathname.startsWith('/api/files/')) {
    const root = storageRoot();
    if (!root) {
      sendJson(res, 400, { ok: false, error: '服务端未设置共享存储目录' });
      return;
    }
    ensureDir(root);
    ensureDir(path.join(root, 'materials'));
    ensureDir(path.join(root, 'library'));
    loadFilesIndex();

    if (req.method === 'POST' && pathname === '/api/files/init') {
      let body;
      try {
        body = await readJsonBody(req, 1024 * 1024);
      } catch {
        sendJson(res, 400, { ok: false, error: '请求格式错误' });
        return;
      }
      const kind = body.kind === 'library' ? 'library' : 'materials';
      const sha = String(body.sha256 || '').toLowerCase();
      const size = Number(body.size);
      const name = sanitizeSegment(body.name || '未命名');
      if (!/^[0-9a-f]{64}$/.test(sha)) {
        sendJson(res, 400, { ok: false, error: 'sha256 无效' });
        return;
      }
      if (!Number.isFinite(size) || size < 0) {
        sendJson(res, 400, { ok: false, error: '文件大小无效' });
        return;
      }
      const key = `${kind}:${sha}`;
      const hit = filesIndex[key];
      if (hit && hit.storageRel) {
        const abs = path.join(root, ...hit.storageRel.split('/'));
        if (fs.existsSync(abs)) {
          sendJson(res, 200, { ok: true, exists: true, storageRel: hit.storageRel, sha256: sha, size: hit.size ?? size });
          return;
        }
      }
      ensureDir(tmpUploadDir());
      const part = path.join(tmpUploadDir(), sha + '.part');
      let received = 0;
      try {
        received = fs.existsSync(part) ? fs.statSync(part).size : 0;
      } catch {
        received = 0;
      }
      if (received > size) {
        try {
          fs.truncateSync(part, 0);
        } catch {
          /* ignore */
        }
        received = 0;
      }
      sendJson(res, 200, { ok: true, exists: false, received, chunkSize: CHUNK_SIZE });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/files/chunk') {
      const sha = String(urlObj.searchParams.get('sha256') || '').toLowerCase();
      const offset = Number(urlObj.searchParams.get('offset'));
      const total = Number(urlObj.searchParams.get('size'));
      if (!/^[0-9a-f]{64}$/.test(sha) || !Number.isFinite(offset) || offset < 0) {
        req.resume();
        sendJson(res, 400, { ok: false, error: '参数无效' });
        return;
      }
      ensureDir(tmpUploadDir());
      const part = path.join(tmpUploadDir(), sha + '.part');
      let cur = 0;
      try {
        cur = fs.existsSync(part) ? fs.statSync(part).size : 0;
      } catch {
        cur = 0;
      }
      if (offset < cur) {
        req.resume();
        sendJson(res, 200, { ok: true, received: cur });
        return;
      }
      if (offset > cur) {
        req.resume();
        sendJson(res, 409, { ok: false, error: '分片偏移不连续', received: cur });
        return;
      }
      if (Number.isFinite(total) && total >= 0 && cur >= total) {
        req.resume();
        sendJson(res, 200, { ok: true, received: cur });
        return;
      }
      let bytes = 0;
      let failed = false;
      const ws = fs.createWriteStream(part, { flags: 'a' });
      const fail = (msg) => {
        if (failed) return;
        failed = true;
        try {
          ws.destroy();
        } catch {
          /* ignore */
        }
        try {
          sendJson(res, 500, { ok: false, error: msg });
        } catch {
          /* ignore */
        }
      };
      ws.on('error', () => fail('写入失败'));
      req.on('error', () => fail('接收中断'));
      req.on('data', (c) => {
        bytes += c.length;
        if (!ws.write(c)) {
          req.pause();
          ws.once('drain', () => req.resume());
        }
      });
      req.on('end', () => {
        if (failed) return;
        ws.end(() => {
          if (failed) return;
          if (Number.isFinite(total) && total >= 0 && cur + bytes > total) {
            try {
              fs.truncateSync(part, total);
            } catch {
              /* ignore */
            }
          }
          sendJson(res, 200, { ok: true, received: Math.min(Number.isFinite(total) ? total : Infinity, cur + bytes) });
        });
      });
      return;
    }

    if (req.method === 'POST' && pathname === '/api/files/finish') {
      let body;
      try {
        body = await readJsonBody(req, 1024 * 1024);
      } catch {
        sendJson(res, 400, { ok: false, error: '请求格式错误' });
        return;
      }
      const kind = body.kind === 'library' ? 'library' : 'materials';
      const sha = String(body.sha256 || '').toLowerCase();
      const size = Number(body.size);
      const name = sanitizeSegment(body.name || '未命名');
      const relDir = sanitizeRelDir(body.relDir || '');
      if (!/^[0-9a-f]{64}$/.test(sha)) {
        sendJson(res, 400, { ok: false, error: 'sha256 无效' });
        return;
      }
      const part = path.join(tmpUploadDir(), sha + '.part');
      if (!fs.existsSync(part)) {
        if (size === 0) {
          ensureDir(tmpUploadDir());
          fs.writeFileSync(part, Buffer.alloc(0));
        } else {
          sendJson(res, 404, { ok: false, error: '上传临时文件不存在' });
          return;
        }
      }
      const st = fs.statSync(part);
      if (st.size !== size) {
        sendJson(res, 400, { ok: false, error: `文件大小不一致（已收到 ${st.size}，应为 ${size}）` });
        return;
      }
      const digest = await hashFileSha256(part);
      if (digest !== sha) {
        try {
          fs.unlinkSync(part);
        } catch {
          /* ignore */
        }
        sendJson(res, 400, { ok: false, error: '文件 SHA-256 校验失败' });
        return;
      }
      const usedRels = new Set(Object.values(filesIndex).map((x) => x && x.storageRel).filter(Boolean));
      const dirRel = kind === 'library' ? '' : relDir;
      const ext = path.extname(name);
      const base = path.basename(name, ext);
      let fileName = name;
      let n = 1;
      let finalRel = '';
      for (;;) {
        finalRel = `${kind === 'library' ? 'library' : 'materials'}/${dirRel ? dirRel + '/' : ''}${fileName}`;
        const abs = path.join(root, ...finalRel.split('/'));
        if (!usedRels.has(finalRel) && !fs.existsSync(abs)) break;
        n += 1;
        fileName = `${base} (${n})${ext}`;
        if (n > 5000) break;
      }
      const destAbs = path.join(root, ...finalRel.split('/'));
      ensureDir(path.dirname(destAbs));
      try {
        try {
          fs.renameSync(part, destAbs);
        } catch {
          fs.copyFileSync(part, destAbs);
          fs.unlinkSync(part);
        }
      } catch (e) {
        sendJson(res, 500, { ok: false, error: '保存文件失败：' + String(e && e.message ? e.message : e) });
        return;
      }
      filesIndex[`${kind}:${sha}`] = { kind, storageRel: finalRel, sha256: sha, size, name, createdAt: nowIso() };
      saveFilesIndex();
      sendJson(res, 200, { ok: true, storageRel: finalRel, sha256: sha, size });
      return;
    }

    if (req.method === 'GET' && pathname === '/api/files/download') {
      const rel = String(urlObj.searchParams.get('path') || '').replace(/\\/g, '/');
      if (!/^(materials|library)\//.test(rel) || rel.includes('..')) {
        sendJson(res, 400, { ok: false, error: '文件路径无效' });
        return;
      }
      const rootResolved = path.resolve(root);
      const abs = path.resolve(rootResolved, ...rel.split('/'));
      if (!abs.startsWith(rootResolved + path.sep)) {
        sendJson(res, 400, { ok: false, error: '文件路径无效' });
        return;
      }
      let st;
      try {
        st = fs.statSync(abs);
      } catch {
        sendJson(res, 404, { ok: false, error: '文件不存在' });
        return;
      }
      if (!st.isFile()) {
        sendJson(res, 404, { ok: false, error: '不是文件' });
        return;
      }
      const filename = path.basename(abs);
      const range = req.headers.range;
      let start = 0;
      let end = st.size - 1;
      let status = 200;
      if (range) {
        const m = /^bytes=(\d*)-(\d*)$/.exec(String(range).trim());
        if (m) {
          if (m[1] !== '') start = Math.max(0, parseInt(m[1], 10) || 0);
          if (m[2] !== '') end = Math.min(st.size - 1, parseInt(m[2], 10));
          if (start > end || start >= st.size) {
            res.writeHead(416, { 'Content-Range': `bytes */${st.size}` });
            res.end();
            return;
          }
          status = 206;
        }
      }
      const headers = {
        'Content-Type': 'application/octet-stream',
        'Content-Length': end - start + 1,
        'Accept-Ranges': 'bytes',
        'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
        'Cache-Control': 'no-store',
      };
      if (status === 206) headers['Content-Range'] = `bytes ${start}-${end}/${st.size}`;
      res.writeHead(status, headers);
      if (req.method === 'HEAD') {
        res.end();
        return;
      }
      const rs = fs.createReadStream(abs, { start, end });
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

    sendJson(res, 404, { ok: false, error: '文件接口不存在' });
    return;
  }

  sendJson(res, 404, { ok: false, error: '接口不存在' });
}

function startServer() {
  stopServer();
  loadStore();
  loadFilesIndex();
  serverError = null;
  const srv = http.createServer((req, res) => {
    handleRequest(req, res).catch((e) => {
      console.error('[sync] handler error', e);
      try {
        if (!res.headersSent) sendJson(res, 500, { ok: false, error: '服务内部错误' });
        else res.end();
      } catch {
        /* ignore */
      }
    });
  });
  server = srv;
  srv.on('error', (e) => {
    console.error('[sync] server error', e && e.message ? e.message : e);
    serverError = e && e.code === 'EADDRINUSE' ? `端口 ${settings.port} 已被占用，请换一个端口` : String(e && e.message ? e.message : e);
    try {
      srv.close();
    } catch {
      /* ignore */
    }
    if (server === srv) server = null;
    actualPort = 0;
  });
  actualPort = settings.port;
  srv.listen(settings.port, '0.0.0.0', () => {
    try {
      actualPort = srv.address().port;
    } catch {
      actualPort = settings.port;
    }
    serverError = null;
  });
}

function stopServer() {
  if (server) {
    try {
      server.close();
    } catch {
      /* ignore */
    }
    server = null;
  }
  actualPort = 0;
}

// ---- 客户端代理请求（在 main 进程里发 HTTP，避免渲染进程 file:// 的跨域限制）----
function proxyRequest(opts) {
  return new Promise((resolve) => {
    let urlObj;
    try {
      urlObj = new URL(String(opts && opts.url ? opts.url : ''));
    } catch {
      resolve({ ok: false, error: '服务器地址格式不正确' });
      return;
    }
    if (urlObj.protocol !== 'http:' && urlObj.protocol !== 'https:') {
      resolve({ ok: false, error: '只支持 http / https' });
      return;
    }
    const basePath = urlObj.pathname.replace(/\/$/, '');
    const reqPath = String(opts.path || '/');
    const fullPath = `${basePath}${reqPath.startsWith('/') ? reqPath : '/' + reqPath}`;
    const isHttps = urlObj.protocol === 'https:';
    const mod = isHttps ? https : http;
    const payload = opts.body !== undefined && opts.body !== null ? Buffer.from(JSON.stringify(opts.body), 'utf8') : null;
    const headers = {};
    if (payload) {
      headers['Content-Type'] = 'application/json; charset=utf-8';
      headers['Content-Length'] = payload.length;
    }
    if (opts.token) headers['X-Sync-Token'] = String(opts.token);
    // 额外请求头（如 X-Device-Name）
    if (opts.headers && typeof opts.headers === 'object') {
      for (const [k, v] of Object.entries(opts.headers)) {
        if (v === undefined || v === null) continue;
        headers[String(k)] = String(v);
      }
    }
    const req = mod.request(
      {
        hostname: urlObj.hostname,
        port: urlObj.port || (isHttps ? 443 : 80),
        path: fullPath,
        method: opts.method || 'GET',
        headers,
        timeout: Math.max(1000, Number(opts.timeoutMs) || 20000),
      },
      (res) => {
        const chunks = [];
        let total = 0;
        res.on('data', (c) => {
          total += c.length;
          if (total > 100 * 1024 * 1024) {
            req.destroy(new Error('响应过大'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          try {
            const text = Buffer.concat(chunks).toString('utf8');
            const data = text ? JSON.parse(text) : {};
            resolve({ ok: true, status: res.statusCode || 0, data });
          } catch {
            resolve({ ok: false, status: res.statusCode || 0, error: '服务器响应解析失败' });
          }
        });
      },
    );
    req.on('timeout', () => req.destroy(new Error('连接超时')));
    req.on('error', (e) => resolve({ ok: false, error: e && e.message ? e.message : String(e) }));
    if (payload) req.write(payload);
    req.end();
  });
}

// ---- 文件上传 / 下载（在 main 进程做流式读写，避免阻塞渲染进程）----
function uploadChunkRaw(serverUrl, token, sha, offset, total, filePath, length) {
  return new Promise((resolve, reject) => {
    let u;
    try {
      u = new URL(String(serverUrl));
    } catch {
      reject(new Error('服务器地址无效'));
      return;
    }
    const isHttps = u.protocol === 'https:';
    const mod = isHttps ? https : http;
    const basePath = u.pathname.replace(/\/+$/, '');
    const reqPath = `${basePath}/api/files/chunk?sha256=${encodeURIComponent(sha)}&offset=${offset}&size=${total}`;
    const req = mod.request(
      {
        hostname: u.hostname,
        port: u.port || (isHttps ? 443 : 80),
        path: reqPath,
        method: 'POST',
        headers: {
          'X-Sync-Token': token,
          'Content-Type': 'application/octet-stream',
          'Content-Length': length,
        },
        timeout: 120000,
      },
      (res) => {
        const chunks = [];
        let tot = 0;
        res.on('data', (c) => {
          tot += c.length;
          if (tot > 1024 * 1024) {
            req.destroy(new Error('响应过大'));
            return;
          }
          chunks.push(c);
        });
        res.on('end', () => {
          try {
            const text = Buffer.concat(chunks).toString('utf8');
            const data = text ? JSON.parse(text) : {};
            if (res.statusCode === 200 && data.ok) resolve(data);
            else reject(new Error(data.error || `分块上传失败（${res.statusCode}）`));
          } catch {
            reject(new Error('服务器响应异常'));
          }
        });
      },
    );
    let rs = null;
    req.on('timeout', () => req.destroy(new Error('分块上传超时')));
    req.on('error', (e) => {
      try {
        if (rs) rs.destroy();
      } catch {
        /* ignore */
      }
      reject(e);
    });
    rs = fs.createReadStream(filePath, { start: offset, end: offset + length - 1 });
    rs.on('error', (e) => {
      try {
        req.destroy(e);
      } catch {
        /* ignore */
      }
      reject(e);
    });
    rs.pipe(req);
  });
}

async function uploadLocalFile(task) {
  const taskId = String(task && task.taskId ? task.taskId : '');
  const kind = task && task.kind === 'library' ? 'library' : 'materials';
  let src = task && task.sourcePath ? String(task.sourcePath) : '';
  if (!src && kind === 'library' && task && task.libraryRel) {
    src = path.join(libraryDirGetter() || '', String(task.libraryRel));
  }
  const name = sanitizeSegment(task && task.name ? task.name : src ? path.basename(src) : '未命名');
  const emit = (ev) => emitFileEvent({ taskId, kind, name, ...ev });
  try {
    if (!task || !task.serverUrl || !task.token) throw new Error('未配置同步服务器');
    if (!src || !fs.existsSync(src)) return { ok: false, skipped: true, error: '本机文件不存在' };
    const st = fs.statSync(src);
    if (!st.isFile()) return { ok: false, skipped: true, error: '不是文件' };
    const size = st.size;
    emit({ direction: 'upload', phase: 'hashing', loaded: 0, total: size });
    const sha = await new Promise((resolve, reject) => {
      const hash = crypto.createHash('sha256');
      const rs = fs.createReadStream(src, { highWaterMark: 1024 * 1024 });
      let loaded = 0;
      let last = 0;
      const t0 = Date.now();
      rs.on('data', (c) => {
        hash.update(c);
        loaded += c.length;
        const now = Date.now();
        if (now - last > 350) {
          last = now;
          emit({ direction: 'upload', phase: 'hashing', loaded, total: size, speed: loaded / Math.max(0.001, (now - t0) / 1000) });
        }
      });
      rs.on('error', reject);
      rs.on('end', () => resolve(hash.digest('hex')));
    });
    const init = await proxyRequest({
      url: task.serverUrl,
      method: 'POST',
      path: '/api/files/init',
      token: task.token,
      body: { kind, name, size, sha256: sha, relDir: task.relDir || '' },
      timeoutMs: 30000,
    });
    if (!init.ok) throw new Error(init.error || '连接服务器失败');
    if (init.status === 401) throw new Error('同步令牌不正确');
    const idata = init.data || {};
    if (init.status !== 200 || !idata.ok) throw new Error(idata.error || `服务器返回错误（${init.status}）`);
    if (idata.exists && idata.storageRel) {
      emit({ direction: 'upload', phase: 'exists', loaded: size, total: size, storageRel: idata.storageRel });
      return { ok: true, storageRel: idata.storageRel, sha256: sha, size, existed: true };
    }
    let offset = Number(idata.received) || 0;
    const chunkSize = Number(idata.chunkSize) || CHUNK_SIZE;
    let fails = 0;
    let lastEmit = 0;
    const tStart = Date.now();
    const startOffset = offset;
    while (offset < size) {
      const len = Math.min(chunkSize, size - offset);
      try {
        const r = await uploadChunkRaw(task.serverUrl, task.token, sha, offset, size, src, len);
        const rec = Number(r.received);
        offset = Number.isFinite(rec) ? rec : offset + len;
        fails = 0;
        const now = Date.now();
        if (now - lastEmit > 350 || offset >= size) {
          lastEmit = now;
          const elapsed = Math.max(0.001, (now - tStart) / 1000);
          emit({ direction: 'upload', phase: 'uploading', loaded: offset, total: size, speed: (offset - startOffset) / elapsed });
        }
      } catch (e) {
        fails++;
        if (fails > 6) throw new Error('分块上传失败：' + (e && e.message ? e.message : String(e)));
        await sleep(Math.min(4000, 400 * fails));
        try {
          const re = await proxyRequest({
            url: task.serverUrl,
            method: 'POST',
            path: '/api/files/init',
            token: task.token,
            body: { kind, name, size, sha256: sha, relDir: task.relDir || '' },
            timeoutMs: 20000,
          });
          if (re && re.ok && re.data && re.data.exists && re.data.storageRel) {
            emit({ direction: 'upload', phase: 'done', loaded: size, total: size, storageRel: re.data.storageRel });
            return { ok: true, storageRel: re.data.storageRel, sha256: sha, size, existed: true };
          }
          const rec = Number(re && re.data && re.data.received);
          if (Number.isFinite(rec) && rec > offset) offset = rec;
        } catch {
          /* ignore */
        }
      }
    }
    const fin = await proxyRequest({
      url: task.serverUrl,
      method: 'POST',
      path: '/api/files/finish',
      token: task.token,
      body: { kind, name, size, sha256: sha, relDir: task.relDir || '' },
      timeoutMs: 180000,
    });
    if (!fin.ok) throw new Error(fin.error || '完成上传失败');
    if (fin.status === 401) throw new Error('同步令牌不正确');
    const fdata = fin.data || {};
    if (fin.status !== 200 || !fdata.ok) throw new Error(fdata.error || `服务器返回错误（${fin.status}）`);
    emit({ direction: 'upload', phase: 'done', loaded: size, total: size, storageRel: fdata.storageRel });
    return { ok: true, storageRel: fdata.storageRel, sha256: sha, size };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    emit({ direction: 'upload', phase: 'failed', error: msg });
    return { ok: false, error: msg };
  }
}

async function downloadCachedFile(task) {
  const taskId = String(task && task.taskId ? task.taskId : '');
  const name = sanitizeSegment(task && task.name ? task.name : '文件');
  const storageRel = String(task && task.storageRel ? task.storageRel : '');
  const sha = String(task && task.sha256 ? task.sha256 : '');
  const emit = (ev) => emitFileEvent({ taskId, kind: 'download', name, ...ev });
  try {
    if (!task || !task.serverUrl || !task.token) throw new Error('未配置同步服务器');
    if (!storageRel) throw new Error('没有服务器文件路径');
    const cacheDir = path.join(app.getPath('userData'), 'file-cache');
    ensureDir(cacheDir);
    const cacheName = `${sha ? sha.slice(0, 16) : 'file'}_${name}`;
    const finalPath = path.join(cacheDir, cacheName);
    if (fs.existsSync(finalPath)) return { ok: true, path: finalPath, cached: true };
    const partPath = finalPath + '.part';
    let start = 0;
    try {
      start = fs.existsSync(partPath) ? fs.statSync(partPath).size : 0;
    } catch {
      start = 0;
    }
    const u = new URL(String(task.serverUrl));
    const isHttps = u.protocol === 'https:';
    const mod = isHttps ? https : http;
    const basePath = u.pathname.replace(/\/+$/, '');
    const reqPath = `${basePath}/api/files/download?path=${encodeURIComponent(storageRel)}`;
    const headers = { 'X-Sync-Token': task.token };
    if (start > 0) headers.Range = `bytes=${start}-`;
    const result = await new Promise((res2, rej2) => {
      const req = mod.request(
        {
          hostname: u.hostname,
          port: u.port || (isHttps ? 443 : 80),
          path: reqPath,
          method: 'GET',
          headers,
          timeout: 5 * 60 * 1000,
        },
        (res) => {
          if (res.statusCode === 401) {
            res.resume();
            rej2(new Error('同步令牌不正确'));
            return;
          }
          if (res.statusCode !== 200 && res.statusCode !== 206) {
            const cs = [];
            res.on('data', (c) => cs.push(c));
            res.on('end', () => {
              let msg = '';
              try {
                msg = JSON.parse(Buffer.concat(cs).toString('utf8')).error || '';
              } catch {
                /* ignore */
              }
              rej2(new Error(msg || `下载失败（${res.statusCode}）`));
            });
            return;
          }
          const append = res.statusCode === 206 && start > 0;
          if (!append) {
            start = 0;
            try {
              if (fs.existsSync(partPath)) fs.unlinkSync(partPath);
            } catch {
              /* ignore */
            }
          }
          let total = 0;
          const cr = res.headers['content-range'];
          const cl = Number(res.headers['content-length'] || 0);
          if (cr) {
            const m = /\/(\d+)$/.exec(String(cr));
            if (m) total = Number(m[1]);
          }
          if (!total) total = start + cl;
          const ws = fs.createWriteStream(partPath, { flags: append ? 'a' : 'w' });
          let loaded = start;
          let lastEmit = 0;
          const t0 = Date.now();
          res.on('data', (c) => {
            loaded += c.length;
            const now = Date.now();
            if (now - lastEmit > 350) {
              lastEmit = now;
              emit({ direction: 'download', phase: 'downloading', loaded, total, speed: (loaded - start) / Math.max(0.001, (now - t0) / 1000) });
            }
          });
          res.on('error', (e) => {
            try {
              ws.destroy();
            } catch {
              /* ignore */
            }
            rej2(e);
          });
          ws.on('error', rej2);
          res.pipe(ws);
          ws.on('finish', () => {
            try {
              if (fs.existsSync(finalPath)) fs.unlinkSync(finalPath);
              fs.renameSync(partPath, finalPath);
            } catch (e) {
              rej2(e);
              return;
            }
            res2({ loaded, total });
          });
        },
      );
      req.on('timeout', () => req.destroy(new Error('下载超时')));
      req.on('error', rej2);
      req.end();
    });
    emit({ direction: 'download', phase: 'done', loaded: result.loaded, total: result.total });
    return { ok: true, path: finalPath };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    emit({ direction: 'download', phase: 'failed', error: msg });
    return { ok: false, error: msg };
  }
}

function setupSync(opts = {}) {
  mainWindowGetter = opts.getWindow || (() => null);
  libraryDirGetter = opts.getLibraryDir || (() => '');
  loadSettings();

  ipcMain.handle('sync:server-state', () => {
    loadStore();
    return getServerState();
  });

  ipcMain.handle('sync:server-update', (_e, patch) => {
    if (!patch || typeof patch !== 'object') return getServerState();
    let needRestart = false;
    if (typeof patch.enabled === 'boolean') {
      settings.enabled = patch.enabled;
      if (patch.enabled && settings.storageRoot) {
        ensureDir(settings.storageRoot);
        ensureDir(path.join(settings.storageRoot, 'materials'));
        ensureDir(path.join(settings.storageRoot, 'library'));
        ensureDir(path.join(settings.storageRoot, 'updates'));
      }
    }
    if (patch.port !== undefined) {
      const next = Math.max(1024, Math.min(65535, Number(patch.port) || DEFAULT_PORT));
      if (next !== settings.port) {
        settings.port = next;
        needRestart = true;
      }
    }
    if (typeof patch.token === 'string' && patch.token.trim()) {
      settings.token = patch.token.trim();
    }
    if (typeof patch.dataDir === 'string' && patch.dataDir.trim() && patch.dataDir.trim() !== settings.dataDir) {
      settings.dataDir = patch.dataDir.trim();
      loadedDataDir = '';
      loadedIndexDir = '';
      needRestart = true;
    }
    if (typeof patch.storageRoot === 'string') {
      const next = patch.storageRoot.trim();
      if (next !== (settings.storageRoot || '')) {
        settings.storageRoot = next;
        if (next) {
          ensureDir(next);
          ensureDir(path.join(next, 'materials'));
          ensureDir(path.join(next, 'library'));
          ensureDir(path.join(next, 'updates'));
        }
      }
    }
    saveSettings();
    if (settings.enabled) {
      if (needRestart || !server) startServer();
    } else if (server) {
      stopServer();
    }
    return getServerState();
  });

  ipcMain.handle('sync:pick-data-dir', async () => {
    const r = await dialog.showOpenDialog({ title: '选择同步服务端数据存放文件夹', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const next = r.filePaths[0];
    if (next !== settings.dataDir) {
      settings.dataDir = next;
      loadedDataDir = '';
      saveSettings();
      if (settings.enabled) startServer();
    }
    return { ok: true, path: next, state: getServerState() };
  });

  ipcMain.handle('sync:pick-storage-root', async () => {
    const r = await dialog.showOpenDialog({ title: '选择共享存储目录（任意硬盘 / 共享盘上的文件夹）', properties: ['openDirectory', 'createDirectory'] });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const next = r.filePaths[0];
    settings.storageRoot = next;
    ensureDir(next);
    ensureDir(path.join(next, 'materials'));
    ensureDir(path.join(next, 'library'));
    ensureDir(path.join(next, 'updates'));
    saveSettings();
    return { ok: true, path: next, state: getServerState() };
  });

  ipcMain.handle('sync:server-generate-token', () => {
    settings.token = crypto.randomBytes(16).toString('hex');
    saveSettings();
    return getServerState();
  });

  ipcMain.handle('sync:request', (_e, opts) => proxyRequest(opts || {}));

  ipcMain.handle('sync:upload-file', async (_e, task) => uploadLocalFile(task || {}));
  ipcMain.handle('sync:download-file', async (_e, task) => downloadCachedFile(task || {}));

  if (settings.storageRoot) {
    try {
      ensureDir(settings.storageRoot);
      ensureDir(path.join(settings.storageRoot, 'materials'));
      ensureDir(path.join(settings.storageRoot, 'library'));
      ensureDir(path.join(settings.storageRoot, 'updates'));
    } catch {
      /* ignore */
    }
  }
  if (settings.enabled) {
    try {
      startServer();
    } catch (e) {
      console.error('[sync] start failed', e);
    }
  }

  app.on('before-quit', () => {
    stopServer();
  });

  return getServerState();
}

module.exports = { setupSync, getServerState };
