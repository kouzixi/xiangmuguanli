// 冒烟（v3）：地图（天地图）+ 资料库 + 通讯录 + 项目依据 / 项目联系人
module.exports = [
  {
    label: 'v3-seed-check',
    wait: 500,
    code: `(function(){
  const r = window.__pk.repo;
  const p = r.listProjects().find(x => x.code === 'XQ-2025-001') || r.listProjects()[0];
  if (!p) return JSON.stringify({ error: '没有可用项目' });
  window.__s = { pid: p.id, lng0: p.lng, lat0: p.lat };
  const key = r.getTiandituKey();
  // 自建夹具（不再依赖示例数据）
  let lib = r.listLibraryItems();
  if (!lib.length) {
    r.createLibraryItem({ code: 'GB 50137-2011', title: '城市用地分类与规划建设用地标准', category: '规范标准' });
    r.createLibraryItem({ code: 'GB 50201-2014', title: '防洪标准', category: '规范标准' });
    lib = r.listLibraryItems();
  }
  let cts = r.listContacts();
  if (!cts.some(c => c.name === '陈主任')) r.createContact({ name: '陈主任', phone: '139-0000-1001' });
  cts = r.listContacts();
  const orgs = r.listOrganizations();
  let plib = r.listProjectLibrary(p.id);
  if (!plib.length) r.addProjectLibrary(p.id, lib[0].id, '测试依据');
  plib = r.listProjectLibrary(p.id);
  const pcts = r.listProjectContacts(p.id);

  // CRUD 冒烟：单位 / 联系人 / 项目联系人 / 资料库 / 项目依据
  const no = r.createOrganization('冒烟测试单位', null);
  const nc = r.createContact({ name: '冒烟测试联系人', org_id: no, phone: '10086' });
  r.addProjectContact(p.id, nc, ['测试角色'], '说明');
  const pc1 = r.listProjectContacts(p.id).find(x => x.contact_id === nc);
  r.updateProjectContact(pc1.id, { roles: ['测试角色', '专家'], note: '改后' });
  const pc2 = r.listProjectContacts(p.id).find(x => x.contact_id === nc);
  const nl = r.createLibraryItem({ code: 'TEST-001', title: '冒烟测试资料', category: '其他', tags: ['a', 'b'] });
  r.updateLibraryItem(nl, { status: 'replaced', replaced_by: lib[0].id });
  const nl2 = r.getLibraryItem(nl);
  r.addProjectLibrary(p.id, nl, '测试依据');
  const hasLink = r.listProjectLibrary(p.id).some(x => x.item_id === nl);
  r.deleteLibraryItem(nl);
  r.deleteContact(nc);
  r.deleteOrganization(no);
  r.removeProjectLibrary(plib[plib.length - 1].id);
  r.addProjectLibrary(p.id, plib[plib.length - 1].item_id, plib[plib.length - 1].note);
  const afterDel = r.getLibraryItem(nl);

  return JSON.stringify({
    lib: lib.length, orgs: orgs.length, contacts: cts.length, projectLibrary: plib.length, projectContacts: pcts.length,
    hasLoc: p.lng != null && p.lat != null, geoType: p.geometry ? JSON.parse(p.geometry).type : null,
    keyOk: key === '980e5e2e48bdbc970cbef359b23e951f',
    groups: r.searchAll('GB 50137').map(g => g.label),
    contactHit: r.searchAll('陈主任').some(g => g.hits.some(h => h.kind === 'contact')),
    libHit: r.searchAll('防洪标准').some(g => g.hits.some(h => h.kind === 'library')),
    crud: { pcRoles: pc2.roles, pcNote: pc2.note, libReplaced: nl2.status === 'replaced' && !!nl2.replaced_by_title, tagsArr: nl2.tags_arr, hasLink, deletedGone: !afterDel }
  });
})()`,
  },
  { label: 'v3-goto-map', wait: 2000, code: `location.hash = '#/map'; 'nav'` },
  {
    label: 'v3-map-state',
    wait: 1500,
    code: `JSON.stringify({
  hasLeaflet: !!document.querySelector('.map-wrap .leaflet-container'),
  tiles: document.querySelectorAll('.leaflet-tile').length,
  items: document.querySelectorAll('.map-item').length,
  hasUnlocated: document.body.innerText.includes('未定位的项目'),
  hasKeyHint: document.body.innerText.includes('天地图 Key 已配置'),
  errors: window.__errors
})`,
  },
  {
    label: 'v3-map-select',
    wait: 900,
    code: `(function(){
  const el = Array.from(document.querySelectorAll('.map-item')).find(x => x.innerText.includes('滨江片区'));
  if (!el) return 'no-item';
  el.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v3-map-card',
    wait: 400,
    code: `JSON.stringify({
  hasCard: !!document.querySelector('.map-card'),
  text: (document.querySelector('.map-card') ? document.querySelector('.map-card').innerText.slice(0, 90) : ''),
  errors: window.__errors
})`,
  },
  {
    label: 'v3-map-open-picker',
    wait: 1300,
    code: `(function(){
  const card = document.querySelector('.map-card');
  if (!card) return 'no-card';
  const btn = Array.from(card.querySelectorAll('button')).find(b => b.innerText.includes('位置'));
  if (!btn) return 'no-btn';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v3-picker-state',
    wait: 500,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  const inputs = m ? Array.from(m.querySelectorAll('.loc-footer input')).map(i => i.value) : [];
  return JSON.stringify({ modalTitle: m ? (m.querySelector('.ant-modal-title') || {}).innerText : '', hasLeaflet: m ? !!m.querySelector('.leaflet-container') : false, inputs, errors: window.__errors });
})()`,
  },
  {
    label: 'v3-picker-pick-point',
    wait: 900,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  if (!m) return 'no-modal';
  const segItems = m.querySelectorAll('.loc-toolbar .ant-segmented-item');
  if (segItems.length < 2) return 'no-seg';
  segItems[1].click();
  setTimeout(() => {
    const cont = m.querySelector('.loc-map-wrap .leaflet-container');
    if (!cont) return;
    const rect = cont.getBoundingClientRect();
    const ev = new MouseEvent('click', { bubbles: true, cancelable: true, clientX: rect.left + rect.width * 0.3, clientY: rect.top + rect.height * 0.35 });
    cont.dispatchEvent(ev);
  }, 250);
  return 'picking';
})()`,
  },
  {
    label: 'v3-picker-after-pick',
    wait: 500,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  const inputs = m ? Array.from(m.querySelectorAll('.loc-footer input')).map(i => i.value) : [];
  const before = window.__s;
  return JSON.stringify({ inputs, changed: inputs.length === 2 && (Number(inputs[0]) !== before.lng0 || Number(inputs[1]) !== before.lat0), errors: window.__errors });
})()`,
  },
  {
    label: 'v3-picker-save',
    wait: 1100,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  if (!m) return 'no-modal';
  const btn = Array.from(m.querySelectorAll('.ant-modal-footer button, .ant-modal button')).find(b => b.innerText.includes('保存位置'));
  if (!btn) return 'no-save-btn';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v3-picker-save-check',
    wait: 600,
    code: `(function(){
  const r = window.__pk.repo;
  const p = r.listProjects().find(x => x.code === 'XQ-2025-001') || r.listProjects()[0];
  return JSON.stringify({ lngChanged: p.lng !== window.__s.lng0, latChanged: p.lat !== window.__s.lat0, newLng: p.lng, newLat: p.lat, errors: window.__errors });
})()`,
  },
  { label: 'v3-goto-library', wait: 2000, code: `location.hash = '#/library'; 'nav'` },
  {
    label: 'v3-library-state',
    wait: 500,
    code: `JSON.stringify({
  rows: document.querySelectorAll('.ant-table-row').length,
  hasGb: document.body.innerText.includes('GB 50137-2011'),
  hasFh: document.body.innerText.includes('防洪标准'),
  hasLv: document.body.innerText.includes('城市绿地规划标准'),
  hasCurrent: document.body.innerText.includes('现行有效'),
  errors: window.__errors
})`,
  },
  {
    label: 'v3-library-search',
    wait: 700,
    code: `(function(){
  const input = document.querySelector('.filter-bar input');
  if (!input) return 'no-input';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, '防洪');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return 'typed';
})()`,
  },
  {
    label: 'v3-library-search-state',
    wait: 400,
    code: `JSON.stringify({ rows: document.querySelectorAll('.ant-table-row').length, text: (document.querySelector('.ant-table-tbody') ? document.querySelector('.ant-table-tbody').innerText.slice(0, 80) : '') })`,
  },
  {
    label: 'v3-library-clear-search',
    wait: 600,
    code: `(function(){
  const input = document.querySelector('.filter-bar input');
  if (!input) return 'no-input';
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
  setter.call(input, '');
  input.dispatchEvent(new Event('input', { bubbles: true }));
  return 'cleared';
})()`,
  },
  {
    label: 'v3-library-open-modal',
    wait: 700,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('button')).find(b => b.innerText.trim() === '添加资料');
  if (!btn) return 'no-btn';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v3-library-modal-state',
    wait: 400,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  const res = { title: m ? (m.querySelector('.ant-modal-title') || {}).innerText : '', hasName: m ? m.innerText.includes('名称') : false, hasFile: m ? m.innerText.includes('选择文件') : false };
  return JSON.stringify(res);
})()`,
  },
  {
    label: 'v3-library-close-modal',
    wait: 500,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  if (!m) return 'no-modal';
  const btn = Array.from(m.querySelectorAll('button')).find(b => b.innerText.replace(/\\s+/g, '') === '取消');
  if (btn) btn.click();
  return btn ? 'closed' : 'no-cancel';
})()`,
  },
  { label: 'v3-goto-contacts', wait: 1900, code: `location.hash = '#/contacts'; 'nav'` },
  {
    label: 'v3-contacts-state',
    wait: 500,
    code: `JSON.stringify({
  rows: document.querySelectorAll('.ant-table-row').length,
  hasChen: document.body.innerText.includes('陈主任'),
  hasOrg: document.body.innerText.includes('滨江区自然资源和规划局'),
  orgItems: document.querySelectorAll('.org-item').length,
  errors: window.__errors
})`,
  },
  {
    label: 'v3-contacts-orgfilter',
    wait: 600,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('.org-item')).find(x => x.innerText.includes('滨江区'));
  if (!btn) return 'no-org-btn';
  btn.click();
  return 'clicked';
})()`,
  },
  {
    label: 'v3-contacts-filter-state',
    wait: 400,
    code: `JSON.stringify({ rows: document.querySelectorAll('.ant-table-row').length, errors: window.__errors })`,
  },
  {
    label: 'v3-goto-overview',
    wait: 2200,
    code: `location.hash = '#/projects/' + window.__s.pid; 'nav'`,
  },
  {
    label: 'v3-overview-state',
    wait: 900,
    code: `JSON.stringify({
  hasLocSection: document.body.innerText.includes('项目位置'),
  hasMapPreview: !!document.querySelector('.ov-map-preview .leaflet-container'),
  previewTiles: document.querySelectorAll('.ov-map-preview .leaflet-tile').length,
  errors: window.__errors
})`,
  },
  {
    label: 'v3-goto-proj-contacts',
    wait: 2000,
    code: `location.hash = '#/projects/' + window.__s.pid + '?tab=contacts'; 'nav'`,
  },
  {
    label: 'v3-proj-contacts-state',
    wait: 400,
    code: `JSON.stringify({
  hasChen: document.body.innerText.includes('陈主任'),
  hasRole: document.body.innerText.includes('业主经办人'),
  hasExpert: document.body.innerText.includes('评审专家'),
  errors: window.__errors
})`,
  },
  {
    label: 'v3-goto-proj-library',
    wait: 2000,
    code: `location.hash = '#/projects/' + window.__s.pid + '?tab=library'; 'nav'`,
  },
  {
    label: 'v3-proj-library-state',
    wait: 400,
    code: `JSON.stringify({
  hasGb: document.body.innerText.includes('GB 50137-2011'),
  hasFh: document.body.innerText.includes('防洪标准'),
  hasNote: document.body.innerText.includes('规划用地分类依据'),
  errors: window.__errors
})`,
  },
  { label: 'v3-palette-open', wait: 500, code: `window.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true })); 'sent'` },
  {
    label: 'v3-palette-type',
    wait: 700,
    code: `(function(){ const i = document.querySelector('.cmdk input'); if (!i) return 'no-input'; const s = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set; s.call(i, '防洪标准'); i.dispatchEvent(new Event('input', { bubbles: true })); return 'typed'; })()`,
  },
  {
    label: 'v3-palette-enter',
    wait: 1900,
    code: `(function(){ const i = document.querySelector('.cmdk input'); if (!i) return 'no-input'; i.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })); return 'enter'; })()`,
  },
  {
    label: 'v3-palette-lib-result',
    wait: 500,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  return JSON.stringify({ hash: location.hash.slice(0, 60), modalTitle: m ? (m.querySelector('.ant-modal-title') || {}).innerText : '', errors: window.__errors });
})()`,
  },
  {
    label: 'v3-final-errors',
    wait: 200,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
