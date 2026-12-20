// 资料库类型体系（对标案序：规范标准 / 报告模板 / 收集的数据 / 影像资料 / 地点与案例 / 其他资料）
export interface LibraryCategoryDef {
  name: string;
  subs: string[];
  hint: string;
}

export const LIBRARY_CATEGORY_TREE: LibraryCategoryDef[] = [
  { name: '规范标准', subs: [], hint: '国家标准 / 行业标准 / 地方标准 / 企业标准等' },
  { name: '报告模板', subs: ['文本模板', '图纸模板', '表格模板'], hint: '可复用的报告、图纸、表格模板' },
  { name: '收集的数据', subs: ['统计数据', '测绘数据', '规划数据', '调研数据'], hint: '统计 / 测绘 / 规划 / 调研数据' },
  { name: '影像资料', subs: ['航拍影像', '卫星影像', '现场照片'], hint: '航拍 / 卫星 / 现场影像' },
  { name: '地点与案例', subs: ['现场考察点', '对标案例', '历史遗存', '调研点'], hint: '现场考察 / 对标案例 / 历史遗存 / 调研点' },
  { name: '其他资料', subs: [], hint: '不属于以上类型资料' },
];

export const LIBRARY_CATEGORY_NAMES = LIBRARY_CATEGORY_TREE.map((c) => c.name);

export const DEFAULT_LIBRARY_CATEGORY = '规范标准';

export function subCategoriesOf(category: string | null | undefined): string[] {
  if (!category) return [];
  const found = LIBRARY_CATEGORY_TREE.find((c) => c.name === category);
  return found ? found.subs : [];
}

export function categoryHintOf(category: string | null | undefined): string {
  if (!category) return '';
  const found = LIBRARY_CATEGORY_TREE.find((c) => c.name === category);
  return found ? found.hint : '';
}
