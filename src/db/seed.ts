// 首次启动时写入一份示例数据，让工作台 / 项目 / 画布 / 待办 立刻有内容可看。
// 通过 app_settings 里的 demo_seeded 标记保证只执行一次；示例数据可以像普通数据一样被软删除。
import { get, run } from './query';
import {
  addMember,
  addProjectContact,
  addProjectLibrary,
  addReviewParticipant,
  createContact,
  createKnowledgeDoc,
  createLibraryItem,
  createOrganization,
  createPerson,
  createProject,
  createReview,
  createTodo,
  createTopic,
  createWebLink,
  getProjectFieldDefs,
  saveProjectExtra,
  setCanvasNote,
  setProjectFieldDefs,
  updateKnowledgeDoc,
  updateProject,
} from './repo';
import { nowIso, offsetDateInput } from '../utils';

export function seedDemoIfNeeded(): void {
  const flag = get<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = 'demo_seeded' AND deleted_at IS NULL",
  );
  if (flag) return;
  const hasProjects = get<{ c: number }>('SELECT COUNT(*) AS c FROM projects WHERE deleted_at IS NULL');
  if (hasProjects && Number(hasProjects.c) > 0) {
    run(
      "INSERT OR REPLACE INTO app_settings (key, value, created_at, updated_at) VALUES ('demo_seeded', '1', ?, ?)",
      [nowIso(), nowIso()],
    );
    return;
  }

  // 人员
  const zhang = createPerson({ name: '张工', phone: '138-0000-0001', email: 'zhang@example.com', note: '项目负责人 / 注册规划师' });
  const li = createPerson({ name: '李工', phone: '138-0000-0002', email: 'li@example.com', note: '规划设计师' });
  const wang = createPerson({ name: '王工', phone: '138-0000-0003', email: 'wang@example.com', note: '校核 / 市政配套' });

  // 示例项目
  const projectId = createProject({
    name: '示例项目 · 滨江片区控制性详细规划',
    code: 'XQ-2025-001',
    client: '滨江区自然资源和规划局',
    stage_id: 'stage-02',
    owner_id: zhang,
    deal_status: 'won',
    progress: 35,
    color: '#2563eb',
    note: '示例项目：可直接在画布中把「主题」和本机文件关联起来，验证画布 2.0 的资料组织方式。',
  });
  addMember(projectId, li, '规划设计');
  addMember(projectId, wang, '校核');

  // 主题树
  const t1 = createTopic(projectId, null, '一、项目背景与依据');
  const t2 = createTopic(projectId, null, '二、现状调研');
  const t3 = createTopic(projectId, null, '三、方案设计');
  const t31 = createTopic(projectId, t3, '3.1 用地布局');
  const t32 = createTopic(projectId, t3, '3.2 综合交通');
  const t4 = createTopic(projectId, null, '四、评审与报批');
  setCanvasNote(projectId, `topic:${t2}`, '现场踏勘记录、部门访谈纪要、现状用地统计表都归到这里。');
  setCanvasNote(projectId, `topic:${t4}`, '专家评审意见、审查会纪要、修改回复单。');

  // 另一个示例项目（洽谈中），展示阶段分布
  const p2 = createProject({
    name: '示例项目 · 城北产业园区基础设施配套工程',
    code: 'XQ-2025-002',
    client: '城北新区管委会',
    stage_id: 'stage-01',
    owner_id: zhang,
    deal_status: 'negotiating',
    progress: 10,
    color: '#0891b2',
    note: '前期洽谈阶段示例。',
  });
  createTopic(p2, null, '前期洽谈');
  createTodo({ title: '准备投标方案汇报 PPT', project_id: p2, assignee_id: li, due_date: offsetDateInput(5), important: 1 });

  // 待办
  createTodo({ title: '收集上位规划及已批项目资料', project_id: projectId, assignee_id: li, due_date: offsetDateInput(3), important: 1 });
  createTodo({ title: '现场踏勘并拍照记录', project_id: projectId, assignee_id: wang, due_date: offsetDateInput(7) });
  createTodo({
    title: '完成用地布局初稿',
    project_id: projectId,
    assignee_id: li,
    due_date: offsetDateInput(12),
    note: '先出两张比选方案',
    start_date: offsetDateInput(1),
    progress: 20,
    stage_id: 'stage-02',
  });
  createTodo({ title: '与业主确认汇报时间', project_id: projectId, assignee_id: zhang, due_date: offsetDateInput(-1), important: 1 });
  createTodo({ title: '整理本周工作周报', project_id: null, assignee_id: zhang, due_date: offsetDateInput(2) });

  // 确保示例项目的更新时间靠后
  updateProject(projectId, {});

  run(
    "INSERT OR REPLACE INTO app_settings (key, value, created_at, updated_at) VALUES ('demo_seeded', '1', ?, ?)",
    [nowIso(), nowIso()],
  );
}


