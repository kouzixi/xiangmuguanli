// 冒烟（v10 / 2.7.0）：回收站 — 各类删除进入回收站、单条恢复、删项目连带恢复、恢复子项自动恢复父项目、彻底删除、清空
module.exports = [
  {
    label: 'v10-seed-and-delete',
    wait: 800,
    code: `(async function(){
      const r = window.__pk.repo; const t = window.__pk.trash;
      const pid = r.createProject({ name: '回收站测试项目', code: 'TRASH-1', stage_id: 'stage-02' });
      const topic = r.createTopic(pid, null, '回收站主题');
      const ref = r.addFileRef(pid, topic, { path: 'C:/trash/a.pdf', name: 'a.pdf', size: 10, modified: 1 });
      const todo = r.createTodo({ title: '回收站待办', project_id: pid });
      const contact = r.createContact({ name: '回收站联系人' });
      const org = r.createOrganization('回收站单位');
      const note = r.createQuickNote('回收站随手记');
      const doc = r.createKnowledgeDoc(null, '回收站文档');
      const childDoc = r.createKnowledgeDoc(doc, '回收站子文档');
      const lib = r.createLibraryItem({ title: '回收站资料', category: '规范标准' });
      // 独立删除（不删项目）
      r.deleteTodo(todo); r.deleteContact(contact); r.deleteOrganization(org); r.deleteQuickNote(note);
      r.deleteLibraryItem(lib); r.deleteFileRef(ref);
      r.deleteKnowledgeDoc(doc); // 子文档应一起进回收站
      window.__t = { pid, topic, ref, todo, contact, org, note, doc, childDoc, lib };
      const items = t.listTrash();
      return JSON.stringify({
        total: t.trashTotal(),
        kinds: [...new Set(items.map(x => x.kind))].sort(),
        hasChildDoc: items.some(x => x.id === childDoc),
        sample: items.slice(0, 3).map(x => ({ title: x.title, kind: x.kindLabel, deletedAt: !!x.deletedAt })),
      });
    })()`,
  },
  {
    label: 'v10-goto-trash',
    wait: 1200,
    code: `location.hash = '#/trash'; 'nav'`,
  },
  {
    label: 'v10-trash-ui',
    wait: 800,
    code: `JSON.stringify({
  hasTitle: document.body.innerText.includes('回收站'),
  rows: document.querySelectorAll('.ant-table-row').length,
  hasRestoreBtn: document.body.innerText.includes('恢复'),
  hasEmptyBtn: document.body.innerText.includes('清空回收站'),
  menuShowsCount: /回收站\\s*\\(\\d+\\)/.test((document.querySelector('.app-menu') || {}).innerText || ''),
  errors: window.__errors
})`,
  },
  {
    label: 'v10-restore-single',
    wait: 500,
    code: `(function(){
      const r = window.__pk.repo; const t = window.__pk.trash; const T = window.__t;
      const n1 = t.restoreTrashItem('todos', T.todo);
      const n2 = t.restoreTrashItem('contacts', T.contact);
      const n3 = t.restoreTrashItem('knowledge_docs', T.doc);
      return JSON.stringify({
        todoRestored: n1 === 1 && r.listTodos({ projectId: T.pid }).some(x => x.id === T.todo),
        contactRestored: n2 === 1 && r.listContacts().some(x => x.id === T.contact),
        docWithChild: n3 === 2 && !!r.getKnowledgeDoc(T.childDoc),
      });
    })()`,
  },
  {
    label: 'v10-delete-project-then-restore',
    wait: 500,
    code: `(function(){
      const r = window.__pk.repo; const t = window.__pk.trash; const T = window.__t;
      r.deleteProject(T.pid); // 连带软删主题、资料、待办等
      const inTrash = t.listTrash({ kind: 'projects' }).some(x => x.id === T.pid);
      const topicGone = r.listTopics(T.pid).length === 0;
      const n = t.restoreTrashItem('projects', T.pid);
      return JSON.stringify({
        inTrash, topicGone,
        restoredCount: n,
        projectBack: !!r.getProject(T.pid),
        topicBack: r.listTopics(T.pid).length === 1,
        refBack: r.listFileRefs(T.pid).length === 1,
        todoBack: r.listTodos({ projectId: T.pid }).some(x => x.id === T.todo),
      });
    })()`,
  },
  {
    label: 'v10-restore-child-restores-parent',
    wait: 500,
    code: `(function(){
      const r = window.__pk.repo; const t = window.__pk.trash; const T = window.__t;
      r.deleteProject(T.pid);
      const inTrash = t.listTrash({ kind: 'file_refs' }).some(x => x.id === T.ref);
      // 只恢复一条资料 → 父项目应自动恢复
      const n = t.restoreTrashItem('file_refs', T.ref);
      return JSON.stringify({
        inTrash, n,
        projectBack: !!r.getProject(T.pid),
        refBack: r.listFileRefs(T.pid).some(x => x.id === T.ref),
        // 主题被连带删除且删除时间相同 → 应一并恢复（因为 >= 父删除时间）
        topicBack: r.listTopics(T.pid).length === 1,
      });
    })()`,
  },
  {
    label: 'v10-purge-and-empty',
    wait: 500,
    code: `(function(){
      const r = window.__pk.repo; const t = window.__pk.trash; const T = window.__t;
      const a = r.createQuickNote('待彻底删除的便签');
      r.deleteQuickNote(a);
      const before = t.trashTotal();
      t.purgeTrashItem('quick_notes', a);
      const afterPurge = t.trashTotal();
      const stillThere = t.listTrash().some(x => x.id === a);
      // 再造一条软删后清空
      const b = r.createContact({ name: '清空测试联系人' });
      r.deleteContact(b);
      const n = t.emptyTrash();
      return JSON.stringify({ before, afterPurge, purgeRemovedOne: before - afterPurge === 1, stillThere, emptied: n, totalAfter: t.trashTotal() });
    })()`,
  },
  {
    label: 'v10-ui-click-restore',
    wait: 600,
    code: `(function(){
      const r = window.__pk.repo;
      const c = r.createContact({ name: 'UI恢复测试联系人' });
      r.deleteContact(c);
      window.__uic = c;
      // 切走再切回（等价于用户从通讯录页跳到回收站，组件重新挂载读取最新数据）
      location.hash = '#/';
      return 'deleted';
    })()`,
  },
  {
    label: 'v10-ui-click-restore-state',
    wait: 900,
    code: `(function(){
      location.hash = '#/trash';
      return 'nav-to-trash';
    })()`,
  },
  {
    label: 'v10-ui-find-row',
    wait: 900,
    code: `(function(){
      const menu = (document.querySelector('.app-menu') || {}).innerText || '';
      const row = Array.from(document.querySelectorAll('.ant-table-row')).find(el => (el.innerText || '').includes('UI恢复测试联系人'));
      if (!row) return JSON.stringify({ found: false, menu });
      const btn = Array.from(row.querySelectorAll('button')).find(b => (b.innerText || '').includes('恢复'));
      if (!btn) return JSON.stringify({ found: true, btn: false });
      btn.click();
      return JSON.stringify({ found: true, clicked: true, menuBefore: menu });
    })()`,
  },
  {
    label: 'v10-ui-after-restore',
    wait: 900,
    code: `(function(){
      const r = window.__pk.repo;
      const menu = (document.querySelector('.app-menu') || {}).innerText || '';
      const stillInTable = Array.from(document.querySelectorAll('.ant-table-row')).some(el => (el.innerText || '').includes('UI恢复测试联系人'));
      return JSON.stringify({ restored: r.listContacts().some(x => x.id === window.__uic), stillInTable, menu });
    })()`,
  },
  {
    label: 'v10-final-errors',
    wait: 300,
    code: `JSON.stringify({ errors: window.__errors, menuCountCleared: !/回收站\\s*\\(\\d+\\)/.test((document.querySelector('.app-menu') || {}).innerText || '') })`,
  },
];
