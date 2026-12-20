// 冒烟（v9 / 2.5.0）：资料文件同步（服务器共享存储 + 分块/SHA-256 上传 + 下载缓存解析 + 安全校验）
const DIR = 'C:/Users/Administrator/AppData/Local/Temp/xjjt-smoke-fixtures';
const ROOT = 'C:/Users/Administrator/AppData/Local/Temp/xjjt-smoke-fsroot';

module.exports = [
  {
    label: 'v9-open-sync',
    wait: 1500,
    code: `location.hash = '#/sync'; 'nav'`,
  },
  {
    label: 'v9-ui',
    wait: 700,
    code: `JSON.stringify({
  hasStorageLabel: document.body.innerText.includes('共享存储目录'),
  hasFileSyncCard: document.body.innerText.includes('资料文件同步'),
  hasUncField: document.body.innerText.includes('共享 UNC 路径'),
  errors: window.__errors
})`,
  },
  {
    label: 'v9-server-client-config',
    wait: 700,
    code: `(async function(){
  const d = window.__pk.desktop; const sync = window.__pk.sync;
  const s = await d.syncServerUpdate({ enabled: true, port: 18889, storageRoot: ${JSON.stringify(ROOT)} });
  await new Promise(r => setTimeout(r, 300));
  const s2 = await d.syncServerState();
  const url = 'http://127.0.0.1:18889';
  sync.setSyncConfig({ serverUrl: url, token: s2.token, autoSync: false });
  const t = await sync.testSyncConnection(url, s2.token);
  return JSON.stringify({ running: s2.running, storageRoot: s2.storageRoot, storageReady: s2.storageReady, tokenLen: s2.token.length, connOk: t.ok });
})()`,
  },
  {
    label: 'v9-upload-resolve',
    wait: 2000,
    code: `(async function(){
  const pk = window.__pk; const r = pk.repo; const d = pk.desktop; const fsync = pk.fileSync;
  const pid = r.createProject({ name: '文件同步冒烟项目', code: 'FS-SMOKE', stage_id: 'stage-02' });
  const t = r.createTopic(pid, null, '资料主题');
  const path = ${JSON.stringify(DIR + '/note-utf8.txt')};
  const st = (await d.statPaths([path]))[0] || {};
  const refId = r.addFileRef(pid, t, { path, name: 'note-utf8.txt', is_dir: 0, size: st.size ?? 0, modified: st.modified ?? null });
  await pk.sync.syncNow();
  await fsync.enqueuePendingUploads();
  await new Promise(res => setTimeout(res, 400));
  const ref = r.listFileRefs(pid).find(x => x.id === refId);
  const resolved = await fsync.resolveFileRefPath({ id: refId, path: 'Z:/no-such-dir/note-utf8.txt', name: ref.name, storage_path: ref.storage_path, sha256: ref.sha256 });
  // 安全：目录穿越下载应被拒绝
  const srv = await d.syncServerState();
  const bad = await d.syncRequest({ url: 'http://127.0.0.1:18889', method: 'GET', path: '/api/files/download?path=' + encodeURIComponent('../../Windows/win.ini'), token: srv.token });
  await pk.sync.syncNow();
  return JSON.stringify({
    storagePathOk: !!ref.storage_path && ref.storage_path.startsWith('materials/'),
    storagePath: ref.storage_path || '',
    sha256Len: (ref.sha256 || '').length,
    resolved: { ok: resolved.ok, source: resolved.source, cached: !!(resolved.path || '').includes('file-cache') },
    traversalRejected: bad.status === 400 || bad.status === 404 || bad.status === 401,
    serverChanges: (await d.syncServerState()).changeCount,
    errors: window.__errors
  });
})()`,
  },
  {
    label: 'v9-disable-server',
    wait: 500,
    code: `(async function(){ const s = await window.__pk.desktop.syncServerUpdate({ enabled: false }); return JSON.stringify({ enabled: s.enabled, running: s.running }); })()`,
  },
  {
    label: 'v9-final-errors',
    wait: 300,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