/**
 * v3 示例数据：资料库条目、通讯录（单位 + 外部联系人）与示例项目的项目依据 / 位置。
 * 只在对应数据为空时补充，不影响用户已经录入的数据。
 */
export function seedDemoExtrasIfNeeded(): void {
  const flag = get<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = 'demo_extras_v3' AND deleted_at IS NULL",
  );
  if (flag) return;
  const t = nowIso();

  const demo = get<{ id: string; lng: number | null }>(
    "SELECT id, lng FROM projects WHERE code = 'XQ-2025-001' AND deleted_at IS NULL",
  );
  const demoId = demo?.id ?? null;

  // ---- 资料库 ----
  const libCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM library_items WHERE deleted_at IS NULL');
  if (Number(libCount?.c ?? 0) === 0) {
    const lib1 = createLibraryItem({
      code: 'GB 50137-2011',
      title: '城市用地分类与规划建设用地标准',
      category: '国家标准',
      status: 'current',
      issuer: '中华人民共和国住房和城乡建设部',
      effective_date: '2012-01-01',
      region: '全国',
      tags: ['规划', '用地', '分类'],
      note: '城市规划编制与管理的基础标准，示例数据。',
    });
    const lib2 = createLibraryItem({
      code: 'GB 50201-2014',
      title: '防洪标准',
      category: '国家标准',
      status: 'current',
      issuer: '中华人民共和国住房和城乡建设部',
      effective_date: '2015-05-01',
      region: '全国',
      tags: ['防洪', '安全'],
      note: '防洪工程与区域防洪规划依据，示例数据。',
    });
    createLibraryItem({
      code: 'GB/T 51346-2019',
      title: '城市绿地规划标准',
      category: '国家标准',
      status: 'current',
      issuer: '中华人民共和国住房和城乡建设部',
      effective_date: '2019-12-01',
      region: '全国',
      tags: ['绿地', '专项规划'],
      note: '示例数据。',
    });
    if (demoId) {
      addProjectLibrary(demoId, lib1, '规划用地分类依据');
      addProjectLibrary(demoId, lib2, '防洪排涝标准依据');
    }
  }

  // ---- 通讯录 ----
  const orgCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM organizations WHERE deleted_at IS NULL');
  const ctCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM contacts WHERE deleted_at IS NULL');
  if (Number(orgCount?.c ?? 0) === 0 && Number(ctCount?.c ?? 0) === 0) {
    const org1 = createOrganization('滨江区自然资源和规划局', '业主单位');
    const org2 = createOrganization('市规划设计研究院', '合作单位');
    const c1 = createContact({
      name: '陈主任',
      org_id: org1,
      title: '前期科科长',
      phone: '139-0000-1001',
      email: 'chen@example.com',
      wechat: 'chen_bj',
      note: '项目前期对接人',
    });
    const c2 = createContact({
      name: '刘科长',
      org_id: org1,
      title: '规划科',
      phone: '139-0000-1002',
      email: 'liu@example.com',
    });
    const c3 = createContact({
      name: '周总工',
      org_id: org2,
      title: '总工程师',
      phone: '139-0000-1003',
      email: 'zhou@example.com',
      note: '评审专家',
    });
    if (demoId) {
      addProjectContact(demoId, c1, ['业主经办人'], '前期对接');
      addProjectContact(demoId, c2, ['业主经办人'], '资料收集');
      addProjectContact(demoId, c3, ['合作单位', '评审专家'], null);
    }
  }

  // ---- 示例项目位置（杭州滨江附近，示意）----
  if (demoId && demo?.lng == null) {
    updateProject(demoId, {
      address: '滨江区（示例地址）',
      lng: 120.2115,
      lat: 30.2083,
      geometry: JSON.stringify({
        type: 'Polygon',
        coordinates: [
          [
            [120.202, 30.202],
            [120.222, 30.202],
            [120.222, 30.215],
            [120.202, 30.215],
            [120.202, 30.202],
          ],
        ],
      }),
    });
  }

  run(
    "INSERT OR REPLACE INTO app_settings (key, value, created_at, updated_at) VALUES ('demo_extras_v3', '1', ?, ?)",
    [t, t],
  );
}


