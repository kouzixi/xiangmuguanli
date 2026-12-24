// 冒烟（v13-B / 2.9.0）：项目包导入 —— 模拟「领导电脑」：全新库带示例 → 导入 → 清理示例
// 需要环境变量 SMOKE_PKG_OPEN_PATH 指向 v13a 导出的 .xjjtproj
module.exports = [
  {
    label: 'v13b-seed-samples',
    wait: 900,
    code: `(function(){
      const r = window.__pk.repo;
      // 模拟领导电脑上的旧版本遗留示例
      const s1 = r.createProject({ name: '示例项目 · 滨江片区控制性详细规划', code: 'XQ-2025-001', stage_id: 'stage-02' });
      r.createTopic(s1, null, '示例主题');
      const s2 = r.createProject({ name: '示例项目 · 城北产业园区基础设施配套工程', code: 'XQ-2025-002', stage_id: 'stage-02' });
      const s3 = r.createProject({ name: '中海油服海上高精度项目（厦门段）', code: null, stage_id: 'stage-03' });
      const org = r.createOrganization('滨江区自然资源和规划局');
      const c = r.createContact({ name: '陈主任', org_id: org });
      const lib = r.createLibraryItem({ code: 'TEST-001', title: '示例资料', category: '其他' });
      const p1 = r.createPerson({ name: '张工' });
      const det = window.__pk.projectPackage.detectSampleData();
      window.__s = { s1, s2, s3, org, c, lib, p1 };
      return JSON.stringify({ detected: det, seedProject: r.getProject('seed-xjjt-ck-project') ? 'seed-xjjt-ck-project' : null });
    })()`,
  },
  {
    label: 'v13b-read',
    wait: 1500,
    code: `(async function(){
      const pp = window.__pk.projectPackage;
      const pkg = await pp.readProjectPackage();
      window.__pkg = pkg;
      return JSON.stringify({ ok: pkg.ok, path: pkg.path, projectName: pkg.manifest && pkg.manifest.projectName, files: (pkg.files || []).map(f => ({ rel: f.rel, size: f.size, exists: !!(f.extractTo) })), stashDir: !!pkg.stashDir, error: pkg.error });
    })()`,
  },
  {
    label: 'v13b-dup-check',
    wait: 500,
    code: `(function(){
      const pp = window.__pk.projectPackage;
      const d = pp.findDuplicateProject('XJJT-CK-01', '厦金大桥测控中心');
      return JSON.stringify({ dup: d });
    })()`,
  },
  {
    label: 'v13b-import',
    wait: 2500,
    code: `(async function(){
      const pp = window.__pk.projectPackage;
      const r = await pp.importProjectPackage(window.__pkg, { cleanupSamples: true, conflict: 'copy' });
      window.__imp = r;
      return JSON.stringify(r);
    })()`,
  },
  {
    label: 'v13b-verify-projects',
    wait: 800,
    code: `(function(){
      const r = window.__pk.repo; const S = window.__s;
      const all = r.listProjects();
      const imported = all.filter(p => p.name.startsWith('厦金大桥测控中心'));
      return JSON.stringify({
        activeNames: all.map(p => p.name),
        importedCount: imported.length,
        importedCode: imported.map(p => p.code),
        ownerUnit: imported.map(p => p.owner_unit),
        samplesGone: [S.s1, S.s2, S.s3].every(id => !all.some(p => p.id === id)),
        seedStillThere: all.some(p => p.id === 'seed-xjjt-ck-project'),
      });
    })()`,
  },
  {
    label: 'v13b-verify-detail',
    wait: 500,
    code: `(function(){
      const r = window.__pk.repo;
      const p = r.listProjects().find(x => x.name.startsWith('厦金大桥测控中心') && x.id !== 'seed-xjjt-ck-project');
      if (!p) return JSON.stringify({ found: false });
      const topics = r.listTopics(p.id);
      const refs = r.listFileRefs(p.id);
      const todos = r.listTodos({ projectId: p.id });
      const contacts = r.listProjectContacts(p.id);
      const members = r.memberList(p.id);
      const lib = r.listProjectLibrary(p.id);
      return JSON.stringify({
        found: true, pid: p.id, ownerUnit: p.owner_unit, client: p.client,
        topics: topics.map(t => t.name),
        refs: refs.map(x => ({ name: x.name, isDir: !!x.is_dir, path: x.path })),
        todos: todos.map(t => ({ title: t.title, fileRef: t.file_ref_id })),
        contacts: contacts.length, members: members.map(m => m.name + '/' + m.role), lib: lib.length,
        stageName: p.stage_name,
      });
    })()`,
  },
  {
    label: 'v13b-verify-samples',
    wait: 500,
    code: `(function(){
      const r = window.__pk.repo; const t = window.__pk.trash;
      const S = window.__s;
      const trash = t.listTrash();
      const sampleTopics = r.listTopics(S.s1);
      const trashNames = trash.map(x => x.title);
      return JSON.stringify({
        trashTotal: t.trashTotal(),
        sampleProjectsInTrash: [S.s1, S.s2, S.s3].filter(id => trash.some(x => x.id === id)).length,
        sampleContactGone: !r.listContacts().some(c => c.id === S.c),
        sampleOrgGone: !r.listOrganizations().some(o => o.id === S.org),
        sampleLibGone: !r.listLibraryItems().some(l => l.id === S.lib),
        samplePersonGone: !r.listPeople().some(p => p.id === S.p1),
        cleanedSummary: (window.__imp && window.__imp.stats && window.__imp.stats.cleanedSamples) || null,
      });
    })()`,
  },
  {
    label: 'v13b-files-placed',
    wait: 500,
    code: `(async function(){
      const r = window.__pk.repo; const d = window.__pk.desktop;
      const p = r.listProjects().find(x => x.name.startsWith('厦金大桥测控中心') && x.id !== 'seed-xjjt-ck-project');
      const refs = r.listFileRefs(p.id).filter(x => !x.is_dir);
      const out = [];
      for (const ref of refs) {
        const st = await d.statPaths([ref.path]);
        out.push({ name: ref.name, path: ref.path, exists: st && st[0] && st[0].exists, size: st && st[0] && st[0].size });
      }
      return JSON.stringify({ files: out, placed: (window.__imp.stats.filesPlaced), missing: (window.__imp.stats.filesMissing) });
    })()`,
  },
  {
    label: 'v13b-cleanup-stash',
    wait: 600,
    code: `(async function(){
      const d = window.__pk.desktop;
      const r = await d.projectImportCleanup(window.__pkg.stashDir);
      return JSON.stringify(r);
    })()`,
  },
  {
    label: 'v13b-reimport-skip',
    wait: 1500,
    code: `(async function(){
      const pp = window.__pk.projectPackage;
      const pkg = await pp.readProjectPackage();
      const r = await pp.importProjectPackage(pkg, { cleanupSamples: false, conflict: 'skip' });
      const count = window.__pk.repo.listProjects().filter(p => p.name.startsWith('厦金大桥测控中心')).length;
      return JSON.stringify({ skipped: r.skipped, countAfterSkip: count, summary: pp.summarizeImportResult(r) });
    })()`,
  },
  {
    label: 'v13b-reimport-overwrite',
    wait: 2000,
    code: `(async function(){
      const pp = window.__pk.projectPackage;
      const pkg = await pp.readProjectPackage();
      // 先建一个同编号项目模拟冲突
      const r0 = window.__pk.repo;
      const dup = r0.createProject({ name: '厦金大桥测控中心', code: 'XJJT-CK-01' });
      const r = await pp.importProjectPackage(pkg, { cleanupSamples: false, conflict: 'overwrite' });
      const all = r0.listProjects();
      return JSON.stringify({ dupGone: !all.some(p => p.id === dup), summary: pp.summarizeImportResult(r), importedNow: all.filter(p => p.name.startsWith('厦金大桥测控中心')).map(p => p.code) });
    })()`,
  },
  {
    label: 'v13b-ui-settings-has-import',
    wait: 1800,
    code: `(function(){ location.hash = '#/settings'; return 'nav'; })()`,
  },
  {
    label: 'v13b-ui-settings-text',
    wait: 1200,
    code: `(function(){
      const text = document.body.innerText;
      return JSON.stringify({ hasImportBtn: text.includes('导入项目包'), hasPkgHint: text.includes('.xjjtproj'), errors: window.__errors });
    })()`,
  },
  {
    label: 'v13b-final',
    wait: 300,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
