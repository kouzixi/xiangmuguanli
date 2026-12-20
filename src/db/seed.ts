// 首次启动初始化：只创建「厦金大桥测控中心」项目骨架，不再写入示例项目 / 示例通讯录 / 示例资料库
// （资料后续由用户自行上传）。旧版本已有的数据（项目 / 资料 / 通讯录等）完全保留。
import { get, run } from './query';
import { createProject, createTopic } from './repo';
import { nowIso } from '../utils';

const SEED_FLAGS = ['demo_seeded', 'demo_extras_v3', 'demo_extras_v4', 'demo_extras_v5'];

function markFlag(key: string, value = '1'): void {
  const t = nowIso();
  run("INSERT OR REPLACE INTO app_settings (key, value, created_at, updated_at) VALUES (?,?,?,?)", [key, value, t, t]);
}

function hasFlag(key: string): boolean {
  const row = get<{ value: string }>("SELECT value FROM app_settings WHERE key = ? AND deleted_at IS NULL", [key]);
  return !!row;
}

/** 首次启动：创建「厦金大桥测控中心」项目（带测控常用主题）；已有项目的旧库不做任何改动 */
export function seedDemoIfNeeded(): void {
  if (hasFlag('demo_seeded')) return;
  const projects = get<{ c: number }>('SELECT COUNT(*) AS c FROM projects WHERE deleted_at IS NULL');
  if (!projects || Number(projects.c) === 0) {
    const pid = createProject({
      id: 'seed-xjjt-ck-project',
      name: '厦金大桥测控中心',
      code: 'XJJT-CK-01',
      client: '厦门市交通运输局 / 厦门路桥建设集团',
      stage_id: 'stage-03',
      deal_status: 'won',
      progress: 0,
      color: '#2563eb',
      address: '福建省厦门市思明区—翔安区（跨海段）',
      lng: 118.2385,
      lat: 24.4925,
      note: '厦金大桥测控中心项目资料：控制网复测、施工测量与放样、沉降与位移监测、成果报告与验收等。',
    });
    const topics = [
      '一、控制网与基准',
      '二、施工测量与放样',
      '三、沉降与位移监测',
      '四、成果报告与验收',
      '五、规范与依据',
    ];
    topics.forEach((name, i) => createTopic(pid, null, name, `seed-xjjt-ck-topic-${i + 1}`));
  }
  markFlag('demo_seeded');
}

/** 兼容旧启动流程：不再写入示例资料库 / 通讯录数据，只记录初始化标记 */
export function seedDemoExtrasIfNeeded(): void {
  if (hasFlag('demo_extras_v3')) return;
  markFlag('demo_extras_v3');
}

/** 兼容旧启动流程：不再写入示例知识库 / 审查 / 自定义字段数据，只记录初始化标记 */
export function seedDemoExtrasV4IfNeeded(): void {
  if (hasFlag('demo_extras_v4')) return;
  markFlag('demo_extras_v4');
}

/** 兼容旧启动流程：不再写入示例「厦金大桥（厦门段）」项目（由 seedDemoIfNeeded 统一创建测控中心项目） */
export function seedDemoExtrasV5IfNeeded(): void {
  if (hasFlag('demo_extras_v5')) return;
  markFlag('demo_extras_v5');
}

// 保留导出以便未来清理旧示例数据时使用
export { SEED_FLAGS };
