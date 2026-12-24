// 冒烟（v14 / 2.9.0）：同步 —— 连接码、本机服务端+客户端回环同步、最近变更、首次连接清理示例
module.exports = [
  {
    label: 'v14-parse-connect-code',
    wait: 800,
    code: `(function(){
      const s = window.__pk.sync;
      const a = s.parseConnectCode('xjjt://sync?host=192.168.5.10&port=8787&token=abc123&name=' + encodeURIComponent('领导电脑'));
      const b = s.parseConnectCode('http://10.0.0.8:9000');
      const c = s.parseConnectCode('192.168.1.100:8787');
      const d = s.parseConnectCode('随便乱写');
      return JSON.stringify({ full: a, url: b, short: c, bad: d });
    })()`,
  },
  {
    label: 'v14-seed-samples',
    wait: 500,
    code: `(function(){
      const r = window.__pk.repo;
      const s1 = r.createProject({ name: '示例项目 · 测试清理', code: 'XQ-2025-009' });
      r.createContact({ name: '陈主任' });
      const d = window.__pk.projectPackage.detectSampleData();
      return JSON.stringify({ detectedTotal: d.total, projects: d.projects.map(p => p.name), contacts: d.contacts.map(c => c.name) });
    })()`,
  },
  {
    label: 'v14-server-enable',
    wait: 2500,
    code: `(async function(){
      const d = window.__pk.desktop;
      await d.syncServerUpdate({ enabled: true });
      const st = await d.syncServerState();
      window.__srv = st;
      return JSON.stringify({ running: st.running, port: st.port, urls: st.urls, hasCode: !!st.connectCode, codeHead: (st.connectCode || '').slice(0, 40), error: st.error });
    })()`,
  },
  {
    label: 'v14-client-connect-via-code',
    wait: 1500,
    code: `(async function(){
      const s = window.__pk.sync;
      const st = window.__srv;
      const parsed = s.parseConnectCode(st.connectCode);
      // 回环测试：把 host 换成 127.0.0.1
      s.setSyncConfig({ serverUrl: 'http://127.0.0.1:' + parsed.port, token: parsed.token, autoSync: false });
      const r = await s.testSyncConnection();
      return JSON.stringify({ parsed, configured: s.getSyncConfig().serverUrl, test: r });
    })()`,
  },
  {
    label: 'v14-make-change-and-push',
    wait: 1500,
    code: `(async function(){
      const r = window.__pk.repo;
      const pid = r.createProject({ name: '同步测试项目', code: 'SYNC-1', owner_unit: '本机单位' });
      r.createTopic(pid, null, '同步主题');
      window.__syncPid = pid;
      const res = await window.__pk.sync.syncNow();
      return JSON.stringify({ pushed: res.pushed, pulled: res.pulled, ok: res.ok, error: res.error });
    })()`,
  },
  {
    label: 'v14-server-has-change',
    wait: 800,
    code: `(async function(){
      const st = await window.__pk.desktop.syncServerState();
      return JSON.stringify({ changeCount: st.changeCount, seq: st.seq });
    })()`,
  },
  {
    label: 'v14-recent-changes',
    wait: 800,
    code: `(function(){
      const s = window.__pk.sync;
      const list = s.listRecentChanges(20);
      return JSON.stringify({ count: list.length, sample: list.slice(0, 5).map(x => ({ tbl: x.tbl, title: x.title, dev: x.deviceName, at: x.changedAt })) });
    })()`,
  },
  {
    label: 'v14-clear-recent',
    wait: 500,
    code: `(function(){
      const s = window.__pk.sync;
      s.clearRecentChanges();
      return JSON.stringify({ after: s.listRecentChanges().length });
    })()`,
  },
  {
    label: 'v14-first-connected-flag',
    wait: 500,
    code: `(function(){
      const r = window.__pk.repo;
      const flag = r.getLocalState('sync_first_connected');
      const stillSamples = window.__pk.projectPackage.detectSampleData().hasAny;
      return JSON.stringify({ flagBefore: flag, samplesStillThere: stillSamples });
    })()`,
  },
  {
    label: 'v14-cleanup-samples-fn',
    wait: 1200,
    code: `(function(){
      const pp = window.__pk.projectPackage;
      const r = window.__pk.repo;
      const res = pp.cleanupSampleData([window.__syncPid]);
      r.setLocalState('sync_first_connected', new Date().toISOString());
      return JSON.stringify({ cleaned: res, after: pp.detectSampleData().hasAny, flag: r.getLocalState('sync_first_connected') });
    })()`,
  },
  {
    label: 'v14-sync-page-ui',
    wait: 1500,
    code: `(function(){ location.hash = '#/sync'; return 'nav'; })()`,
  },
  {
    label: 'v14-sync-page-text',
    wait: 1500,
    code: `(function(){
      const text = document.body.innerText;
      return JSON.stringify({
        hasQuickConnect: text.includes('快速接入') || text.includes('粘贴连接码'),
        hasQrBtn: text.includes('连接二维码') || text.includes('二维码'),
        hasRecentCard: text.includes('最近变更'),
        running: text.includes('运行中'),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v14-final',
    wait: 300,
    code: `(async function(){
      try { await window.__pk.desktop.syncServerUpdate({ enabled: false }); } catch (e) {}
      return JSON.stringify({ errors: window.__errors });
    })()`,
  },
];