/** v4 示例数据：知识库文档、一条审查记录（含参会人员）。只在对应数据为空时补充。 */
export function seedDemoExtrasV5IfNeeded(): void {
  const flag = get<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = 'demo_extras_v5' AND deleted_at IS NULL",
  );
  if (flag) return;
  const t = nowIso();

  // 厦门段主项目：首次升级到 2.0 时自动写入一份厦金大桥（厦门段）示例项目
  const exists = get<{ id: string }>(
    "SELECT id FROM projects WHERE name LIKE '%厦金大桥%' AND deleted_at IS NULL",
  );
  if (!exists) {
    const owner = get<{ id: string }>('SELECT id FROM people WHERE deleted_at IS NULL ORDER BY created_at LIMIT 1');
    const pid = createProject({
      name: '厦金大桥（厦门段）',
      code: 'XJJT-2025-01',
      client: '厦门市交通运输局 / 厦门路桥建设集团',
      stage_id: 'stage-03',
      owner_id: owner?.id ?? null,
      deal_status: 'won',
      progress: 30,
      color: '#2563eb',
      address: '福建省厦门市思明区—翔安区（跨海段）',
      lng: 118.2385,
      lat: 24.4925,
      note: '厦金大桥（厦门段）：起于厦门本岛环岛东路，跨海连接翔安机场及大嶝岛，主线双向八车道，跨海段为主跨钢箱梁斜拉桥。',
    });
    createTopic(pid, null, '一、项目背景与建设依据');
    createTopic(pid, null, '二、勘察与方案设计');
    createTopic(pid, null, '三、施工组织与进度');
    createTopic(pid, null, '四、质量安全与环保');
    createTopic(pid, null, '五、征拆协调与对外对接');
    createTodo({
      title: '汇总跨海段航评、通航安全影响评价意见',
      project_id: pid,
      assignee_id: owner?.id ?? null,
      due_date: offsetDateInput(5),
      important: 1,
      start_date: offsetDateInput(0),
      progress: 10,
      stage_id: 'stage-03',
    });
    createTodo({
      title: '核对刘五店航道桥主塔施工图与监测方案',
      project_id: pid,
      assignee_id: owner?.id ?? null,
      due_date: offsetDateInput(12),
      stage_id: 'stage-04',
    });
  }

  run(
    "INSERT OR REPLACE INTO app_settings (key, value, created_at, updated_at) VALUES ('demo_extras_v5', '1', ?, ?)",
    [t, t],
  );
}

