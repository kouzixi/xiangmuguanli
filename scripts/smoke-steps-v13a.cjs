// 冒烟（v13-A / 2.9.0）：项目包导出 —— 模拟「整理者电脑」
// 需要环境变量 SMOKE_PKG_SAVE_PATH 指定导出文件路径
module.exports = [
  {
    label: 'v13a-seed',
    wait: 900,
    code: `(async function(){
      const r = window.__pk.repo;
      const pid = r.createProject({ name: '厦金大桥测控中心', code: 'XJJT-CK-01', owner_unit: '中交第三航务工程局', client: '厦门路桥建设集团', stage_id: 'stage-03', deal_status: 'won', note: '导出测试' });
      const t1 = r.createTopic(pid, null, '控制网与基准');
      const t2 = r.createTopic(pid, t1, '平面控制网');
      const org = r.createOrganization('厦门市交通运输局');
      const c1 = r.createContact({ name: '王总监', org_id: org, phone: '139-0000-0001' });
      r.addProjectContact(pid, c1, ['总监'], null);
      const person = r.createPerson({ name: '张三', phone: '138-0000-0000' });
      r.addMember(pid, person, '测量负责人');
      const lib = r.createLibraryItem({ code: 'GB 50026-2020', title: '工程测量标准', category: '规范标准' });
      r.addProjectLibrary(pid, lib, '依据');
      // 文件引用：指向真实存在的样例文件
      const fx = 'C:/Users/Administrator/AppData/Local/Temp/xjjt-smoke-fixtures';
      const refs = [];
      for (const f of ['sample.dxf', 'sample.docx']) {
        try { refs.push(r.addFileRef(pid, t2, { path: fx + '/' + f, name: f, is_dir: 0, size: 1234, modified: 1 })); } catch (e) { refs.push('ERR:' + e.message); }
      }
      // 一个不存在的文件（应被记入 missingFiles）
      r.addFileRef(pid, t2, { path: 'C:/definitely/not/here.pdf', name: 'not-here.pdf', is_dir: 0, size: 1, modified: 1 });
      // 文件夹引用
      r.addFileRef(pid, t1, { path: 'C:/some/folder', name: '图纸文件夹', is_dir: 1, size: 0, modified: 1 });
      r.createTodo({ title: '复核控制点', project_id: pid, file_ref_id: refs[0] });
      window.__x = { pid, t1, t2, org, c1, person, lib, refs };
      return JSON.stringify({ pid, refs });
    })()`,
  },
  {
    label: 'v13a-build',
    wait: 600,
    code: `(async function(){
      const pp = window.__pk.projectPackage;
      const X = window.__x;
      const b = await pp.buildProjectPackage(X.pid);
      window.__build = b;
      return JSON.stringify({
        manifest: { format: b.manifest.format, projectName: b.manifest.projectName, ownerUnit: b.manifest.ownerUnit, counts: b.manifest.counts, filesCount: b.manifest.filesCount, missing: (b.manifest.missingFiles || []).map(m => m.name) },
        files: b.files.map(f => ({ rel: f.rel, abs: f.abs })),
        tables: Object.keys(b.data).filter(k => Array.isArray(b.data[k])).map(k => k + ':' + b.data[k].length),
      });
    })()`,
  },
  {
    label: 'v13a-export',
    wait: 1200,
    code: `(async function(){
      const pp = window.__pk.projectPackage;
      const X = window.__x;
      const r = await pp.exportProjectPackage(X.pid);
      return JSON.stringify(r);
    })()`,
  },
  {
    label: 'v13a-final',
    wait: 300,
    code: `JSON.stringify({ errors: window.__errors })`,
  },
];
