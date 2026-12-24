// 双进程同步冒烟（v14b）：A = 服务端+推送方；B = 客户端拉取方，应记录「最近变更」
// 用法：先跑 A（输出 token/port），再跑 B（读环境变量）
const isA = process.env.SMOKE_ROLE === 'A';
if (isA) {
  module.exports = [
    { label: 'A-seed', wait: 800, code: `(function(){
        const r = window.__pk.repo;
        const pid = r.createProject({ name: '领导电脑上的正式项目', code: 'LEAD-1', owner_unit: '中铁大桥局' });
        r.createTopic(pid, null, '主桥上部结构');
        r.createTodo({ title: '复核索导管定位', project_id: pid });
        return 'seeded';
      })()` },
    { label: 'A-server', wait: 2500, code: `(async function(){
        await window.__pk.desktop.syncServerUpdate({ enabled: true, port: 8799, token: 'smoke-fixed-token-2' });
        const st = await window.__pk.desktop.syncServerState();
        window.__tok = st.token;
        return JSON.stringify({ running: st.running, port: st.port, token: st.token });
      })()` },
    { label: 'A-push', wait: 1200, code: `(async function(){
        const s = window.__pk.sync;
        s.setSyncConfig({ serverUrl: 'http://127.0.0.1:8799', token: window.__tok, autoSync: false });
        const r = await s.syncNow({ pushOnly: true });
        return JSON.stringify({ ok: r.ok, pushed: r.pushed, error: r.error });
      })()` },
    { label: 'A-final', wait: 300, code: `JSON.stringify({ errors: window.__errors })` },
  ];
} else {
  module.exports = [
    { label: 'B-connect', wait: 800, code: `(async function(){
        const s = window.__pk.sync;
        s.setSyncConfig({ serverUrl: 'http://127.0.0.1:8799', token: 'smoke-fixed-token-2', autoSync: false });
        const r = await s.testSyncConnection('http://127.0.0.1:8799', 'smoke-fixed-token-2');
        return JSON.stringify(r);
      })()` },
    { label: 'B-pull', wait: 2000, code: `(async function(){
        const r = await window.__pk.sync.syncNow({ pullOnly: true });
        return JSON.stringify({ ok: r.ok, pulled: r.pulled, error: r.error });
      })()` },
    { label: 'B-has-data', wait: 600, code: `(function(){
        const r = window.__pk.repo;
        const p = r.listProjects().find(x => x.code === 'LEAD-1');
        return JSON.stringify({ got: !!p, ownerUnit: p && p.owner_unit, topics: p ? r.listTopics(p.id).map(t => t.name) : [], todos: p ? r.listTodos({ projectId: p.id }).map(t => t.title) : [] });
      })()` },
    { label: 'B-recent', wait: 600, code: `(function(){
        const list = window.__pk.sync.listRecentChanges(50);
        return JSON.stringify({ count: list.length, rows: list.map(x => ({ tbl: x.tbl, label: window.__pk.sync.SYNC_TABLE_LABEL[x.tbl] || x.tbl, title: x.title, dev: x.deviceName })) });
      })()` },
    { label: 'B-final', wait: 300, code: `JSON.stringify({ errors: window.__errors })` },
  ];
}
