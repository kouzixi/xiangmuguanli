// 冒烟（v12 / 2.8.1）：画布类型分组节点右键 取消关联 / 删除这组文件 + 文件夹(is_dir)文案
module.exports = [
  {
    label: 'v12-seed',
    wait: 900,
    code: `(function(){
      const r = window.__pk.repo;
      const pid = r.createProject({ name: '分组菜单测试项目', code: 'GRP-1', stage_id: 'stage-02' });
      const topic = r.createTopic(pid, null, 'PPT资料');
      const ids = [];
      for (let i = 1; i <= 6; i++) {
        ids.push(r.addFileRef(pid, topic, { path: 'C:/grp/ppt' + i + '.pptx', name: 'pp' + i + '.pptx', size: 100 + i, modified: 1 }));
      }
      const folder = r.addFileRef(pid, topic, { path: 'C:/grp/PPT文件夹', name: 'PPT文件夹', is_dir: 1, size: 0, modified: 1 });
      window.__g = { pid, topic, ids, folder };
      return JSON.stringify({ pid, ids: ids.length, folder });
    })()`,
  },
  {
    label: 'v12-goto-canvas',
    wait: 2000,
    code: `location.hash = '#/projects/' + window.__g.pid + '?tab=canvas'; 'nav'`,
  },
  {
    label: 'v12-group-node-exists',
    wait: 1500,
    code: `(function(){
      const nodes = Array.from(document.querySelectorAll('.react-flow__node'));
      const texts = nodes.map(n => (n.innerText || '').replace(/\\n/g, ' '));
      return JSON.stringify({ nodes: nodes.length, texts, hasGroup: texts.some(t => t.includes('PPT') && t.includes('项')) });
    })()`,
  },
  {
    label: 'v12-group-rightclick',
    wait: 900,
    code: `(function(){
      const nodes = Array.from(document.querySelectorAll('.react-flow__node'));
      const g = nodes.find(n => !!n.querySelector('.cv-kind-group'));
      if (!g) return JSON.stringify({ found: false });
      const r = g.getBoundingClientRect();
      g.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: r.left + 30, clientY: r.top + 15, button: 2 }));
      return JSON.stringify({ found: true, label: (g.innerText || '').replace(/\\n/g, ' ') });
    })()`,
  },
  {
    label: 'v12-group-menu-actions',
    wait: 800,
    code: `(function(){
      const menu = document.querySelector('.ctx-menu');
      const text = (menu && menu.innerText) || '';
      return JSON.stringify({
        hasMenu: !!menu,
        text: text.replace(/\\n/g, ' | ').slice(0, 300),
        hasUnlink: text.includes('取消关联'),
        hasDeleteGroup: text.includes('删除这组文件'),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v12-click-unlink-group',
    wait: 900,
    code: `(function(){
      const item = Array.from(document.querySelectorAll('.ctx-menu .ant-menu-item')).find(el => (el.innerText || '').includes('取消关联'));
      if (!item) return JSON.stringify({ clicked: false });
      item.click();
      return JSON.stringify({ clicked: true });
    })()`,
  },
  {
    label: 'v12-after-unlink',
    wait: 900,
    code: `(function(){
      const r = window.__pk.repo;
      const G = window.__g;
      const refs = r.listFileRefs(G.pid);
      const moved = refs.filter(x => G.ids.includes(x.id) && x.topic_id === null).length;
      return JSON.stringify({ unlinked: moved, total: G.ids.length, errors: window.__errors });
    })()`,
  },
  {
    label: 'v12-put-back',
    wait: 900,
    code: `(function(){
      const r = window.__pk.repo;
      const G = window.__g;
      for (const id of G.ids) r.updateFileRef(id, { topic_id: G.topic });
      return 'moved-back';
    })()`,
  },
  {
    label: 'v12-reenter',
    wait: 1600,
    code: `(function(){ location.hash = '#/'; return 'nav-home'; })()`,
  },
  {
    label: 'v12-goto-canvas2',
    wait: 2000,
    code: `(function(){ location.hash = '#/projects/' + window.__g.pid + '?tab=canvas'; return 'nav-canvas'; })()`,
  },
  {
    label: 'v12-group-rightclick2',
    wait: 1400,
    code: `(function(){
      const nodes = Array.from(document.querySelectorAll('.react-flow__node'));
      const g = nodes.find(n => !!n.querySelector('.cv-kind-group'));
      if (!g) return JSON.stringify({ found: false, texts: nodes.map(n => (n.innerText||'').slice(0,20)) });
      const r = g.getBoundingClientRect();
      g.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: r.left + 30, clientY: r.top + 15, button: 2 }));
      return JSON.stringify({ found: true });
    })()`,
  },
  {
    label: 'v12-click-delete-group',
    wait: 900,
    code: `(function(){
      const item = Array.from(document.querySelectorAll('.ctx-menu .ant-menu-item')).find(el => (el.innerText || '').includes('删除这组文件'));
      if (!item) return JSON.stringify({ clicked: false, text: (document.querySelector('.ctx-menu') || {}).innerText });
      item.click();
      return JSON.stringify({ clicked: true });
    })()`,
  },
  {
    label: 'v12-confirm-modal',
    wait: 800,
    code: `(function(){
      const modal = document.querySelector('.ant-modal-confirm');
      const text = (modal && modal.innerText) || '';
      return JSON.stringify({ hasModal: !!modal, mentionsTrash: text.includes('回收站'), text: text.replace(/\\n/g, ' | ').slice(0, 200) });
    })()`,
  },
  {
    label: 'v12-confirm-ok',
    wait: 900,
    code: `(function(){
      const btns = Array.from(document.querySelectorAll('.ant-modal-confirm .ant-modal-confirm-btns button'));
      const norm = (s) => (s || '').split(/\\s+/).join('');
      const ok = btns.find(b => norm(b.innerText).includes('删除'));
      if (!ok) return JSON.stringify({ ok: false, btns: btns.map(b => b.innerText) });
      ok.click();
      return JSON.stringify({ ok: true });
    })()`,
  },
  {
    label: 'v12-after-delete-group',
    wait: 1000,
    code: `(function(){
      const r = window.__pk.repo; const t = window.__pk.trash;
      const G = window.__g;
      const stillActive = r.listFileRefs(G.pid).filter(x => G.ids.includes(x.id)).length;
      const inTrash = t.listTrash().filter(x => G.ids.includes(x.id)).length;
      return JSON.stringify({ stillActive, inTrash, errors: window.__errors });
    })()`,
  },
  {
    label: 'v12-restore-from-trash',
    wait: 700,
    code: `(function(){
      const r = window.__pk.repo; const t = window.__pk.trash; const G = window.__g;
      let n = 0;
      for (const id of G.ids) n += t.restoreTrashItem('file_refs', id);
      const back = r.listFileRefs(G.pid).filter(x => G.ids.includes(x.id)).length;
      return JSON.stringify({ restored: n, back, errors: window.__errors });
    })()`,
  },
  {
    label: 'v12-folder-is-dir-label',
    wait: 700,
    code: `(function(){
      // 文件夹引用（is_dir）右键菜单应显示「删除文件夹」
      const r = window.__pk.repo; const G = window.__g;
      r.updateFileRef(G.folder, { topic_id: null });
      location.hash = '#/trash';
      return 'moved-folder-inbox';
    })()`,
  },
  {
    label: 'v12-back-canvas',
    wait: 1800,
    code: `location.hash = '#/projects/' + window.__g.pid + '?tab=canvas'; 'nav'`,
  },
  {
    label: 'v12-folder-node-rightclick',
    wait: 1500,
    code: `(function(){
      const nodes = Array.from(document.querySelectorAll('.react-flow__node'));
      const f = nodes.find(n => (n.innerText || '').includes('PPT文件夹'));
      if (!f) return JSON.stringify({ found: false, texts: nodes.map(n => (n.innerText||'').slice(0,25)) });
      const r = f.getBoundingClientRect();
      f.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: r.left + 30, clientY: r.top + 15, button: 2 }));
      return JSON.stringify({ found: true });
    })()`,
  },
  {
    label: 'v12-folder-menu-text',
    wait: 800,
    code: `(function(){
      const menu = document.querySelector('.ctx-menu');
      const text = (menu && menu.innerText) || '';
      return JSON.stringify({
        hasMenu: !!menu,
        text: text.replace(/\\n/g, ' | ').slice(0, 260),
        hasDeleteFolder: text.includes('删除文件夹'),
        hasOpenFolder: text.includes('打开文件夹'),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v12-final',
    wait: 300,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
