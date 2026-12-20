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
const DEFAULT_PORT = 8787;
const MAX_PULL_LIMIT = 1000;

let settingsFile = '';
let settings = null;
let server = null;
let actualPort = 0;
let serverError = null;
/** 内存里的变更日志：[{seq,tbl,rowId,payload,deviceId,createdAt}] */
let changes = [];
let seq = 0;
let loadedDataDir = '';

function nowIso() {
  return new Date().toISOString();
}

function defaultSettings() {
  return {
    enabled: false,
    port: DEFAULT_PORT,
    token: crypto.randomBytes(16).toString('hex'),
    dataDir: path.join(app.getPath('userData'), 'sync-server'),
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
  return {
    enabled: !!settings.enabled,
    running: !!server && !!actualPort,
    port: actualPort || settings.port,
    configuredPort: settings.port,
    token: settings.token,
    dataDir: settings.dataDir,
    dataFile: dataFile(),
    changeCount: changes.length,
    seq,
    error: serverError,
    urls: ips.map((ip) => `http://${ip}:${port}`),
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

async function handleRequest(req, res) {
  const urlObj = new URL(req.url || '/', 'http://localhost');
  const pathname = urlObj.pathname;

  // 鉴权（除根路径简单说明外，所有接口都要令牌）
  const token = String(req.headers['x-sync-token'] || '');
  if (token !== settings.token) {
    sendJson(res, 401, { ok: false, error: '同步令牌不正确' });
    return;
  }

  if (req.method === 'GET' && pathname === '/api/health') {
    sendJson(res, 200, { ok: true, app: APP_TAG, v: 1, seq, changes: changes.length, name: os.hostname() });
    return;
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
      out.push({ seq: c.seq, tbl: c.tbl, rowId: c.rowId, payload: c.payload, deviceId: c.deviceId, createdAt: c.createdAt });
      nextCursor = c.seq;
    }
    sendJson(res, 200, { ok: true, changes: out, nextCursor, hasMore, seq });
    return;
  }

  if (req.method === 'GET' && pathname === '/') {
    sendJson(res, 200, { ok: true, app: APP_TAG, message: '厦金大桥测控中心项目管理 · 同步服务' });
    return;
  }

  sendJson(res, 404, { ok: false, error: '接口不存在' });
}

function startServer() {
  stopServer();
  loadStore();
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

function setupSync() {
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
      needRestart = true;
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

  ipcMain.handle('sync:server-generate-token', () => {
    settings.token = crypto.randomBytes(16).toString('hex');
    saveSettings();
    return getServerState();
  });

  ipcMain.handle('sync:request', (_e, opts) => proxyRequest(opts || {}));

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
