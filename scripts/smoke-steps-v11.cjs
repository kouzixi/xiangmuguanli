// 冒烟（v11 / 2.8.0）：右键菜单（项目卡片 / 画布节点）+ 画布缩略图视图
module.exports = [
  {
    label: 'v11-seed',
    wait: 800,
    code: `(function(){
      const r = window.__pk.repo;
      const pid = r.createProject({ name: '右键菜单测试项目', code: 'CTX-1', stage_id: 'stage-02' });
      const topic = r.createTopic(pid, null, '右键主题A');
      const sub = r.createTopic(pid, topic, '右键主题A-1');
      const ref = r.addFileRef(pid, topic, { path: 'C:/ctx/a.pdf', name: 'a.pdf', size: 10, modified: 1 });
      window.__c = { pid, topic, sub, ref };
      location.hash = '#/projects';
      return JSON.stringify({ pid, topic, sub, ref });
    })()`,
  },
  {
    label: 'v11-project-card-rightclick',
    wait: 1200,
    code: `(function(){
      const card = Array.from(document.querySelectorAll('.proj-card')).find(el => (el.innerText || '').includes('右键菜单测试项目'));
      if (!card) return JSON.stringify({ found: false });
      const ev = new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: 300, clientY: 260, button: 2 });
      card.dispatchEvent(ev);
      return JSON.stringify({ found: true, dispatched: true });
    })()`,
  },
  {
    label: 'v11-project-menu-shown',
    wait: 700,
    code: `(function(){
      const menu = document.querySelector('.ctx-menu');
      const text = (menu && menu.innerText) || '';
      return JSON.stringify({
        hasMenu: !!menu,
        items: text.split('\\n').filter(Boolean).slice(0, 20),
        hasView: text.includes('查看详情'),
        hasColor: text.includes('颜色'),
        hasStage: text.includes('阶段'),
        hasDeal: text.includes('洽谈状态'),
        hasCopyName: text.includes('复制名称'),
        hasSend: text.includes('发送给同事'),
        hasDelete: text.includes('删除项目'),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v11-project-menu-close-esc',
    wait: 400,
    code: `(function(){
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
      return 'esc';
    })()`,
  },
  {
    label: 'v11-project-menu-closed',
    wait: 400,
    code: `JSON.stringify({ closed: !document.querySelector('.ctx-menu') })`,
  },
  {
    label: 'v11-project-menu-delete-undo',
    wait: 600,
    code: `(function(){
      const card = Array.from(document.querySelectorAll('.proj-card')).find(el => (el.innerText || '').includes('右键菜单测试项目'));
      if (!card) return JSON.stringify({ found: false });
      card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: 300, clientY: 260, button: 2 }));
      return 'menu-opened';
    })()`,
  },
  {
    label: 'v11-project-menu-click-delete',
    wait: 700,
    code: `(function(){
      const item = Array.from(document.querySelectorAll('.ctx-menu .ant-menu-item')).find(el => (el.innerText || '').includes('删除项目'));
      if (!item) return JSON.stringify({ clicked: false, text: (document.querySelector('.ctx-menu') || {}).innerText });
      item.click();
      return JSON.stringify({ clicked: true });
    })()`,
  },
  {
    label: 'v11-confirm-visible',
    wait: 700,
    code: `(function(){
      const modal = document.querySelector('.ant-modal-confirm');
      const text = (modal && modal.innerText) || '';
      return JSON.stringify({ hasModal: !!modal, mentionsTrash: text.includes('回收站'), text: text.replace(/\\n/g, ' | ').slice(0, 200) });
    })()`,
  },
  {
    label: 'v11-confirm-ok',
    wait: 900,
    code: `(function(){
      const btns = Array.from(document.querySelectorAll('.ant-modal-confirm .ant-modal-confirm-btns button'));
      const norm = (s) => (s || '').split(/\\s+/).join('');
      const ok = btns.find(b => norm(b.innerText).includes('删除'));
      if (!ok) return JSON.stringify({ okFound: false, btns: btns.map(b => b.innerText) });
      ok.click();
      return JSON.stringify({ okFound: true });
    })()`,
  },
  {
    label: 'v11-deleted-notification',
    wait: 900,
    code: `(function(){
      const r = window.__pk.repo;
      const C = window.__c;
      const gone = !r.listProjects().some(p => p.id === C.pid);
      const notif = document.querySelector('.ant-notification');
      const text = (notif && notif.innerText) || '';
      const undo = Array.from(document.querySelectorAll('.ant-notification button')).find(b => (b.innerText || '').split(/\\s+/).join('').includes('撤销'));
      return JSON.stringify({ gone, hasNotif: !!notif, notifText: text.replace(/\\n/g, ' ').slice(0, 120), hasUndo: !!undo });
    })()`,
  },
  {
    label: 'v11-click-undo',
    wait: 900,
    code: `(function(){
      const undo = Array.from(document.querySelectorAll('.ant-notification button')).find(b => (b.innerText || '').split(/\\s+/).join('').includes('撤销'));
      if (!undo) return JSON.stringify({ clicked: false });
      undo.click();
      return JSON.stringify({ clicked: true });
    })()`,
  },
  {
    label: 'v11-restored-by-undo',
    wait: 900,
    code: `(function(){
      const r = window.__pk.repo;
      const C = window.__c;
      return JSON.stringify({
        restored: !!r.getProject(C.pid),
        inList: r.listProjects().some(p => p.id === C.pid),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v11-project-menu-copy-name',
    wait: 500,
    code: `(function(){
      const card = Array.from(document.querySelectorAll('.proj-card')).find(el => (el.innerText || '').includes('右键菜单测试项目'));
      if (!card) return JSON.stringify({ found: false });
      card.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: 300, clientY: 260, button: 2 }));
      return 'ok';
    })()`,
  },
  {
    label: 'v11-copy-name-click',
    wait: 600,
    code: `(function(){
      const item = Array.from(document.querySelectorAll('.ctx-menu .ant-menu-item')).find(el => (el.innerText || '').includes('复制名称'));
      if (!item) return JSON.stringify({ clicked: false });
      item.click();
      return JSON.stringify({ clicked: true });
    })()`,
  },
  {
    label: 'v11-goto-canvas',
    wait: 1800,
    code: `(function(){
      location.hash = '#/projects/' + window.__c.pid + '?tab=canvas';
      return 'nav';
    })()`,
  },
  {
    label: 'v11-canvas-nodes',
    wait: 1500,
    code: `(function(){
      const nodes = document.querySelectorAll('.react-flow__node').length;
      const seg = document.querySelector('.cv-toolbar-view .ant-segmented');
      return JSON.stringify({ nodes, hasSegmented: !!seg, segText: (seg && seg.innerText) || '', errors: window.__errors });
    })()`,
  },
  {
    label: 'v11-canvas-node-rightclick',
    wait: 900,
    code: `(function(){
      const nodes = Array.from(document.querySelectorAll('.react-flow__node'));
      const target = nodes.find(n => (n.innerText || '').includes('右键主题A')) || nodes[0];
      if (!target) return JSON.stringify({ found: false });
      const r = target.getBoundingClientRect();
      target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: r.left + 30, clientY: r.top + 15, button: 2 }));
      return JSON.stringify({ found: true, label: (target.innerText || '').slice(0, 30) });
    })()`,
  },
  {
    label: 'v11-canvas-topic-menu',
    wait: 800,
    code: `(function(){
      const menu = document.querySelector('.ctx-menu');
      const text = (menu && menu.innerText) || '';
      return JSON.stringify({
        hasMenu: !!menu,
        text: text.replace(/\\n/g, ' | ').slice(0, 300),
        hasRename: text.includes('重命名'),
        hasColor: text.includes('颜色'),
        hasCopyName: text.includes('复制名称'),
        hasDelete: text.includes('删除主题') || text.includes('删除'),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v11-canvas-menu-esc',
    wait: 500,
    code: `(function(){ window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 'esc'; })()`,
  },
  {
    label: 'v11-canvas-file-rightclick',
    wait: 900,
    code: `(function(){
      const nodes = Array.from(document.querySelectorAll('.react-flow__node'));
      const target = nodes.find(n => (n.innerText || '').includes('a.pdf')) || nodes.find(n => (n.className || '').includes('cv-kind-file'));
      if (!target) return JSON.stringify({ found: false, count: nodes.length });
      const r = target.getBoundingClientRect();
      target.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, view: window, clientX: r.left + 30, clientY: r.top + 15, button: 2 }));
      return JSON.stringify({ found: true });
    })()`,
  },
  {
    label: 'v11-canvas-file-menu',
    wait: 800,
    code: `(function(){
      const menu = document.querySelector('.ctx-menu');
      const text = (menu && menu.innerText) || '';
      return JSON.stringify({
        hasMenu: !!menu,
        text: text.replace(/\\n/g, ' | ').slice(0, 300),
        hasUnlink: text.includes('取消关联'),
        hasMoveTo: text.includes('移动到') || text.includes('添加到主题'),
        hasCopyPath: text.includes('复制路径'),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v11-canvas-menu-esc2',
    wait: 500,
    code: `(function(){ window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); return 'esc'; })()`,
  },
  {
    label: 'v11-thumb-click',
    wait: 800,
    code: `(function(){
      const seg = document.querySelector('.cv-toolbar-view .ant-segmented');
      if (!seg) return JSON.stringify({ found: false });
      const labels = Array.from(seg.querySelectorAll('.ant-segmented-item'));
      const thumb = labels.find(el => (el.innerText || '').includes('缩略图'));
      if (!thumb) return JSON.stringify({ found: false, labels: labels.map(x => x.innerText) });
      thumb.click();
      return JSON.stringify({ found: true, clicked: true });
    })()`,
  },
  {
    label: 'v11-thumb-view',
    wait: 900,
    code: `(function(){
      const view = document.querySelector('.cv-thumb-view');
      const cards = document.querySelectorAll('.cv-thumb-card');
      const text = (view && view.innerText) || '';
      return JSON.stringify({
        hasView: !!view,
        cards: cards.length,
        hasTopicCard: text.includes('右键主题'),
        hasFileCard: text.includes('a.pdf'),
        hasSearch: !!document.querySelector('.cv-thumb-view input'),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v11-thumb-card-click',
    wait: 1200,
    code: `(function(){
      const card = Array.from(document.querySelectorAll('.cv-thumb-card')).find(el => (el.innerText || '').includes('右键主题A'));
      if (!card) return JSON.stringify({ found: false });
      card.click();
      return JSON.stringify({ found: true, clicked: true });
    })()`,
  },
  {
    label: 'v11-back-to-mind',
    wait: 900,
    code: `(function(){
      const seg = document.querySelector('.cv-toolbar-view .ant-segmented');
      const active = seg ? (seg.querySelector('.ant-segmented-item-selected') || {}).innerText : '';
      return JSON.stringify({ activeMode: active, thumbViewGone: !document.querySelector('.cv-thumb-view'), errors: window.__errors });
    })()`,
  },
  {
    label: 'v11-click-topic-to-selected',
    wait: 600,
    code: `(function(){
      const nodes = Array.from(document.querySelectorAll('.react-flow__node'));
      const t = nodes.find(n => (n.innerText || '').includes('右键主题A'));
      if (t) {
        const r = t.getBoundingClientRect();
        const o = { bubbles: true, cancelable: true, view: window, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2, button: 0 };
        t.dispatchEvent(new PointerEvent('pointerdown', o));
        t.dispatchEvent(new MouseEvent('mousedown', o));
        t.dispatchEvent(new PointerEvent('pointerup', o));
        t.dispatchEvent(new MouseEvent('mouseup', o));
        t.dispatchEvent(new MouseEvent('click', o));
      }
      return JSON.stringify({ clicked: !!t });
    })()`,
  },
  {
    label: 'v11-props-shows-topic',
    wait: 700,
    code: `(function(){
      const panel = document.querySelector('.cv-props');
      const text = (panel && panel.innerText) || '';
      const inputs = Array.from((panel && panel.querySelectorAll('input,textarea')) || []).map(i => i.value || '');
      return JSON.stringify({
        propsHasTopic: text.includes('主题名称') || inputs.some(v => v.includes('右键主题A')),
        panelText: text.replace(/\\n/g, ' | ').slice(0, 120),
        errors: window.__errors,
      });
    })()`,
  },
  {
    label: 'v11-final-errors',
    wait: 300,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