export function seedDemoExtrasV4IfNeeded(): void {
  const flag = get<{ value: string }>(
    "SELECT value FROM app_settings WHERE key = 'demo_extras_v4' AND deleted_at IS NULL",
  );
  if (flag) return;
  const t = nowIso();
  const demo = get<{ id: string }>("SELECT id FROM projects WHERE code = 'XQ-2025-001' AND deleted_at IS NULL");
  const demoId = demo?.id ?? null;

  // ---- 知识库示例文档 ----
  const docCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM knowledge_docs WHERE deleted_at IS NULL');
  if (Number(docCount?.c ?? 0) === 0) {
    const d1 = createKnowledgeDoc(null, '项目资料管理说明');
    updateKnowledgeDoc(d1, {
      icon: '📘',
      content: `# 项目资料管理说明

欢迎使用**厦金大桥（厦门段）项目管理**的知识库。这里沉淀通用规范、工作方法与项目经验。

## 资料组织建议

1. 项目的过程文件放在项目「画布」里，按**主题**归类；
2. 规范标准放进「资料库」，在项目的「依据」里引用；
3. 外部人员放进「通讯录」，在项目的「联系人」里关联角色；
4. 临时想法先记到「随手记」，以后整理成文档。

> 提示：全局搜索 Ctrl+K 可以同时搜索项目、文件资料、知识库文档、随手记等。

\`\`\`
示例代码块：支持 Markdown 语法
\`\`\`

- [天地图官网](https://www.tianditu.gov.cn)
- 支持链接、粗体、斜体、列表、引用、代码块
`,
    });
    const d2 = createKnowledgeDoc(d1, '资料分类与命名规范');
    updateKnowledgeDoc(d2, {
      icon: '📁',
      content: `## 命名规范（示例）

- 文件命名：\`项目编号_资料名称_版本_日期\`
- 版本：草稿 → 送审稿 → 修改稿 → 定稿
- 定稿在项目「资料 › 版本组」里标出
`,
    });
  }

  // ---- 示例审查记录 ----
  const reviewCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM project_reviews WHERE deleted_at IS NULL');
  if (Number(reviewCount?.c ?? 0) === 0 && demoId) {
    const rid = createReview(demoId, {
      level: '专家评审会',
      stage_id: 'stage-02',
      status: 'pending',
      review_date: offsetDateInput(10),
      location: '市发改委三楼会议室',
      opinion: '待召开：重点审查用地布局与综合交通方案。',
    });
    const expert = get<{ id: string }>("SELECT id FROM contacts WHERE name = '周总工' AND deleted_at IS NULL");
    const owner = get<{ id: string }>("SELECT id FROM contacts WHERE name = '陈主任' AND deleted_at IS NULL");
    const pm = get<{ id: string }>("SELECT id FROM people WHERE name = '张工' AND deleted_at IS NULL");
    if (expert) addReviewParticipant(rid, 'contact', expert.id, ['专家组长'], null);
    if (owner) addReviewParticipant(rid, 'contact', owner.id, ['业主代表'], null);
    if (pm) addReviewParticipant(rid, 'person', pm.id, ['汇报人'], null);
  }

  // ---- 自定义字段示例 ----
  if (getProjectFieldDefs().length === 0) {
    setProjectFieldDefs([
      { id: 'pf-supervisor', name: '监理单位', kind: 'text', options: [] },
      { id: 'pf-type', name: '项目类型', kind: 'select', options: ['新建', '改扩建', '改造'] },
    ]);
    if (demoId) saveProjectExtra(demoId, { 'pf-supervisor': '示例监理单位', 'pf-type': '新建' });
  }

  // ---- 画布网址引用示例 ----
  if (demoId) {
    const wlCount = get<{ c: number }>('SELECT COUNT(*) AS c FROM web_links WHERE deleted_at IS NULL');
    if (Number(wlCount?.c ?? 0) === 0) {
      createWebLink(demoId, null, 'https://www.mohurd.gov.cn', '住房和城乡建设部官网');
    }
  }

  run(
    "INSERT OR REPLACE INTO app_settings (key, value, created_at, updated_at) VALUES ('demo_extras_v4', '1', ?, ?)",
    [t, t],
  );
}
