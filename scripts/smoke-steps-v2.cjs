// 冒烟（v2）：资料管理 + 搜索 + 版本组 + 随手记 + 深色模式 + 画布定位
module.exports = [
  {
    label: 'v2-seed',
    wait: 500,
    code: `(function(){
  const r = window.__pk.repo;
  const pid = r.listProjects()[0].id;
  const t = r.createTopic(pid, null, '资料检索测试主题');
  const f1 = r.addFileRef(pid, t, { path: 'C:/temp/可研报告-送审稿.docx', name: '可研报告-送审稿.docx', size: 20480, modified: 1766000000000 });
  const f2 = r.addFileRef(pid, null, { path: 'D:/资料/测绘地形图.dwg', name: '测绘地形图.dwg', size: 1234567, modified: 1766000001000 });
  r.setCanvasNote(pid, 'ref:' + f1, '送审稿，待专家评审');
  const noteId = r.createQuickNote('周五前把可研报告送审稿交给甲方', '#2563eb');
  const gid = r.createVersionGroup(pid, '可研报告');
  const m1 = r.addVersionMember(gid, pid, { path: 'C:/temp/可研报告-送审稿.docx', name: '可研报告-送审稿.docx', size: 20480, modified: 1766000000000, fingerprint: 'fp1' });
  const m2 = r.addVersionMember(gid, pid, { path: 'C:/temp/可研报告-最终版.docx', name: '可研报告-最终版.docx', size: 21300, modified: 1766000002000, fingerprint: 'fp2' });
  r.setVersionMemberStatus(m2, 'final');
  const g = r.listVersionGroups(pid).find(x => x.id === gid);
  const hit = r.searchAll('可研报告');
  const hit2 = r.searchAll('待专家评审');
  const hit3 = r.searchAll('测绘');
  window.__s = { pid, t, f1, f2, noteId, gid, m1, m2 };
  return JSON.stringify({
    pid,
    vgMembers: g.members.map(m => m.name + ':' + m.status),
    finalCount: g.members.filter(m => m.status === 'final').length,
    searchRefHit: hit.some(x => x.hits.some(h => h.kind === 'ref' && h.title === '可研报告-送审稿.docx')),
    searchNoteHit: hit.some(x => x.hits.some(h => h.kind === 'quickNote')),
    searchCanvasNoteHit: hit2.some(x => x.hits.some(h => h.kind === 'canvasNote')),
    searchRef2Hit: hit3.some(x => x.hits.some(h => h.kind === 'ref' && h.title === '测绘地形图.dwg')),
    outbox: r.outboxTotal()
  });
})()`,
  },
  {
    label: 'v2-open-palette',
    wait: 600,
    code: `(function(){
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
  return 'ctrl-k sent';
})()`,
  },
  {
    label: 'v2-type-search',
    wait: 600,
    code: `(function(){
  const input = document.querySelector('.cmdk input');
  if (!input) return 'no-input';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, '测绘');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return 'typed';
})()`,
  },
  {
    label: 'v2-palette-state',
    wait: 300,
    code: `JSON.stringify({
  paletteOpen: !!document.querySelector('.cmdk'),
  hasResult: document.body.innerText.includes('测绘地形图.dwg'),
  resultCount: document.querySelectorAll('.cmdk-item').length,
  hasMark: !!document.querySelector('.cmdk-mark')
})`,
  },
  {
    label: 'v2-palette-enter',
    wait: 2000,
    code: `(function(){
  const input = document.querySelector('.cmdk input');
  if (!input) return 'no-input';
  input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  return 'enter sent';
})()`,
  },
  {
    label: 'v2-after-enter',
    wait: 400,
    code: `JSON.stringify({
  hash: location.hash.slice(0, 110),
  hasCanvas: !!document.querySelector('.cv-flow'),
  hasFileProps: document.body.innerText.includes('文件引用') && document.body.innerText.includes('测绘地形图.dwg'),
  selectedNode: !!document.querySelector('.cv-node.is-selected'),
  errors: window.__errors
})`,
  },
  {
    label: 'v2-goto-materials',
    wait: 2000,
    code: `location.hash = '#/projects/' + window.__s.pid + '?tab=materials'; 'nav'`,
  },
  {
    label: 'v2-materials-state',
    wait: 500,
    code: `JSON.stringify({
  tableRows: document.querySelectorAll('.ant-table-row').length,
  hasRef1: document.body.innerText.includes('可研报告-送审稿.docx'),
  hasRef2: document.body.innerText.includes('测绘地形图.dwg'),
  hasVersionGroup: document.body.innerText.includes('可研报告-最终版.docx') && document.body.innerText.includes('版本组'),
  hasSearchBox: !!document.querySelector('.mat-toolbar input'),
  errors: window.__errors
})`,
  },
  {
    label: 'v2-materials-search',
    wait: 600,
    code: `(function(){
  const input = document.querySelector('.mat-toolbar input');
  if (!input) return 'no-input';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, '测绘');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return 'typed';
})()`,
  },
  {
    label: 'v2-materials-filtered',
    wait: 300,
    code: `JSON.stringify({
  rows: document.querySelectorAll('.ant-table-row').length,
  text: (document.querySelector('.ant-table-tbody') ? document.querySelector('.ant-table-tbody').innerText.slice(0, 120) : '')
})`,
  },
  {
    label: 'v2-theme-dark',
    wait: 500,
    code: `(function(){
  const items = document.querySelectorAll('.app-theme-row .ant-segmented-item');
  if (items.length < 2) return 'no-segmented:' + items.length;
  items[1].click();
  return 'clicked dark';
})()`,
  },
  {
    label: 'v2-theme-state',
    wait: 300,
    code: `JSON.stringify({
  dataTheme: document.documentElement.dataset.theme,
  bodyBg: getComputedStyle(document.body).backgroundColor,
  saved: (window.__pk.repo.listLocalState().find(x => x.key === 'ui_theme') || {}).value,
  errors: window.__errors
})`,
  },
  {
    label: 'v2-theme-light',
    wait: 400,
    code: `(function(){
  const items = document.querySelectorAll('.app-theme-row .ant-segmented-item');
  items[0].click();
  return 'clicked light';
})()`,
  },
  {
    label: 'v2-goto-notes',
    wait: 1600,
    code: `location.hash = '#/notes'; 'nav'`,
  },
  {
    label: 'v2-notes-state',
    wait: 400,
    code: `JSON.stringify({
  hasCard: document.querySelectorAll('.note-card').length,
  hasNoteText: document.body.innerText.includes('周五前把可研报告送审稿交给甲方'),
  errors: window.__errors
})`,
  },
  {
    label: 'v2-notes-create-type',
    wait: 900,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === '新建随手记');
  if (!btn) return 'no-btn';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v2-notes-type',
    wait: 800,
    code: `(function(){
  const card = document.querySelector('.note-card');
  if (!card) return 'no-card';
  const ta = card.querySelector('textarea');
  if (!ta) return 'no-textarea';
  ta.focus();
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, 'UI 写入的随手记内容：下周一开评审会');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  ta.blur();
  return 'typed';
})()`,
  },
  {
    label: 'v2-notes-saved',
    wait: 500,
    code: `JSON.stringify({
  savedInDb: window.__pk.repo.listQuickNotes().some(n => n.content === 'UI 写入的随手记内容：下周一开评审会'),
  errors: window.__errors
})`,
  },
];
