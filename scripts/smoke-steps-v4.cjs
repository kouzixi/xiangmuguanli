// 冒烟（v4）：知识库 + 项目审查 + 交付记录 + 任务升级 + 自定义字段 + 画布网址引用
module.exports = [
  {
    label: 'v4-repo-check',
    wait: 600,
    code: `(function(){
  const r = window.__pk.repo;
  const p = r.listProjects().find(x => x.code === 'XQ-2025-001') || r.listProjects()[0];
  if (!p) return JSON.stringify({ error: '没有可用项目' });
  window.__s = { pid: p.id };
  const docs0 = r.listKnowledgeDocs().length;
  const reviews0 = r.listReviews(p.id).length;
  const fields0 = r.getProjectFieldDefs();
  const extra0 = r.parseProjectExtra(p.extra);
  const links0 = r.listWebLinks(p.id).length;
  const taskTodo = r.listTodos({ projectId: p.id }).find(t => t.progress != null);
  const tid = r.createTodo({ title: '冒烟任务', project_id: p.id, progress: 35, start_date: '2026-12-19', stage_id: 'stage-03', due_date: '2026-12-30' });
  const taskAfter = r.listTodos({ projectId: p.id }).find(t => t.id === tid);
  r.deleteTodo(tid);

  const docId = r.createKnowledgeDoc(null, '冒烟文档');
  r.updateKnowledgeDoc(docId, { title: '冒烟文档', content: '# 标题\\n\\n**冒烟关键字** 内容' });
  const docAfter = r.getKnowledgeDoc(docId);
  const docHit = r.searchAll('冒烟关键字').some(g => g.hits.some(h => h.kind === 'doc'));
  r.deleteKnowledgeDoc(docId);
  const docGone = !r.getKnowledgeDoc(docId);

  let contact = r.listContacts()[0];
  if (!contact) { const cid = r.createContact({ name: '冒烟联系人' }); contact = r.listContacts().find(c => c.id === cid); }
  const rid = r.createReview(p.id, { level: '局审', status: 'passed', review_date: '2026-12-20', opinion: '通过' });
  r.addReviewParticipant(rid, 'contact', contact.id, ['评审专家', '专家组长'], null);
  const revAfter = r.listReviews(p.id).find(x => x.id === rid);
  r.updateReview(rid, { status: 'conditional' });
  const revAfter2 = r.listReviews(p.id).find(x => x.id === rid);
  r.deleteReview(rid);
  const revGone = !r.listReviews(p.id).some(x => x.id === rid);

  const did = r.createDelivery(p.id, { title: '冒烟交付', method: '电子交付', recipients: ['陈主任'] });
  r.addDeliveryItem(did, p.id, { name: '测试文件.pdf', sourcePath: 'C:/x/测试文件.pdf', size: 1234, fingerprint: 'fp-smoke' });
  const dlAfter = r.listDeliveries(p.id).find(x => x.id === did);
  r.deleteDelivery(did);
  const dlGone = !r.listDeliveries(p.id).some(x => x.id === did);

  const lid = r.createWebLink(p.id, null, 'https://example.com/policy', '政策原文');
  r.updateWebLink(lid, { note: '示例备注' });
  const linksAfter = r.listWebLinks(p.id);
  const linkHit = r.searchAll('政策原文').some(g => g.hits.some(h => h.kind === 'link'));
  window.__s.linkId = lid;

  return JSON.stringify({
    schemaOk: { docs0, reviews0, fields0: fields0.length, extra0, links0, hasTask: !!taskTodo, taskStage: taskTodo && taskTodo.stage_name, taskCrud: taskAfter ? { progress: taskAfter.progress, start: taskAfter.start_date, stage: taskAfter.stage_name } : null },
    doc: { textHasKeyword: (docAfter.content_text || '').includes('冒烟关键字'), hit: docHit, gone: docGone },
    review: { parts: revAfter ? revAfter.participants.length : 0, roles: revAfter && revAfter.participants[0] ? revAfter.participants[0].roles : [], statusUpdated: revAfter2 && revAfter2.status === 'conditional', gone: revGone },
    delivery: { items: dlAfter ? dlAfter.items.length : 0, recipients: dlAfter ? dlAfter.recipients : [], gone: dlGone },
    link: { count: linksAfter.length, hit: linkHit }
  });
})()`,
  },
  { label: 'v4-goto-canvas', wait: 2300, code: `location.hash = '#/projects/' + window.__s.pid + '?tab=canvas'; 'nav'` },
  {
    label: 'v4-canvas-state',
    wait: 500,
    code: `JSON.stringify({
  nodes: document.querySelectorAll('.cv-node').length,
  hasPolicy: document.body.innerText.includes('政策原文'),
  hasLinkBadge: document.body.innerText.includes('网址'),
  errors: window.__errors
})`,
  },
  {
    label: 'v4-click-link',
    wait: 900,
    code: `(function(){
  const el = Array.from(document.querySelectorAll('.react-flow__node')).find(x => x.textContent.includes('政策原文'));
  if (!el) return 'not-found';
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  return 'clicked';
})()`,
  },
  {
    label: 'v4-link-panel',
    wait: 400,
    code: `JSON.stringify({
  panelHasLink: document.body.innerText.includes('打开网址'),
  inputVals: Array.from(document.querySelectorAll('.cv-props input')).map(i => i.value).filter(Boolean).slice(0, 3),
  errors: window.__errors
})`,
  },
  { label: 'v4-goto-knowledge', wait: 1800, code: `location.hash = '#/knowledge'; 'nav'` },
  {
    label: 'v4-knowledge-state',
    wait: 500,
    code: `JSON.stringify({
  docCount: document.querySelectorAll('.kb-doc-item').length,
  hasDemoDoc: document.body.innerText.includes('项目资料管理说明'),
  hasEmpty: document.body.innerText.includes('从左侧选择一篇文档'),
  errors: window.__errors
})`,
  },
  {
    label: 'v4-knowledge-open',
    wait: 900,
    code: `(function(){
  const el = Array.from(document.querySelectorAll('.kb-doc-item')).find(x => x.innerText.includes('项目资料管理说明'));
  if (!el) return 'no-doc';
  el.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v4-knowledge-editor',
    wait: 400,
    code: `JSON.stringify({
  titleValue: (document.querySelector('.kb-title-input') || {}).value,
  h1: (document.querySelector('.kb-preview h1') || {}).innerText || '',
  strongCount: document.querySelectorAll('.kb-preview strong').length,
  hasTextarea: !!document.querySelector('.kb-textarea'),
  errors: window.__errors
})`,
  },
  {
    label: 'v4-knowledge-type',
    wait: 500,
    code: `(function(){
  const ta = document.querySelector('.kb-textarea');
  if (!ta) return 'no-ta';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
  setter.call(ta, ta.value + '\\n\\n**冒烟知识库保存** 验证');
  ta.dispatchEvent(new Event('input', { bubbles: true }));
  return 'typed';
})()`,
  },
  {
    label: 'v4-knowledge-save-click',
    wait: 900,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('.kb-head-actions button')).find(b => b.innerText.includes('保存'));
  if (!btn) return 'no-save';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v4-knowledge-saved',
    wait: 400,
    code: `(function(){
  const r = window.__pk.repo;
  const docs = r.listKnowledgeDocs();
  return JSON.stringify({
    saved: docs.some(d => (d.content || '').includes('冒烟知识库保存')),
    hit: r.searchAll('冒烟知识库保存').some(g => g.hits.some(h => h.kind === 'doc')),
    errors: window.__errors
  });
})()`,
  },
  { label: 'v4-goto-overview', wait: 2200, code: `location.hash = '#/projects/' + window.__s.pid; 'nav'` },
  {
    label: 'v4-overview-fields',
    wait: 600,
    code: `JSON.stringify({
  hasSection: document.body.innerText.includes('项目自定义字段'),
  hasFieldLabel: document.body.innerText.includes('监理单位') && document.body.innerText.includes('项目类型'),
  inputVals: Array.from(document.querySelectorAll('.ov-custom-field input')).map(i => i.value),
  hasSelectVal: document.body.innerText.includes('新建'),
  errors: window.__errors
})`,
  },
  {
    label: 'v4-open-fields-modal',
    wait: 700,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === '管理字段');
  if (!btn) return 'no-btn';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v4-fields-modal-state',
    wait: 400,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  return JSON.stringify({ title: m ? (m.querySelector('.ant-modal-title') || {}).innerText : '', rows: m ? m.querySelectorAll('.cf-row').length : 0 });
})()`,
  },
  {
    label: 'v4-close-fields-modal',
    wait: 500,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  if (!m) return 'no-modal';
  const btn = Array.from(m.querySelectorAll('button')).find(b => b.innerText.replace(/\\s+/g, '') === '取消');
  if (btn) btn.click();
  return btn ? 'closed' : 'no-cancel';
})()`,
  },
  { label: 'v4-goto-reviews', wait: 2000, code: `location.hash = '#/projects/' + window.__s.pid + '?tab=reviews'; 'nav'` },
  {
    label: 'v4-reviews-state',
    wait: 500,
    code: `JSON.stringify({
  hasReview: document.body.innerText.includes('专家评审会'),
  hasParticipants: document.body.innerText.includes('周总工') && document.body.innerText.includes('业主代表') && document.body.innerText.includes('汇报人'),
  hasStatus: document.body.innerText.includes('待审'),
  errors: window.__errors
})`,
  },
  { label: 'v4-goto-deliveries', wait: 2000, code: `location.hash = '#/projects/' + window.__s.pid + '?tab=deliveries'; 'nav'` },
  {
    label: 'v4-deliveries-state',
    wait: 500,
    code: `JSON.stringify({
  hasNewBtn: document.body.innerText.includes('新建交付记录'),
  hasEmpty: document.body.innerText.includes('还没有交付记录'),
  errors: window.__errors
})`,
  },
  {
    label: 'v4-open-delivery-modal',
    wait: 700,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === '新建交付记录');
  if (!btn) return 'no-btn';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v4-delivery-modal-state',
    wait: 400,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  const res = { title: m ? (m.querySelector('.ant-modal-title') || {}).innerText : '', hasMethod: m ? m.innerText.includes('交付方式') : false, hasFiles: m ? m.innerText.includes('本次交付包含的项目文件') : false };
  return JSON.stringify(res);
})()`,
  },
  {
    label: 'v4-close-delivery-modal',
    wait: 500,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  if (!m) return 'no-modal';
  const btn = Array.from(m.querySelectorAll('button')).find(b => b.innerText.replace(/\\s+/g, '') === '取消');
  if (btn) btn.click();
  return btn ? 'closed' : 'no-cancel';
})()`,
  },
  { label: 'v4-goto-todos', wait: 1800, code: `location.hash = '#/todos'; 'nav'` },
  {
    label: 'v4-todos-state',
    wait: 500,
    code: `JSON.stringify({
  taskLines: document.querySelectorAll('.todo-task-line').length,
  hasTask: document.body.innerText.includes('任务'),
  hasTodo: document.body.innerText.includes('完成用地布局初稿'),
  errors: window.__errors
})`,
  },
  { label: 'v4-final-errors', wait: 200, code: `JSON.stringify({ errors: window.__errors })` },
];
