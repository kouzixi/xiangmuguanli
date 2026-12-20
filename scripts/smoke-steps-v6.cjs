// 冒烟（v6 / 2.2.0）：软件更名 + 全新初始数据 + 资料库对标案序分类体系 + 大图纸（3600 点）DXF 预览
const DIR = 'C:/Users/Administrator/AppData/Local/Temp/xjjt-smoke-fixtures';

module.exports = [
  {
    label: 'v6-seed-check',
    wait: 800,
    code: `(function(){
  const pk = window.__pk; const r = pk.repo;
  const projects = r.listProjects();
  const p = projects[0];
  window.__v6 = { pid: p && p.id };
  return JSON.stringify({
    schema: pk.database.schemaVersion(),
    projects: projects.map(x => x.name),
    projectCount: projects.length,
    topics: p ? r.listTopics(p.id).map(t => t.name) : [],
    libs: r.listLibraryItems().length,
    contacts: r.listContacts().length,
    orgs: r.listOrganizations().length,
    docTitle: document.title,
    brand: (document.querySelector('.app-brand-name') || {}).innerText || '',
    brandSub: (document.querySelector('.app-brand-sub') || {}).innerText || '',
    errors: window.__errors
  });
})()`,
  },
  {
    label: 'v6-library-repo',
    wait: 500,
    code: `(function(){
  const r = window.__pk.repo;
  const ids = {};
  ids.tpl = r.createLibraryItem({ title: '施工测量报告模板', category: '报告模板', sub_category: '文本模板', note: '模板示例' });
  ids.dwg = r.createLibraryItem({ title: '控制网布置图模板', category: '报告模板', sub_category: '图纸模板', note: '图纸模板' });
  ids.survey = r.createLibraryItem({ title: '跨海段控制点成果表', category: '收集的数据', sub_category: '测绘数据', note: '测绘数据' });
  ids.photo = r.createLibraryItem({ title: '主塔施工航拍', category: '影像资料', sub_category: '航拍影像', note: '航拍' });
  ids.case = r.createLibraryItem({ title: '某大桥测控对标案例', category: '地点与案例', sub_category: '对标案例', note: '对标' });
  ids.std = r.createLibraryItem({ title: '工程测量标准', category: '规范标准', code: 'GB 50026-2020' });
  r.updateLibraryItem(ids.photo, { sub_category: '现场照片' });
  window.__v6.libIds = ids;
  const byCat = r.listLibraryItems({ category: '报告模板' }).length;
  const bySub = r.listLibraryItems({ subCategory: '测绘数据' }).length;
  const bySearchSub = r.listLibraryItems({ search: '对标案例' }).length;
  const updated = r.listLibraryItems({ category: '影像资料' })[0];
  const cats = r.listLibraryCategories();
  const subs = r.listLibrarySubCategories();
  const hit = r.searchAll('控制网布置图模板').some(g => g.hits.some(h => h.kind === 'library'));
  const hitSub = r.searchAll('现场照片').some(g => g.hits.some(h => h.kind === 'library' || h.kind === 'ref'));
  return JSON.stringify({
    byCat, bySub, bySearchSub,
    updatedSub: updated && updated.sub_category,
    cats, subs, hit, hitSub,
    all: r.listLibraryItems().length
  });
})()`,
  },
  {
    label: 'v6-goto-library',
    wait: 1500,
    code: `location.hash = '#/library'; 'nav'`,
  },
  {
    label: 'v6-library-ui',
    wait: 700,
    code: `JSON.stringify({
  hasCats: ['规范标准','报告模板','收集的数据','影像资料','地点与案例','其他资料'].every(c => document.body.innerText.includes(c) || !!document.querySelector('.ant-select')),
  rows: document.querySelectorAll('.ant-table-row').length,
  hasSubTag: document.body.innerText.includes('图纸模板') && document.body.innerText.includes('测绘数据'),
  errors: window.__errors
})`,
  },
  {
    label: 'v6-open-library-modal',
    wait: 800,
    code: `(function(){
  const btn = Array.from(document.querySelectorAll('.page-head button')).find(b => (b.innerText || '').includes('添加资料'));
  if (!btn) return 'no-btn';
  btn.click();
  return 'opened';
})()`,
  },
  {
    label: 'v6-library-modal-state',
    wait: 500,
    code: `JSON.stringify({
  hasSubLabel: document.body.innerText.includes('二级类型'),
  hasCatLabel: document.body.innerText.includes('类别'),
  title: Array.from(document.querySelectorAll('.ant-modal-title')).filter(el => el.offsetParent !== null).map(el => el.innerText),
  errors: window.__errors
})`,
  },
  {
    label: 'v6-close-library-modal',
    wait: 500,
    code: `(function(){
  const m = Array.from(document.querySelectorAll('.ant-modal')).find(x => x.offsetParent !== null);
  if (!m) return 'no-modal';
  const b = Array.from(m.querySelectorAll('button')).find(x => (x.innerText || '').replace(/\\s+/g, '') === '取消');
  if (b) b.click();
  return b ? 'closed' : 'no-cancel';
})()`,
  },
  {
    label: 'v6-add-large-dxf',
    wait: 900,
    code: `(async function(){
  const pk = window.__pk; const r = pk.repo;
  const p = r.listProjects()[0];
  const t = r.listTopics(p.id)[0];
  const dir = ${JSON.stringify(DIR)} + '/';
  for (const name of ['survey-3600-points.dxf', 'large-polyline-3600.dxf']) {
    const path = dir + name;
    if (r.listFileRefs(p.id).some(x => x.path === path)) continue;
    const st = (await pk.desktop.statPaths([path]))[0] || {};
    r.addFileRef(p.id, t && t.id, { path, name, is_dir: 0, size: st.size ?? 0, modified: st.modified ?? null });
  }
  return JSON.stringify({ pid: p.id, refs: r.listFileRefs(p.id).map(x => x.name) });
})()`,
  },
  {
    label: 'v6-goto-materials',
    wait: 1800,
    code: `location.hash = '#/projects/' + window.__v6.pid + '?tab=materials'; 'nav'`,
  },
  {
    label: 'v6-open-survey-preview',
    wait: 3200,
    code: `(function(){
  const row = Array.from(document.querySelectorAll('.ant-table-row')).find(el => (el.innerText || '').includes('survey-3600-points.dxf'));
  if (!row) return 'row-not-found';
  const icon = row.querySelector('.anticon-eye');
  if (!icon) return 'eye-not-found';
  icon.closest('button').click();
  return 'clicked';
})()`,
  },
  {
    label: 'v6-survey-preview-state',
    wait: 500,
    code: `(function(){
  const canvas = document.querySelector('.dxf-canvas');
  let painted = 0;
  if (canvas) {
    try {
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < data.length; i += 4 * 97) if (data[i] > 0) painted++;
    } catch (e) { painted = -1; }
  }
  const stats = Array.from(document.querySelectorAll('.dxf-stats .ant-tag')).map(el => el.innerText);
  return JSON.stringify({
    hasCanvas: !!canvas,
    canvasW: canvas ? canvas.width : 0,
    paintedSamples: painted,
    stats,
    hasPoints: stats.some(s => s.includes('点 3600')),
    failed: document.body.innerText.includes('解析 DXF 失败'),
    loadingText: document.body.innerText.includes('正在解析图纸'),
    errors: window.__errors
  });
})()`,
  },
  {
    label: 'v6-close-dxf-preview',
    wait: 500,
    code: `(function(){
  const x = document.querySelector('.ant-modal-close');
  if (x) x.click();
  return 'closed';
})()`,
  },
  {
    label: 'v6-open-polyline-preview',
    wait: 3200,
    code: `(function(){
  const row = Array.from(document.querySelectorAll('.ant-table-row')).find(el => (el.innerText || '').includes('large-polyline-3600.dxf'));
  if (!row) return 'row-not-found';
  const icon = row.querySelector('.anticon-eye');
  if (!icon) return 'eye-not-found';
  icon.closest('button').click();
  return 'clicked';
})()`,
  },
  {
    label: 'v6-polyline-preview-state',
    wait: 500,
    code: `(function(){
  const canvas = document.querySelector('.dxf-canvas');
  let painted = 0;
  if (canvas) {
    try {
      const ctx = canvas.getContext('2d');
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 3; i < data.length; i += 4 * 97) if (data[i] > 0) painted++;
    } catch (e) { painted = -1; }
  }
  const stats = Array.from(document.querySelectorAll('.dxf-stats .ant-tag')).map(el => el.innerText);
  return JSON.stringify({
    hasCanvas: !!canvas,
    paintedSamples: painted,
    stats,
    failed: document.body.innerText.includes('解析 DXF 失败'),
    errors: window.__errors
  });
})()`,
  },
  {
    label: 'v6-close-dxf-preview2',
    wait: 400,
    code: `(function(){ const x = document.querySelector('.ant-modal-close'); if (x) x.click(); return 'closed'; })()`,
  },
  {
    label: 'v6-final-errors',
    wait: 400,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
