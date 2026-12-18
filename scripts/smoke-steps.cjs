// 冒烟测试步骤（在 Electron 渲染进程中执行）：SMOKE_TEST=1 SMOKE_STEPS=scripts/smoke-steps.cjs electron .
module.exports = [
  {
    label: 'repo-writes',
    wait: 600,
    code: `(function(){
  const r = window.__pk.repo;
  const pid = r.listProjects()[0].id;
  const t = r.createTopic(pid, null, '自动化测试主题');
  const f1 = r.addFileRef(pid, t, { path: 'C:/temp/测试文档.docx', name: '测试文档.docx', size: 20480, modified: 1766000000000 });
  const f2 = r.addFileRef(pid, null, { path: 'D:/资料/待分类扫描件.pdf', name: '待分类扫描件.pdf', size: 1234567, modified: null });
  r.setCanvasColor(pid, 'topic:' + t, '#db2777');
  r.setCanvasNote(pid, 'topic:' + t, '这是自动化测试写入的备注');
  const p1 = r.createTopic(pid, null, '待删除的父主题');
  const p2 = r.createTopic(pid, p1, '父主题下的子主题');
  const f3 = r.addFileRef(pid, p2, { path: 'D:/资料/子主题里的文件.txt', name: '子主题里的文件.txt', size: 100, modified: null });
  r.deleteTopic(p1);
  const topics = r.listTopics(pid);
  const refs = r.listFileRefs(pid);
  window.__smokeState = { pid, t, f1, f2, p1, p2, f3 };
  return JSON.stringify({
    pid,
    childReparented: (topics.find(x => x.id === p2) || {}).parent_id === null,
    deletedTopicGone: !topics.some(x => x.id === p1),
    fileMovedToInbox: (refs.find(x => x.id === f3) || {}).topic_id === null,
    outbox: r.outboxTotal()
  });
})()`,
  },
  {
    label: 'goto-canvas',
    wait: 2200,
    code: `location.hash = '#/projects/' + window.__smokeState.pid + '?tab=canvas'; 'navigated'`,
  },
  {
    label: 'canvas-state',
    wait: 500,
    code: `JSON.stringify({
  nodes: document.querySelectorAll('.cv-node').length,
  hasTestTopic: document.body.innerText.includes('自动化测试主题'),
  hasTestFile: document.body.innerText.includes('测试文档.docx'),
  hasInbox: document.body.innerText.includes('收集箱'),
  hasNotes: document.body.innerText.includes('这是自动化测试写入的备注'),
  errors: window.__errors,
  outbox: window.__pk.repo.outboxTotal()
})`,
  },
  {
    label: 'click-node',
    wait: 900,
    code: `(function(){
  const target = Array.from(document.querySelectorAll('.react-flow__node')).find(el => el.textContent.includes('自动化测试主题'));
  if (!target) return 'target-not-found';
  target.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  return 'clicked';
})()`,
  },
  {
    label: 'props-panel',
    wait: 400,
    code: `JSON.stringify({
  hasFieldName: document.body.innerText.includes('主题名称'),
  hasRename: document.body.innerText.includes('重命名'),
  hasNote: document.body.innerText.includes('节点备注'),
  panelText: (document.querySelector('.cv-props') ? document.querySelector('.cv-props').innerText.slice(0, 140) : ''),
  errors: window.__errors
})`,
  },
  {
    label: 'toggle-shared-and-meta',
    wait: 400,
    code: `(function(){
  const r = window.__pk.repo;
  const s = window.__smokeState;
  r.setTopicShared(s.t, true);
  const sharedFlag = (r.listTopics(s.pid).find(x => x.id === s.t) || {}).shared;
  r.setCanvasPosition(s.pid, 'topic:' + s.t, 123, 456);
  const meta = r.getCanvasMeta(s.pid);
  return JSON.stringify({ sharedFlag, pos: meta.positions['topic:' + s.t], color: meta.colors['topic:' + s.t], note: meta.notes['topic:' + s.t] });
})()`,
  },
  {
    label: 'todo-and-project',
    wait: 400,
    code: `(function(){
  const r = window.__pk.repo;
  const s = window.__smokeState;
  const tid = r.createTodo({ title: '自动化冒烟待办', project_id: s.pid, due_date: '2026-12-31', important: 1 });
  r.toggleTodo(tid, true);
  const doneTodo = r.listTodos({ projectId: s.pid }).find(x => x.id === tid);
  const newPid = r.createProject({ name: '自动化冒烟项目', stage_id: 'stage-02', deal_status: 'negotiating' });
  r.setProjectPinned(newPid, true);
  const pinned = r.getProject(newPid);
  r.deleteProject(newPid);
  const afterDelete = r.getProject(newPid);
  return JSON.stringify({ todoDone: doneTodo && doneTodo.done === 1, todoDoneAt: !!(doneTodo && doneTodo.done_at), pinned: !!(pinned && pinned.pinned_at), deletedGone: !afterDelete, outbox: r.outboxTotal() });
})()`,
  },
  {
    label: 'goto-sync',
    wait: 1600,
    code: `location.hash = '#/sync'; 'navigated'`,
  },
  {
    label: 'sync-state',
    wait: 400,
    code: `JSON.stringify({
  hasOutboxTitle: document.body.innerText.includes('待上传队列'),
  rows: document.querySelectorAll('.ant-table-row').length,
  errors: window.__errors
})`,
  },
];
