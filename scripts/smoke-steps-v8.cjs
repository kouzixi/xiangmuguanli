// 冒烟（v8 / 2.4.0）：同步服务端 + 客户端同步引擎 + 同步队列页
module.exports = [
  {
    label: 'v8-open-sync-page',
    wait: 1600,
    code: `location.hash = '#/sync'; 'nav'`,
  },
  {
    label: 'v8-sync-ui',
    wait: 800,
    code: `JSON.stringify({
  hasClientCard: document.body.innerText.includes('同步到服务器'),
  hasServerCard: document.body.innerText.includes('本机作为同步服务端'),
  hasOutboxTitle: document.body.innerText.includes('待上传队列 sync_outbox'),
  hasHealthTip: document.body.innerText.includes('所有项目的数据库记录'),
  errors: window.__errors
})`,
  },
  {
    label: 'v8-enable-server',
    wait: 800,
    code: `(async function(){
  const d = window.__pk.desktop;
  const s = await d.syncServerUpdate({ enabled: true, port: 18888 });
  await new Promise(r => setTimeout(r, 400));
  const s2 = await d.syncServerState();
  return JSON.stringify({ enabled: s2.enabled, running: s2.running, port: s2.port, tokenLen: s2.token.length, changeCount: s2.changeCount, error: s2.error });
})()`,
  },
  {
    label: 'v8-sync-flow',
    wait: 1500,
    code: `(async function(){
  const pk = window.__pk; const d = pk.desktop; const sync = pk.sync; const r = pk.repo;
  const srv = await d.syncServerState();
  const url = 'http://127.0.0.1:18888';
  const good = await sync.testSyncConnection(url, srv.token);
  const bad = await sync.testSyncConnection(url, 'bad-token');
  sync.setSyncConfig({ serverUrl: url, token: srv.token, autoSync: false });
  const pid = r.createProject({ name: '同步冒烟项目', code: 'SYNC-SMOKE', stage_id: 'stage-02', progress: 20 });
  const tid = r.createTopic(pid, null, '同步冒烟主题');
  r.createTodo({ title: '同步冒烟待办', project_id: pid, important: 1 });
  r.createQuickNote('同步冒烟便签');
  const res = await sync.syncNow();
  const after = await d.syncServerState();
  const outbox = r.outboxTotal();
  return JSON.stringify({
    good: good.ok, badRejected: !bad.ok && (bad.error || '').includes('令牌'),
    pid, res: { ok: res.ok, pushed: res.pushed, pulled: res.pulled, cursor: res.cursor, error: res.error || null },
    serverChanges: after.changeCount, serverSeq: after.seq, outboxAfter: outbox,
    cursorSaved: sync.getSyncStatus().cursor
  });
})()`,
  },
  {
    label: 'v8-sync-pull-echo',
    wait: 1200,
    code: `(async function(){
  const pk = window.__pk;
  const res = await pk.sync.syncNow();
  return JSON.stringify({ ok: res.ok, pushed: res.pushed, pulled: res.pulled, skipped: res.skipped, conflicts: res.conflicts, error: res.error || null, errors: window.__errors });
})()`,
  },
  {
    label: 'v8-sync-disable-server',
    wait: 600,
    code: `(async function(){
  const s = await window.__pk.desktop.syncServerUpdate({ enabled: false });
  return JSON.stringify({ enabled: s.enabled, running: s.running });
})()`,
  },
  {
    label: 'v8-final-errors',
    wait: 300,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
