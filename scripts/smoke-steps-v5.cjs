// 冒烟（v5）：全文检索（PDF/DOCX/XLSX/DXF/文本）+ 画布按类型收成列表 / 展开 / 编号 + 文件待办 + 数据备份设置
// 运行前先执行：node scripts/make-smoke-fixtures.cjs
const DIR = 'C:/Users/Administrator/AppData/Local/Temp/xjjt-smoke-fixtures';

module.exports = [
  {
    label: 'v5-extract',
    wait: 300,
    code: `(async function(){
  const d = window.__pk.desktop;
  const dir = ${JSON.stringify(DIR)};
  const out = {};
  for (const f of ['note-utf8.txt','sample.pdf','sample.docx','sample.xlsx','sample.dxf','photo-1.jpg','missing.pdf']) {
    const r = await d.extractText(dir + '/' + f);
    const t = r.text || '';
    out[f] = {
      ok: r.ok, status: r.status, len: t.length,
      alpha: t.includes('ALPHA_TOKEN'), pdf: t.includes('PDF_SMOKE_TOKEN'), docx: t.includes('DOCX_SMOKE_TOKEN'),
      xlsx: t.includes('XLSX_SMOKE_TOKEN'), dxf: t.includes('DXF_SMOKE_TOKEN'),
      msg: r.message
    };
  }
  return JSON.stringify(out);
})()`,
  },
  {
    label: 'v5-index-search',
    wait: 500,
    code: `(async function(){
  const r = window.__pk.repo;
  const fi = window.__pk.fileIndex;
  const dir = ${JSON.stringify(DIR)};
  const p = r.listProjects().find(x => x.code === 'XQ-2025-001') || r.listProjects()[0];
  const tid = r.createTopic(p.id, null, 'V5 全文检索与分组测试');
  const add = (name, size) => r.addFileRef(p.id, tid, { path: dir + '/' + name, name, size: size || 100, modified: 1766000000000 });
  const names = ['note-utf8.txt','sample.pdf','sample.docx','sample.xlsx','sample.dxf','photo-1.jpg','photo-2.png','drawing-1.pdf'];
  const refs = names.map((n) => add(n, n === 'sample.docx' ? 675 : 120));
  const sum = await fi.indexProjectFiles(p.id, { force: true });
  const refsNow = r.listFileRefs(p.id);
  const indexedOk = refs.filter(id => fi.isRefIndexed(refsNow.find(x => x.id === id))).length;
  const hasContentGroup = (q) => r.searchAll(q).some(g => g.label === '文件内容' && g.hits.length > 0);
  const content = {
    pdf: hasContentGroup('PDF_SMOKE_TOKEN'),
    docx: hasContentGroup('DOCX_SMOKE_TOKEN'),
    xlsx: hasContentGroup('XLSX_SMOKE_TOKEN'),
    dxf: hasContentGroup('DXF_SMOKE_TOKEN'),
    txt: hasContentGroup('ALPHA_TOKEN')
  };
  // 文件待办
  const todoId = r.createFileTodo(p.id, refs[0], 'V5 文件待办：核对版本');
  const c1 = r.fileTodoCounts(p.id)[refs[0]] || {};
  r.toggleTodo(todoId, true);
  const c2 = r.fileTodoCounts(p.id)[refs[0]] || {};
  r.toggleTodo(todoId, false);
  // 排序 + 一键编号
  const reversed = refs.slice().reverse();
  r.reorderFileRefs(reversed);
  const afterOrder = r.listFileRefs(p.id).filter(x => x.topic_id === tid).map(x => x.id);
  const num = r.renumberTopicFiles(p.id, tid);
  const topicAfter = r.listTopics(p.id).find(t => t.id === tid);
  const afterNum = r.listFileRefs(p.id).filter(x => x.topic_id === tid);
  window.__v5 = { pid: p.id, tid, refs, todoId };
  return JSON.stringify({
    sum, indexedOk,
    content,
    todo: { openBefore: c1.open, total: c1.total, openAfterDone: c2.open },
    order: { reversedApplied: afterOrder[0] === reversed[0], num, numbered: topicAfter && topicAfter.numbered, sort: afterNum.map(x => x.sort_order) }
  });
})()`,
  },
  {
    label: 'v5-goto-canvas',
    wait: 2600,
    code: `location.hash = '#/projects/' + window.__v5.pid + '?tab=canvas'; 'nav'`,
  },
  {
    label: 'v5-canvas-list',
    wait: 600,
    code: `JSON.stringify({
  nodes: document.querySelectorAll('.cv-node').length,
  groupNodes: document.querySelectorAll('.cv-kind-group').length,
  hasPdfGroup: document.body.innerText.includes('PDF · 2 项'),
  hasImageGroup: document.body.innerText.includes('图片 · 2 项'),
  hasV5Topic: document.body.innerText.includes('V5 全文检索与分组测试'),
  todoBadge: document.body.innerText.includes('待办 1'),
  numberedBadges: document.querySelectorAll('.cv-num').length,
  errors: window.__errors
})`,
  },
  {
    label: 'v5-goto-node-in-group',
    wait: 1800,
    code: `location.hash = '#/projects/' + window.__v5.pid + '?tab=canvas&node=' + encodeURIComponent('ref:' + window.__v5.refs[1]); 'nav'`,
  },
  {
    label: 'v5-node-in-group-focused',
    wait: 600,
    code: `JSON.stringify({
  selectedFile: document.body.innerText.includes('sample.pdf') && document.body.innerText.includes('本机路径'),
  expandedNodes: document.querySelectorAll('.cv-node').length,
  errors: window.__errors
})`,
  },
  {
    label: 'v5-fit-view',
    wait: 800,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('.cv-toolbar button')).find(b => (b.innerText || '').includes('适应视图'));
  if (btn) btn.click();
  return btn ? 'fit' : 'no-fit-btn';
})()`,
  },
  {
    label: 'v5-back-to-list-mode',
    wait: 700,
    code: `(function(){
  const el = Array.from(document.querySelectorAll('.cv-toolbar button')).find(x => (x.innerText || '').includes('收成列表'));
  if (el) el.click();
  return el ? 'clicked' : 'no-btn';
})()`,
  },
  {
    label: 'v5-click-group-node',
    wait: 700,
    code: `(function(){
  const el = Array.from(document.querySelectorAll('.react-flow__node')).find(x => (x.innerText || '').includes('PDF · 2 项'));
  if (!el) return 'no-group';
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  return 'clicked';
})()`,
  },
  {
    label: 'v5-group-props',
    wait: 400,
    code: `JSON.stringify({
  hasExpandBtn: document.body.innerText.includes('展开这 2 个文件'),
  hasItems: document.body.innerText.includes('sample.pdf') && document.body.innerText.includes('drawing-1.pdf'),
  panel: ((document.querySelector('.cv-props') || {}).innerText || '').slice(0, 200),
  errors: window.__errors
})`,
  },
  {
    label: 'v5-click-file-node',
    wait: 600,
    code: `(function(){
  const el = Array.from(document.querySelectorAll('.react-flow__node')).find(x => (x.innerText || '').includes('note-utf8.txt'));
  if (!el) return 'no-file';
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  return 'clicked';
})()`,
  },
  {
    label: 'v5-press-t',
    wait: 500,
    code: `(function(){
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 't', bubbles: true, cancelable: true }));
  return 'sent-t';
})()`,
  },
  {
    label: 'v5-todo-prompt',
    wait: 400,
    code: `JSON.stringify({
  visibleModals: Array.from(document.querySelectorAll('.ant-modal')).filter(el => el.offsetParent !== null).map(el => (el.querySelector('.ant-modal-title') || {}).innerText || ''),
  hasTodoSection: document.body.innerText.includes('文件待办'),
  errors: window.__errors
})`,
  },
  {
    label: 'v5-close-todo-prompt',
    wait: 400,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  if (!m) return 'no-modal';
  const b = Array.from(m.querySelectorAll('button')).find(x => (x.innerText || '').replace(/\\s+/g, '') === '取消');
  if (b) b.click();
  return b ? 'closed' : 'no-cancel';
})()`,
  },
  {
    label: 'v5-shift-t',
    wait: 500,
    code: `(function(){
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'T', shiftKey: true, bubbles: true, cancelable: true }));
  return 'sent-shift-t';
})()`,
  },
  {
    label: 'v5-shift-t-state',
    wait: 500,
    code: `JSON.stringify({
  dimmed: document.querySelectorAll('.cv-node.is-dim').length,
  hit: document.querySelectorAll('.cv-node.is-hit').length,
  errors: window.__errors
})`,
  },
  {
    label: 'v5-shift-t-off',
    wait: 400,
    code: `(function(){
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'T', shiftKey: true, bubbles: true, cancelable: true }));
  return 'sent';
})()`,
  },
  {
    label: 'v5-click-expand',
    wait: 900,
    code: `(function(){
  const el = Array.from(document.querySelectorAll('.cv-toolbar button')).find(x => (x.innerText || '').includes('展开全部'));
  if (!el) return 'no-btn';
  el.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v5-canvas-expanded',
    wait: 600,
    code: `JSON.stringify({
  nodes: document.querySelectorAll('.cv-node').length,
  groupNodes: document.querySelectorAll('.cv-kind-group').length,
  numberedBadges: document.querySelectorAll('.cv-num').length,
  errors: window.__errors
})`,
  },
  {
    label: 'v5-goto-materials',
    wait: 2000,
    code: `location.hash = '#/projects/' + window.__v5.pid + '?tab=materials'; 'nav'`,
  },
  {
    label: 'v5-materials-state',
    wait: 600,
    code: `JSON.stringify({
  hasTodoTag: document.body.innerText.includes('待办 1'),
  hasOnlyTodo: document.body.innerText.includes('只看要做的'),
  hasChecklist: document.body.innerText.includes('清单表'),
  hasFullText: document.body.innerText.includes('全文索引'),
  errors: window.__errors
})`,
  },
  {
    label: 'v5-materials-search',
    wait: 900,
    code: `(function(){
  const inp = document.querySelector('.mat-toolbar input');
  if (!inp) return 'no-input';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(inp, 'DOCX_SMOKE_TOKEN');
  inp.dispatchEvent(new Event('input', { bubbles: true }));
  return 'typed';
})()`,
  },
  {
    label: 'v5-materials-search-state',
    wait: 600,
    code: `JSON.stringify({
  hasContentHit: document.body.innerText.includes('内容命中'),
  hasSampleDocx: document.body.innerText.includes('sample.docx'),
  rowCount: document.querySelectorAll('.ant-table-row').length,
  errors: window.__errors
})`,
  },
  {
    label: 'v5-goto-settings',
    wait: 1600,
    code: `location.hash = '#/settings'; 'nav'`,
  },
  {
    label: 'v5-settings-state',
    wait: 600,
    code: `JSON.stringify({
  hasData: document.body.innerText.includes('数据与备份'),
  hasBackupBtn: document.body.innerText.includes('立即备份'),
  hasAuto: document.body.innerText.includes('自动备份'),
  hasLibraryDir: document.body.innerText.includes('附件（资料库文件）存放位置'),
  errors: window.__errors
})`,
  },
  {
    label: 'v5-backup-io',
    wait: 1200,
    code: `(async function(){
  const pk = window.__pk;
  const dir = ${JSON.stringify(DIR)} + '/backups';
  const bytes = pk.database.exportBytes();
  const w = await pk.desktop.backupWrite(dir, bytes);
  const list = await pk.desktop.backupList(dir);
  const rd = await pk.desktop.backupRead(w.path);
  let header = '';
  if (rd.ok && rd.bytes) header = String.fromCharCode(...rd.bytes.slice(0, 15));
  return JSON.stringify({ writeOk: w.ok, listCount: list.length, readOk: rd.ok, header, byteLen: rd.bytes ? rd.bytes.length : 0 });
})()`,
  },
  {
    label: 'v5-final-errors',
    wait: 400,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
