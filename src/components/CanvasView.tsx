import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  useNodesState,
  useEdgesState,
} from '@xyflow/react';
import type { Edge, Node, NodeProps, NodeTypes, ReactFlowInstance } from '@xyflow/react';
import { App, Button, Checkbox, Dropdown, Empty, Input, Modal, Segmented, Select, Space, Switch, Tag, Tooltip, Typography } from 'antd';
import {
  AimOutlined,
  ApartmentOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  BgColorsOutlined,
  CheckSquareOutlined,
  CloseOutlined,
  CopyOutlined,
  DeleteOutlined,
  DisconnectOutlined,
  DownOutlined,
  EditOutlined,
  FileAddOutlined,
  FileTextOutlined,
  FolderAddOutlined,
  InboxOutlined,
  LinkOutlined,
  MenuFoldOutlined,
  MenuUnfoldOutlined,
  OrderedListOutlined,
  PlusOutlined,
  ReloadOutlined,
  RightOutlined,
  SearchOutlined,
  SwapOutlined,
  UpOutlined,
} from '@ant-design/icons';
import {
  addFileRef,
  createFileTodo,
  createWebLink,
  deleteFileRef,
  deleteTodo,
  deleteTopic,
  deleteWebLink,
  fileTodoCounts,
  getCanvasMeta,
  getLocalState,
  listFileRefs,
  listFileTodos,
  listInheritedShared,
  listTopics,
  renameTopic,
  reorderFileRefs,
  renumberTopicFiles,
  resetCanvasPositions,
  clearCanvasPositionsFor,
  setCanvasColor,
  setCanvasCollapsed,
  setCanvasCollapsedBatch,
  setCanvasNote,
  setCanvasPosition,
  setLocalState,
  setTopicNumbered,
  setTopicShared,
  createTopic,
  toggleTodo,
  updateFileRef,
  updateWebLink,
  listWebLinks,
} from '../db/repo';
import { desktop } from '../desktop';
import { useApp } from '../app-context';
import { applyRelink, baseName, pickAndAddRefs } from '../db/fileOps';
import { indexProjectFiles } from '../db/fileIndex';
import { resolveFileRefPath } from '../db/fileSync';
import type { CanvasMeta, FileRef, ProjectView, Topic, WebLink } from '../types';
import {
  TOPIC_PALETTE,
  cn,
  fingerprintOf,
  formatBytes,
  formatDateTime,
} from '../utils';
import ColorSwatches from './ColorSwatches';
import PromptDialog from './PromptDialog';
import ContextMenu, { MENU_COLORS, useContextMenu, type CtxMenuItems } from './ContextMenu';

// ------------------------------------------------------------
// 节点数据与自定义节点渲染
// ------------------------------------------------------------

type CanvasNodeData = {
  nodeKey: string;
  /** group = 按类型收成列表的分组节点 */
  kind: 'project' | 'topic' | 'file' | 'link' | 'inbox' | 'sharedTopic' | 'sharedFile' | 'group';
  label: string;
  sublabel?: string;
  color: string;
  badge?: string;
  topicId?: string;
  refId?: string;
  path?: string;
  size?: number;
  modified?: number | null;
  isDir?: boolean;
  shared?: boolean;
  webLinkId?: string;
  url?: string;
  /** 文件待办：未完成件数 / 全部件数 */
  openTodos?: number;
  totalTodos?: number;
  /** 一键编号显示的序号（从 1 开始） */
  numbered?: number | null;
  /** 分组节点：所属父节点 key / 文件类型 / 文件数 / 是否收起 */
  parentKey?: string;
  catKey?: string;
  itemCount?: number;
  collapsed?: boolean;
  /** 大纲搜索时：非匹配节点变淡 */
  dimmed?: boolean;
  /** 大纲搜索时：匹配节点高亮 */
  hit?: boolean;
};

type CanvasFlowNode = Node<CanvasNodeData, 'canvas'>;

function CanvasNodeView({ data, selected }: NodeProps<CanvasFlowNode>) {
  return (
    <div
      className={cn(
        'cv-node',
        `cv-kind-${data.kind}`,
        selected && 'is-selected',
        data.dimmed && 'is-dim',
        data.hit && 'is-hit',
      )}
      style={{ ['--node-color' as string]: data.color } as React.CSSProperties}
    >
      <Handle type="target" position={Position.Left} className="cv-handle" isConnectable={false} />
      {data.kind === 'group' ? (
        <span className="cv-group-arrow">{data.collapsed ? '▸' : '▾'}</span>
      ) : (
        <span className="cv-dot" style={{ background: data.color }} />
      )}
      <div className="cv-text">
        <div className="cv-title" title={data.label}>
          {data.numbered != null ? <span className="cv-num">{data.numbered}</span> : null}
          {data.label}
        </div>
        {data.sublabel ? (
          <div className="cv-sub" title={data.sublabel}>
            {data.sublabel}
          </div>
        ) : null}
      </div>
      {data.badge ? (
        <span className={cn('cv-badge', data.openTodos ? 'cv-badge-todo' : null)}>{data.badge}</span>
      ) : null}
      <Handle type="source" position={Position.Right} className="cv-handle" isConnectable={false} />
    </div>
  );
}

const nodeTypes: NodeTypes = { canvas: CanvasNodeView as never };

// ------------------------------------------------------------
// 画布数据加载 & 树形布局（左→右思维导图）
// ------------------------------------------------------------

interface CanvasData {
  topics: Topic[];
  refs: FileRef[];
  links: WebLink[];
  inheritedTopics: Topic[];
  inheritedRefs: FileRef[];
  meta: CanvasMeta;
  todoCounts: Record<string, { open: number; total: number }>;
}

function loadCanvasData(projectId: string): CanvasData {
  const inherited = listInheritedShared(projectId);
  return {
    topics: listTopics(projectId),
    refs: listFileRefs(projectId),
    links: listWebLinks(projectId),
    inheritedTopics: inherited.topics,
    inheritedRefs: inherited.refs,
    meta: getCanvasMeta(projectId),
    todoCounts: fileTodoCounts(projectId),
  };
}

const GAP_X = 300;
const GAP_Y = 74;

/** 一个文件夹下的文件超过这个数量，就按类型收成列表节点，避免画布被拉得很长 */
export const GROUP_MIN = 6;

const KIND_LABEL: Record<CanvasNodeData['kind'], string> = {
  project: '项目',
  topic: '主题',
  file: '文件引用',
  link: '网址引用',
  inbox: '收集箱',
  sharedTopic: '公共主题',
  sharedFile: '公共文件',
  group: '文件列表',
};

// ---------------- 文件类型分类（按类型收成列表用） ----------------

const CATEGORY_ORDER = ['pdf', 'cad', 'doc', 'sheet', 'ppt', 'image', 'text', 'media', 'archive', 'other'];

export function fileCategory(name: string): { key: string; label: string } {
  const idx = name.lastIndexOf('.');
  const ext = idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
  if (ext === 'pdf') return { key: 'pdf', label: 'PDF' };
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif', 'tif', 'tiff', 'heic'].includes(ext)) {
    return { key: 'image', label: '图片' };
  }
  if (['dwg', 'dxf', 'rvt', 'skp', 'stp', 'step', 'igs', 'iges', 'ifc'].includes(ext)) return { key: 'cad', label: 'CAD 图纸' };
  if (['doc', 'docx', 'wps', 'rtf', 'odt'].includes(ext)) return { key: 'doc', label: 'Word 文档' };
  if (['xls', 'xlsx', 'csv', 'et', 'ods', 'tsv'].includes(ext)) return { key: 'sheet', label: '表格' };
  if (['ppt', 'pptx', 'dps', 'odp'].includes(ext)) return { key: 'ppt', label: 'PPT' };
  if (['mp4', 'mov', 'avi', 'mkv', 'wmv', 'flv', 'webm', 'mp3', 'wav', 'm4a', 'flac'].includes(ext)) {
    return { key: 'media', label: '音视频' };
  }
  if (['zip', 'rar', '7z', 'tar', 'gz', 'bz2', 'xz'].includes(ext)) return { key: 'archive', label: '压缩包' };
  if (['txt', 'md', 'markdown', 'json', 'xml', 'log', 'yaml', 'yml', 'ini'].includes(ext)) {
    return { key: 'text', label: '文本' };
  }
  return { key: 'other', label: '其他' };
}

interface TmpNode {
  key: string;
  depth: number;
  children: TmpNode[];
  y: number;
  node: CanvasFlowNode;
}

interface BuiltCanvas {
  nodes: CanvasFlowNode[];
  edges: Edge[];
  positions: Record<string, { x: number; y: number }>;
  /** 所有「按类型收成列表」分组节点的 key（用于展开全部 / 收成列表） */
  groupKeys: string[];
}

export type CanvasGroupMode = 'list' | 'expanded' | 'flat';

function buildCanvas(
  project: ProjectView,
  data: CanvasData,
  opts: { groupMode: CanvasGroupMode; expandAll: boolean },
): BuiltCanvas {
  const { topics, refs, links, inheritedTopics, inheritedRefs, meta } = data;
  const tmpMap = new Map<string, TmpNode>();
  const edges: Edge[] = [];
  const groupKeys = new Set<string>();

  const makeEdge = (p: TmpNode, c: TmpNode): Edge => {
    const sharedTarget = c.key.startsWith('shared:');
    const isGroup = c.key.startsWith('group:');
    return {
      id: `e:${p.key}>${c.key}`,
      source: p.key,
      target: c.key,
      type: 'default',
      selectable: false,
      focusable: false,
      style: {
        stroke: sharedTarget ? '#94a3b8' : isGroup ? '#d5dde9' : '#c7d2e0',
        strokeWidth: 1.6,
        strokeDasharray: sharedTarget ? '5 4' : undefined,
      },
    };
  };

  const link = (p: TmpNode, c: TmpNode) => {
    tmpMap.set(c.key, c);
    p.children.push(c);
    edges.push(makeEdge(p, c));
  };

  // 根节点
  const rootColor = meta.colors['project'] ?? project.color ?? '#2563eb';
  const rootTmp: TmpNode = {
    key: 'project',
    depth: 0,
    children: [],
    y: 0,
    node: {
      id: 'project',
      type: 'canvas',
      position: { x: 0, y: 0 },
      sourcePosition: Position.Right,
      targetPosition: Position.Left,
      data: {
        nodeKey: 'project',
        kind: 'project',
        label: project.name,
        sublabel: `${project.code ?? '未编号'} · ${project.stage_name ?? '未设阶段'} · ${project.progress}%`,
        color: rootColor,
      },
    },
  };
  tmpMap.set('project', rootTmp);

  const addRef = (
    r: FileRef,
    parent: TmpNode,
    depth: number,
    parentColor: string,
    shared: boolean,
    numbered?: number | null,
  ) => {
    const key = shared ? `shared:ref:${r.id}` : `ref:${r.id}`;
    const color = meta.colors[key] ?? parentColor;
    const note = meta.notes[key];
    const tc = data.todoCounts[r.id];
    const openTodos = shared ? 0 : tc?.open ?? 0;
    const sub = (r.is_dir ? '文件夹' : formatBytes(r.size)) + (shared ? ' · 公共资料' : '');
    let badge: string | undefined;
    if (openTodos > 0) badge = `待办 ${openTodos}`;
    else if (shared) badge = '公共';
    const tmp: TmpNode = {
      key,
      depth,
      children: [],
      y: 0,
      node: {
        id: key,
        type: 'canvas',
        position: { x: 0, y: 0 },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        data: {
          nodeKey: key,
          kind: shared ? 'sharedFile' : 'file',
          label: r.name,
          sublabel: note || sub,
          color,
          badge,
          refId: r.id,
          path: r.path,
          size: r.size,
          modified: r.modified,
          isDir: !!r.is_dir,
          shared,
          openTodos,
          totalTodos: tc?.total ?? 0,
          numbered: numbered ?? null,
        },
      },
    };
    link(parent, tmp);
  };

  /**
   * 添加一批文件引用：
   * - 文件数量 >= GROUP_MIN 且不是平铺模式时，按类型收成列表节点（可展开 / 收起）
   * - 否则每个文件一个节点
   */
  const addRefChildren = (
    parent: TmpNode,
    depth: number,
    parentColor: string,
    list: FileRef[],
    shared: boolean,
    numberedMap?: Map<string, number> | null,
  ) => {
    if (list.length === 0) return;
    const grouping = opts.groupMode !== 'flat' && list.length >= GROUP_MIN;
    if (!grouping) {
      for (const r of list) addRef(r, parent, depth, parentColor, shared, numberedMap?.get(r.id) ?? null);
      return;
    }
    const buckets = new Map<string, { label: string; items: FileRef[] }>();
    for (const r of list) {
      const cat = fileCategory(r.name);
      const b = buckets.get(cat.key) ?? { label: cat.label, items: [] };
      b.items.push(r);
      buckets.set(cat.key, b);
    }
    const orderedCats = CATEGORY_ORDER.filter((k) => buckets.has(k));
    const rest = [...buckets.keys()].filter((k) => !CATEGORY_ORDER.includes(k));
    for (const catKey of [...orderedCats, ...rest]) {
      const b = buckets.get(catKey);
      if (!b) continue;
      // 只有 1 个文件的类型不单独收成列表，直接展开，避免一堆单文件列表节点
      if (b.items.length === 1) {
        const r = b.items[0];
        addRef(r, parent, depth, parentColor, shared, numberedMap?.get(r.id) ?? null);
        continue;
      }
      const gKey = `group:${parent.key}:${catKey}`;
      groupKeys.add(gKey);
      const gColor = meta.colors[gKey] ?? parentColor;
      const stored = meta.collapsed[gKey];
      // list 模式默认收起（只有显式 stored === false 才展开）；expanded / 搜索 / 只看待办时强制展开
      const collapsed = opts.expandAll || opts.groupMode === 'expanded' ? false : stored === undefined ? true : stored;
      const names = b.items
        .slice(0, 3)
        .map((x) => x.name)
        .join('、');
      const gTmp: TmpNode = {
        key: gKey,
        depth,
        children: [],
        y: 0,
        node: {
          id: gKey,
          type: 'canvas',
          position: { x: 0, y: 0 },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          data: {
            nodeKey: gKey,
            kind: 'group',
            label: `${b.label} · ${b.items.length} 项`,
            sublabel: collapsed ? `收起：${names}${b.items.length > 3 ? ' 等' : ''}` : `${b.items.length} 个文件`,
            color: gColor,
            badge: collapsed ? String(b.items.length) : '已展开',
            parentKey: parent.key,
            catKey,
            itemCount: b.items.length,
            collapsed,
          },
        },
      };
      link(parent, gTmp);
      if (!collapsed) {
        for (const r of b.items) addRef(r, gTmp, depth + 1, gColor, shared, numberedMap?.get(r.id) ?? null);
      }
    }
  };

  const addLink = (w: WebLink, parent: TmpNode, depth: number, parentColor: string) => {
    const key = `link:${w.id}`;
    const color = meta.colors[key] ?? parentColor;
    const note = meta.notes[key];
    const tmp: TmpNode = {
      key,
      depth,
      children: [],
      y: 0,
      node: {
        id: key,
        type: 'canvas',
        position: { x: 0, y: 0 },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        data: {
          nodeKey: key,
          kind: 'link',
          label: w.title || w.url,
          sublabel: note || w.url,
          color,
          badge: '网址',
          webLinkId: w.id,
          url: w.url,
        },
      },
    };
    link(parent, tmp);
  };

  // ---- 1) 继承自主项目的共享主题（虚线连接，只读） ----
  if (inheritedTopics.length) {
    const inheritedIds = new Set(inheritedTopics.map((t) => t.id));
    const sharedChildren = new Map<string | null, Topic[]>();
    for (const t of inheritedTopics) {
      const pid = t.parent_id && inheritedIds.has(t.parent_id) ? t.parent_id : null;
      const arr = sharedChildren.get(pid) ?? [];
      arr.push(t);
      sharedChildren.set(pid, arr);
    }
    const sharedRefsByTopic = new Map<string, FileRef[]>();
    for (const r of inheritedRefs) {
      if (!r.topic_id) continue;
      const arr = sharedRefsByTopic.get(r.topic_id) ?? [];
      arr.push(r);
      sharedRefsByTopic.set(r.topic_id, arr);
    }
    const addSharedTopic = (t: Topic, parent: TmpNode, depth: number) => {
      const key = `shared:topic:${t.id}`;
      const color = meta.colors[key] ?? '#64748b';
      const kids = sharedChildren.get(t.id) ?? [];
      const krefs = sharedRefsByTopic.get(t.id) ?? [];
      const numberedMap = t.numbered === 1 ? new Map(krefs.map((r, i) => [r.id, i + 1] as const)) : null;
      const tmp: TmpNode = {
        key,
        depth,
        children: [],
        y: 0,
        node: {
          id: key,
          type: 'canvas',
          position: { x: 0, y: 0 },
          sourcePosition: Position.Right,
          targetPosition: Position.Left,
          data: {
            nodeKey: key,
            kind: 'sharedTopic',
            label: t.name,
            sublabel: meta.notes[key] ?? `${kids.length + krefs.length} 项公共资料`,
            color,
            badge: '公共',
            topicId: t.id,
            shared: true,
          },
        },
      };
      link(parent, tmp);
      for (const c of kids) addSharedTopic(c, tmp, depth + 1);
      addRefChildren(tmp, depth + 1, color, krefs, true, numberedMap);
    };
    for (const t of sharedChildren.get(null) ?? []) addSharedTopic(t, rootTmp, 1);
  }

  // ---- 2) 本项目自己的主题与文件引用 ----
  const ownTopicIds = new Set(topics.map((t) => t.id));
  const ownChildren = new Map<string | null, Topic[]>();
  for (const t of topics) {
    const pid = t.parent_id && ownTopicIds.has(t.parent_id) ? t.parent_id : null;
    const arr = ownChildren.get(pid) ?? [];
    arr.push(t);
    ownChildren.set(pid, arr);
  }
  const ownRefsByTopic = new Map<string | null, FileRef[]>();
  for (const r of refs) {
    const tid = r.topic_id && ownTopicIds.has(r.topic_id) ? r.topic_id : null;
    const arr = ownRefsByTopic.get(tid) ?? [];
    arr.push(r);
    ownRefsByTopic.set(tid, arr);
  }
  const ownLinksByTopic = new Map<string | null, WebLink[]>();
  for (const w of links) {
    const tid = w.topic_id && ownTopicIds.has(w.topic_id) ? w.topic_id : null;
    const arr = ownLinksByTopic.get(tid) ?? [];
    arr.push(w);
    ownLinksByTopic.set(tid, arr);
  }

  const addOwnTopic = (t: Topic, parent: TmpNode, depth: number) => {
    const key = `topic:${t.id}`;
    const color = meta.colors[key] ?? TOPIC_PALETTE[(depth - 1) % TOPIC_PALETTE.length];
    const kids = ownChildren.get(t.id) ?? [];
    const krefs = ownRefsByTopic.get(t.id) ?? [];
    const klinks = ownLinksByTopic.get(t.id) ?? [];
    const note = meta.notes[key];
    const numberedMap = t.numbered === 1 ? new Map(krefs.map((r, i) => [r.id, i + 1] as const)) : null;
    const tmp: TmpNode = {
      key,
      depth,
      children: [],
      y: 0,
      node: {
        id: key,
        type: 'canvas',
        position: { x: 0, y: 0 },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        data: {
          nodeKey: key,
          kind: 'topic',
          label: t.name,
          sublabel: note || `${kids.length + krefs.length + klinks.length} 项内容`,
          color,
          badge: t.shared ? '公共' : t.numbered ? '已编号' : undefined,
          topicId: t.id,
        },
      },
    };
    link(parent, tmp);
    for (const c of kids) addOwnTopic(c, tmp, depth + 1);
    addRefChildren(tmp, depth + 1, color, krefs, false, numberedMap);
    for (const w of klinks) addLink(w, tmp, depth + 1, color);
  };
  for (const t of ownChildren.get(null) ?? []) addOwnTopic(t, rootTmp, 1);

  // ---- 3) 收集箱（未分类文件） ----
  const inboxRefs = ownRefsByTopic.get(null) ?? [];
  const inboxLinks = ownLinksByTopic.get(null) ?? [];
  if (inboxRefs.length || inboxLinks.length) {
    const inboxKey = 'inbox';
    const inboxColor = meta.colors[inboxKey] ?? '#f59e0b';
    const inboxTmp: TmpNode = {
      key: inboxKey,
      depth: 1,
      children: [],
      y: 0,
      node: {
        id: inboxKey,
        type: 'canvas',
        position: { x: 0, y: 0 },
        sourcePosition: Position.Right,
        targetPosition: Position.Left,
        data: {
          nodeKey: inboxKey,
          kind: 'inbox',
          label: '收集箱',
          sublabel: meta.notes[inboxKey] ?? `${inboxRefs.length + inboxLinks.length} 个未分类`,
          color: inboxColor,
          badge: '待分类',
        },
      },
    };
    link(rootTmp, inboxTmp);
    addRefChildren(inboxTmp, 2, inboxColor, inboxRefs, false, null);
    for (const w of inboxLinks) addLink(w, inboxTmp, 2, inboxColor);
  }

  // ---- 4) 自动树形布局：叶子按顺序纵向排开，父节点居中 ----
  let cursorY = 0;
  const layout = (t: TmpNode): void => {
    const x = t.depth * GAP_X;
    (t as TmpNode & { _x: number })._x = x;
    if (t.children.length === 0) {
      t.y = cursorY;
      cursorY += GAP_Y;
      return;
    }
    for (const c of t.children) layout(c);
    const first = t.children[0];
    const last = t.children[t.children.length - 1];
    t.y = (first.y + last.y) / 2;
  };
  layout(rootTmp);

  // ---- 5) 应用手动位置覆盖，输出 React Flow 节点 ----
  const nodes: CanvasFlowNode[] = [];
  const positions: Record<string, { x: number; y: number }> = {};
  for (const t of tmpMap.values()) {
    const autoX = (t as TmpNode & { _x?: number })._x ?? t.depth * GAP_X;
    const override = meta.positions[t.key];
    const x = override?.x ?? autoX;
    const y = override?.y ?? t.y;
    positions[t.key] = { x, y };
    nodes.push({ ...t.node, position: { x, y } });
  }

  // 节点按树的先序重排（结果更稳定）
  const ordered: CanvasFlowNode[] = [];
  const walk = (t: TmpNode) => {
    ordered.push({ ...t.node, position: positions[t.key] });
    for (const c of t.children) walk(c);
  };
  walk(rootTmp);
  return { nodes: ordered, edges, positions, groupKeys: [...groupKeys] };
}

// ------------------------------------------------------------
// 画布组件
// ------------------------------------------------------------

export default function CanvasView({
  project,
  initialNodeKey,
}: {
  project: ProjectView;
  initialNodeKey?: string | null;
}) {
  const { rev, bump, theme, navigate } = useApp();
  const { message, modal } = App.useApp();
  const { ctxState, show: showCtxMenu, hide: hideCtxMenu } = useContextMenu();

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  /** 左侧目录：默认展开，可收起，收起后仅在画布左上角保留一个小按钮；展开时悬浮在画布之上 */
  const [outlineCollapsed, setOutlineCollapsed] = useState<boolean>(() => {
    try {
      return getLocalState('canvas_outline_collapsed') === '1';
    } catch {
      return false;
    }
  });
  const toggleOutline = useCallback(() => {
    setOutlineCollapsed((v) => {
      const next = !v;
      try {
        setLocalState('canvas_outline_collapsed', next ? '1' : '0');
      } catch {
        /* ignore */
      }
      return next;
    });
  }, []);
  /** 右侧节点详情：选中节点时自动以悬浮面板打开，可关闭；不再常驻挤占画布 */
  const [propsOpen, setPropsOpen] = useState(false);
  useEffect(() => {
    if (selectedKey) setPropsOpen(true);
  }, [selectedKey]);
  const [outlineQ, setOutlineQ] = useState('');
  const [onlyTodoFiles, setOnlyTodoFiles] = useState(false);
  /** 画布视图：思维导图（ReactFlow） / 缩略图卡片墙 */
  const [viewMode, setViewModeState] = useState<'mind' | 'thumb'>(() => {
    try {
      const v = getLocalState('canvas_view_mode');
      if (v === 'thumb') return 'thumb';
    } catch {
      /* ignore */
    }
    return 'mind';
  });
  const [thumbQ, setThumbQ] = useState('');
  const setViewMode = (m: 'mind' | 'thumb') => {
    setViewModeState(m);
    try {
      setLocalState('canvas_view_mode', m);
    } catch {
      /* ignore */
    }
  };
  const [groupMode, setGroupModeState] = useState<CanvasGroupMode>(() => {
    try {
      const v = getLocalState('canvas_group_mode');
      if (v === 'expanded' || v === 'flat' || v === 'list') return v;
    } catch {
      /* ignore */
    }
    return 'list';
  });
  const [rf, setRf] = useState<ReactFlowInstance<CanvasFlowNode, Edge> | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

  const data = useMemo<CanvasData>(() => loadCanvasData(project.id), [project.id, rev]);

  // 大纲搜索：在主题名称、文件名 / 路径、节点备注里找；匹配的节点在画布上高亮，其余变淡
  const hasQuery = outlineQ.trim().length > 0;
  const matchKeys = useMemo<Set<string>>(() => {
    const s = outlineQ.trim().toLowerCase();
    const keys = new Set<string>();
    if (!s) return keys;
    const hitText = (t: string | null | undefined) => !!t && t.toLowerCase().includes(s);
    for (const t of data.topics) {
      const key = `topic:${t.id}`;
      if (hitText(t.name) || hitText(data.meta.notes[key])) keys.add(key);
    }
    for (const r of data.refs) {
      const key = `ref:${r.id}`;
      if (hitText(r.name) || hitText(r.path) || hitText(data.meta.notes[key])) keys.add(key);
    }
    for (const w of data.links) {
      const key = `link:${w.id}`;
      if (hitText(w.title) || hitText(w.url) || hitText(data.meta.notes[key])) keys.add(key);
    }
    for (const t of data.inheritedTopics) {
      const key = `shared:topic:${t.id}`;
      if (hitText(t.name) || hitText(data.meta.notes[key])) keys.add(key);
    }
    for (const r of data.inheritedRefs) {
      const key = `shared:ref:${r.id}`;
      if (hitText(r.name) || hitText(r.path) || hitText(data.meta.notes[key])) keys.add(key);
    }
    if (hitText(data.meta.notes['project']) || hitText(project.name)) keys.add('project');
    if (hitText(data.meta.notes['inbox'])) keys.add('inbox');
    return keys;
  }, [outlineQ, data, project.name]);

  // 分组模式：list 按类型收成列表（默认收起）· expanded 按类型分组但展开 · flat 平铺全部文件
  const built = useMemo<BuiltCanvas>(
    () => buildCanvas(project, data, { groupMode, expandAll: hasQuery || onlyTodoFiles }),
    [project, data, groupMode, hasQuery, onlyTodoFiles],
  );
  const positionsRef = useRef(built.positions);
  positionsRef.current = built.positions;

  const setGroupMode = (m: CanvasGroupMode) => {
    setGroupModeState(m);
    try {
      setLocalState('canvas_group_mode', m);
    } catch {
      /* ignore */
    }
    if (m === 'list') {
      try {
        const keys = built.groupKeys.length
          ? built.groupKeys
          : buildCanvas(project, data, { groupMode: 'list', expandAll: false }).groupKeys;
        setCanvasCollapsedBatch(project.id, keys, true);
      } catch {
        /* ignore */
      }
    }
    bump();
  };

  const toggleGroup = (key: string, collapsed: boolean) => {
    if (groupMode === 'expanded') {
      // 从「展开全部」切到分组折叠模式：其他分组保持展开，只收起 / 展开当前这一组
      const keys = built.groupKeys.length
        ? built.groupKeys
        : buildCanvas(project, data, { groupMode: 'list', expandAll: false }).groupKeys;
      for (const k of keys) setCanvasCollapsed(project.id, k, k === key ? collapsed : false);
      setGroupModeState('list');
      try {
        setLocalState('canvas_group_mode', 'list');
      } catch {
        /* ignore */
      }
      bump();
      return;
    }
    setCanvasCollapsed(project.id, key, collapsed);
    bump();
  };

  const flowNodes = useMemo(
    () =>
      built.nodes.map((n) => {
        const isFileNode = n.data.kind === 'file' || n.data.kind === 'sharedFile';
        const isGroup = n.data.kind === 'group';
        const needOk = !onlyTodoFiles || (isFileNode && (n.data.openTodos ?? 0) > 0);
        // 大纲搜索时分组标题不把它变淡（它的子文件会高亮）
        const dimmed = (hasQuery && !isGroup && !matchKeys.has(n.id)) || (onlyTodoFiles && !needOk);
        const hit = (hasQuery && matchKeys.has(n.id)) || (onlyTodoFiles && needOk && isFileNode);
        return {
          ...n,
          selected: n.id === selectedKey,
          data: { ...n.data, dimmed, hit },
        };
      }),
    [built, selectedKey, hasQuery, matchKeys, onlyTodoFiles],
  );

  useEffect(() => {
    setNodes(flowNodes);
  }, [flowNodes, setNodes]);

  useEffect(() => {
    setEdges(built.edges);
  }, [built.edges, setEdges]);

  useEffect(() => {
    if (selectedKey && !built.nodes.some((n) => n.id === selectedKey)) {
      setSelectedKey(null);
    }
  }, [built, selectedKey]);

  const sel = useMemo(() => built.nodes.find((n) => n.id === selectedKey)?.data ?? null, [built, selectedKey]);
  const selTopic = useMemo(
    () => (sel && sel.kind === 'topic' && sel.topicId ? data.topics.find((t) => t.id === sel.topicId) ?? null : null),
    [sel, data.topics],
  );
  const selRef = useMemo(
    () => (sel && sel.kind === 'file' && sel.refId ? data.refs.find((r) => r.id === sel.refId) ?? null : null),
    [sel, data.refs],
  );
  const selLink = useMemo(
    () => (sel && sel.kind === 'link' && sel.webLinkId ? data.links.find((w) => w.id === sel.webLinkId) ?? null : null),
    [sel, data.links],
  );
  const selectedTopicId = sel && sel.kind === 'topic' && sel.topicId ? sel.topicId : null;

  const fileTodos = useMemo(
    () => (selRef ? listFileTodos(project.id, selRef.id) : []),
    [selRef, project.id, rev],
  );
  const selRefSiblings = useMemo(
    () => (selRef ? data.refs.filter((r) => (r.topic_id ?? null) === (selRef.topic_id ?? null)) : []),
    [selRef, data.refs],
  );
  const selRefIndex = selRef ? selRefSiblings.findIndex((r) => r.id === selRef.id) : -1;

  const moveRef = (ref: FileRef, dir: -1 | 1) => {
    const siblings = data.refs.filter((r) => (r.topic_id ?? null) === (ref.topic_id ?? null));
    const idx = siblings.findIndex((r) => r.id === ref.id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= siblings.length) return;
    const ids = siblings.map((r) => r.id);
    const a = ids[idx];
    ids[idx] = ids[swap];
    ids[swap] = a;
    reorderFileRefs(ids);
    // 清掉这一批文件之前的拖拽位置，否则视觉顺序不会跟着变
    clearCanvasPositionsFor(project.id, ids.map((id) => `ref:${id}`));
    bump();
  };

  const selGroupItems = useMemo(() => {
    if (!sel || sel.kind !== 'group' || !sel.parentKey) return [];
    let pool: FileRef[] = [];
    if (sel.parentKey === 'inbox') {
      pool = data.refs.filter((r) => !r.topic_id || !data.topics.some((t) => t.id === r.topic_id));
    } else if (sel.parentKey.startsWith('topic:')) {
      const tid = sel.parentKey.slice('topic:'.length);
      pool = data.refs.filter((r) => r.topic_id === tid);
    } else if (sel.parentKey.startsWith('shared:topic:')) {
      const tid = sel.parentKey.slice('shared:topic:'.length);
      pool = data.inheritedRefs.filter((r) => r.topic_id === tid);
    }
    return pool.filter((r) => fileCategory(r.name).key === sel.catKey);
  }, [sel, data]);

  // ---- 右侧属性面板的本地草稿 ----
  const [topicName, setTopicName] = useState('');
  const [nodeNote, setNodeNote] = useState('');
  const [exists, setExists] = useState<boolean | null>(null);
  const [linkTitleDraft, setLinkTitleDraft] = useState('');
  const [linkUrlDraft, setLinkUrlDraft] = useState('');
  useEffect(() => {
    setExists(null);
    if (!sel) {
      setTopicName('');
      setNodeNote('');
      setLinkTitleDraft('');
      setLinkUrlDraft('');
      return;
    }
    const ownTopic = !sel.shared && sel.kind === 'topic' && sel.topicId
      ? data.topics.find((t) => t.id === sel.topicId)
      : null;
    setTopicName(ownTopic?.name ?? '');
    setNodeNote(sel.shared ? '' : data.meta.notes[sel.nodeKey] ?? '');
    const ownLink = sel.kind === 'link' && sel.webLinkId ? data.links.find((w) => w.id === sel.webLinkId) : null;
    setLinkTitleDraft(ownLink?.title ?? '');
    setLinkUrlDraft(ownLink?.url ?? '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel?.nodeKey, rev]);

  const selectAndFocus = useCallback(
    (key: string) => {
      setSelectedKey(key);
      setPropsOpen(true);
      const pos = positionsRef.current[key];
      if (pos && rf) {
        void rf.setCenter(pos.x + 105, pos.y + 28, { zoom: 1, duration: 300 });
      }
    },
    [rf],
  );

  // 从全局搜索 / 资料列表跳转过来时，自动定位到指定节点
  const initialFocusedRef = useRef(false);
  useEffect(() => {
    if (initialFocusedRef.current || !initialNodeKey || !rf) return;
    if (built.nodes.some((n) => n.id === initialNodeKey)) {
      initialFocusedRef.current = true;
      const timer = setTimeout(() => selectAndFocus(initialNodeKey), 80);
      return () => clearTimeout(timer);
    }
    // 目标文件在「按类型收成列表」的分组里、还没展开时：自动展开所在分组再定位
    if (initialNodeKey.startsWith('ref:') && groupMode === 'list') {
      const refId = initialNodeKey.slice(4);
      const r = data.refs.find((x) => x.id === refId);
      if (r) {
        const topicId = r.topic_id && data.topics.some((t) => t.id === r.topic_id) ? r.topic_id : null;
        const parentKey = topicId ? `topic:${topicId}` : 'inbox';
        const gKey = `group:${parentKey}:${fileCategory(r.name).key}`;
        if (data.meta.collapsed[gKey] !== false) {
          setCanvasCollapsed(project.id, gKey, false);
          bump();
        }
      }
    }
  }, [initialNodeKey, rf, built.nodes, selectAndFocus, groupMode, data, project.id, bump]);

  // ---- 弹窗状态 ----
  const [prompt, setPrompt] = useState<{
    open: boolean;
    mode: 'newTopic' | 'childTopic' | 'renameTopic' | 'fileTodo' | 'note';
    title: string;
    defaultValue: string;
    parentId?: string | null;
    topicId?: string;
    refId?: string;
    nodeKey?: string;
  }>({ open: false, mode: 'newTopic', title: '', defaultValue: '' });

  const openFileTodoPrompt = (ref: FileRef) => {
    setPrompt({ open: true, mode: 'fileTodo', title: `给「${ref.name}」记一件待办`, defaultValue: '', refId: ref.id });
  };

  // 快捷键：T = 给选中的文件记待办；Shift+T = 只看要做的文件
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      // 有弹窗打开时不触发画布快捷键（避免在确认框 / 弹窗里误开待办输入框）
      const modalOpen = Array.from(document.querySelectorAll('.ant-modal-wrap')).some((el) => {
        const w = el as HTMLElement;
        return w.style.display !== 'none' && w.offsetParent !== null;
      });
      if (modalOpen) return;
      if (e.key !== 't' && e.key !== 'T') return;
      if (e.shiftKey) {
        e.preventDefault();
        setOnlyTodoFiles((v) => !v);
        return;
      }
      if (selRef) {
        e.preventDefault();
        openFileTodoPrompt(selRef);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selRef]);

  const openNewTopic = (parentId: string | null) => {
    setPrompt({
      open: true,
      mode: parentId === null ? 'newTopic' : 'childTopic',
      title: parentId === null ? '新建主题' : '新建子主题',
      defaultValue: '',
      parentId,
    });
  };

  const openRenameTopic = (t: Topic) => {
    setPrompt({ open: true, mode: 'renameTopic', title: '重命名主题', defaultValue: t.name, topicId: t.id });
  };

  const onPromptOk = (value: string) => {
    if (prompt.mode === 'newTopic') {
      createTopic(project.id, null, value);
    } else if (prompt.mode === 'childTopic') {
      createTopic(project.id, prompt.parentId ?? null, value);
    } else if (prompt.mode === 'renameTopic' && prompt.topicId) {
      renameTopic(prompt.topicId, value);
    } else if (prompt.mode === 'fileTodo' && prompt.refId) {
      createFileTodo(project.id, prompt.refId, value);
      message.success('文件待办已添加');
    } else if (prompt.mode === 'note' && prompt.nodeKey) {
      setCanvasNote(project.id, prompt.nodeKey, value);
      message.success('备注已保存');
    }
    setPrompt((p) => ({ ...p, open: false }));
    bump();
  };

  // ---- 文件引用 ----
  const [manual, setManual] = useState<{ open: boolean; topicId: string | null }>({ open: false, topicId: null });
  const [manualPath, setManualPath] = useState('');
  const [manualName, setManualName] = useState('');

  // ---- 网址引用 ----
  const [linkModal, setLinkModal] = useState<{ open: boolean; topicId: string | null }>({ open: false, topicId: null });
  const [linkTitle, setLinkTitle] = useState('');
  const [linkUrl, setLinkUrl] = useState('');

  const openLinkModal = (topicId: string | null) => {
    setLinkTitle('');
    setLinkUrl('');
    setLinkModal({ open: true, topicId });
  };

  const createLink = () => {
    let u = linkUrl.trim();
    if (!u) {
      message.warning('请填写网址');
      return;
    }
    if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
    createWebLink(project.id, linkModal.topicId, u, linkTitle.trim(), null);
    setLinkModal({ open: false, topicId: null });
    bump();
    message.success('网址引用已添加');
  };

  const addFilesTo = async (topicId: string | null, kind: 'files' | 'folders') => {
    if (!desktop.isElectron) {
      setManualPath('');
      setManualName('');
      setManual({ open: true, topicId });
      return;
    }
    const res = await pickAndAddRefs(project.id, topicId, kind);
    if (res.canceled) return;
    if (res.added) {
      message.success(
        `已关联 ${res.added} 项${topicId === null ? '到收集箱' : ''}${res.skipped ? `（跳过重复 ${res.skipped} 项）` : ''}`,
      );
    } else if (res.skipped) {
      message.info('所选文件都已在本项目中');
    }
    bump();
    // 新加的文件在后台补建全文索引
    if (res.added && desktop.isElectron) {
      void indexProjectFiles(project.id)
        .then((s) => {
          if (s.indexed > 0) bump();
        })
        .catch(() => {
          /* ignore */
        });
    }
  };

  const onManualOk = () => {
    const p = manualPath.trim();
    if (!p) return;
    const name = manualName.trim() || baseName(p);
    addFileRef(project.id, manual.topicId, { path: p, name, is_dir: 0, size: 0, modified: null });
    setManual((m) => ({ ...m, open: false }));
    message.success('文件引用已添加');
    bump();
  };

  const refreshRefInfo = async (ref: FileRef) => {
    if (!desktop.isElectron) {
      message.info('浏览器模式下无法检查本地文件');
      return;
    }
    const [r] = await desktop.statPaths([ref.path]);
    if (!r) return;
    setExists(r.exists);
    if (!r.exists) {
      message.warning('文件已不在原路径（PDF 移动或改名后，需要重新定位）');
      return;
    }
    const changed =
      r.size !== ref.size ||
      (r.modified ?? null) !== (ref.modified ?? null);
    if (changed) {
      updateFileRef(ref.id, {
        size: r.size,
        modified: r.modified,
        fingerprint: fingerprintOf(r.name, r.size, r.modified),
      });
      message.success('文件信息已更新');
      bump();
    } else {
      message.success('文件存在，信息一致');
    }
  };

  const relinkRef = async (ref: FileRef) => {
    if (!desktop.isElectron) {
      message.info('浏览器模式无法选择本地文件');
      return;
    }
    const picked = await desktop.pickFiles();
    if (!picked.length) return;
    applyRelink(ref, picked[0]);
    setExists(true);
    message.success('已重新关联到：' + picked[0].path);
    bump();
  };

  const openPath = async (p: string | undefined) => {
    if (!p) return;
    if (!desktop.isElectron) {
      message.info('浏览器模式不支持打开本地文件');
      return;
    }
    const r = await desktop.openPath(p);
    if (!r.ok) message.warning('无法打开：' + (r.error ?? '路径不存在'));
  };

  const openRefFile = async (ref: FileRef) => {
    if (!desktop.isElectron) {
      message.info('浏览器模式不支持打开本地文件');
      return;
    }
    const resolved = await resolveFileRefPath(ref);
    if (!resolved.ok || !resolved.path) {
      message.warning(resolved.error || '无法获取文件');
      return;
    }
    const r = await desktop.openPath(resolved.path);
    if (!r.ok) message.warning('无法打开：' + (r.error ?? '路径不存在'));
  };

  const openUrl = async (url: string | undefined) => {
    if (!url) return;
    const r = await desktop.openExternal(url);
    if (!r.ok) message.warning(r.error ?? '无法打开链接');
  };

  const revealPath = async (p: string | undefined) => {
    if (!p || !desktop.isElectron) return;
    await desktop.showItemInFolder(p);
  };

  // ---- 删除 / 布局 ----
  const confirmDeleteTopic = (t: Topic) => {
    modal.confirm({
      title: '删除主题',
      content: '主题下的子主题和文件引用会移动到上一级（文件本身不会受到影响）。删除后可在「回收站」恢复。',
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        deleteTopic(t.id);
        setSelectedKey(null);
        bump();
        message.success('主题已删除');
      },
    });
  };

  const confirmDeleteRef = (r: FileRef) => {
    const isDir = !!r.is_dir;
    modal.confirm({
      title: isDir ? '移除文件夹引用' : '移除文件引用',
      content: isDir
        ? '只是从画布上移除这条文件夹引用，电脑上的文件夹不会被删除。可在「回收站」恢复。'
        : '只是从画布上移除这条引用，电脑上的文件不会被删除。可在「回收站」恢复。',
      okText: '移除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: () => {
        deleteFileRef(r.id);
        setSelectedKey(null);
        bump();
        message.success('引用已移除');
      },
    });
  };

  const resetLayout = () => {
    resetCanvasPositions(project.id);
    bump();
    message.success('已重置为自动布局');
    setTimeout(() => void rf?.fitView({ padding: 0.25, duration: 300 }), 80);
  };

  // ---- 画布节点右键菜单 ----
  const copyText = (text: string, ok: string) => {
    try {
      void navigator.clipboard
        .writeText(text)
        .then(() => message.success(ok))
        .catch(() => message.warning('复制失败，请检查剪贴板权限'));
    } catch {
      message.warning('复制失败，请检查剪贴板权限');
    }
  };

  const topicPathOf = (topicId: string | undefined): string => {
    if (!topicId) return project.name;
    const parts: string[] = [];
    const seen = new Set<string>();
    let cur = data.topics.find((t) => t.id === topicId);
    while (cur && !seen.has(cur.id)) {
      seen.add(cur.id);
      parts.unshift(cur.name);
      const pid: string | null = cur.parent_id;
      cur = pid ? data.topics.find((t) => t.id === pid) : undefined;
    }
    return [project.name, ...parts].join(' / ');
  };

  const openNotePrompt = (nodeKey: string) => {
    const existing = data.meta.notes[nodeKey] ?? '';
    setPrompt({
      open: true,
      mode: 'note',
      title: existing ? '编辑备注' : '添加备注',
      defaultValue: existing,
      nodeKey,
    });
  };

  const focusNode = (nodeId: string) => {
    setSelectedKey(nodeId);
    setPropsOpen(true);
    void rf?.fitView({ nodes: [{ id: nodeId }], padding: 0.4, duration: 300, maxZoom: 1.2 });
  };

  const collectTopicIds = (rootId: string): Set<string> => {
    const ids = new Set<string>([rootId]);
    let changed = true;
    while (changed) {
      changed = false;
      for (const t of data.topics) {
        if (t.parent_id && ids.has(t.parent_id) && !ids.has(t.id)) {
          ids.add(t.id);
          changed = true;
        }
      }
    }
    return ids;
  };

  /** 某主题（含子孙主题）下所有分组节点的 key（group:topic:xxx:cat 形式） */
  const topicGroupKeys = (topicId: string): string[] => {
    const ids = collectTopicIds(topicId);
    return built.nodes
      .filter((n) => {
        if (n.data.kind !== 'group' || !n.data.parentKey) return false;
        if (!n.data.parentKey.startsWith('topic:')) return false;
        return ids.has(n.data.parentKey.slice('topic:'.length));
      })
      .map((n) => n.data.nodeKey);
  };

  const flattenTopics = (): Array<{ topic: Topic; depth: number }> => {
    const ids = new Set(data.topics.map((t) => t.id));
    const byParent = new Map<string | null, Topic[]>();
    for (const t of data.topics) {
      const pid = t.parent_id && ids.has(t.parent_id) ? t.parent_id : null;
      const arr = byParent.get(pid) ?? [];
      arr.push(t);
      byParent.set(pid, arr);
    }
    const out: Array<{ topic: Topic; depth: number }> = [];
    const walk = (pid: string | null, depth: number) => {
      for (const t of byParent.get(pid) ?? []) {
        out.push({ topic: t, depth });
        walk(t.id, depth + 1);
      }
    };
    walk(null, 0);
    return out;
  };

  const topicPickItems = (prefix: string): CtxMenuItems => [
    ...flattenTopics().map(({ topic, depth }) => ({
      key: `${prefix}${topic.id}`,
      label: `${'\u3000'.repeat(depth)}${topic.name}`,
    })),
    { type: 'divider' as const },
    { key: `${prefix}inbox`, label: '收集箱（未分类）' },
  ];

  const colorMenuItems = (nodeKey: string): CtxMenuItems => {
    const cur = data.meta.colors[nodeKey];
    return [
      ...MENU_COLORS.map((c) => ({
        key: `color:${c.value}`,
        label: (
          <span className="ctx-color-item">
            <i className="ctx-color-dot" style={{ background: c.value }} />
            <span>{c.label}</span>
            {cur === c.value ? <span className="ctx-color-check">当前</span> : null}
          </span>
        ),
      })),
      { type: 'divider' as const },
      { key: 'color:clear', label: '清除颜色' },
    ];
  };

  /** 某个「类型分组」节点下的全部文件引用（与 addRefChildren 的分组规则保持一致） */
  const groupRefs = (d: CanvasNodeData): FileRef[] => {
    const catKey = d.catKey;
    if (!catKey || !d.parentKey) return [];
    if (d.parentKey === 'inbox') {
      const topicIds = new Set(data.topics.map((t) => t.id));
      return data.refs.filter(
        (r) => (!r.topic_id || !topicIds.has(r.topic_id)) && fileCategory(r.name).key === catKey,
      );
    }
    if (d.parentKey.startsWith('topic:')) {
      const tid = d.parentKey.slice('topic:'.length);
      return data.refs.filter((r) => r.topic_id === tid && fileCategory(r.name).key === catKey);
    }
    // shared:* 等只读节点不给编辑
    return [];
  };

  const buildNodeMenuItems = (d: CanvasNodeData): CtxMenuItems => {
    const items: CtxMenuItems = [{ key: 'focus', label: '聚焦此节点', icon: <AimOutlined /> }];

    if (d.kind === 'project') {
      items.push({ type: 'divider' }, { key: 'copyName', label: '复制名称', icon: <CopyOutlined /> });
      return items;
    }

    if (d.kind === 'topic') {
      const topic = data.topics.find((t) => t.id === d.topicId);
      if (!topic) return items;
      items.push(
        { type: 'divider' },
        { key: 'rename', label: <span>重命名<span className="ctx-kbd">F2</span></span>, icon: <EditOutlined /> },
        { key: 'note', label: data.meta.notes[d.nodeKey] ? '编辑备注' : '添加备注', icon: <FileTextOutlined /> },
        { key: 'color', label: '颜色', icon: <BgColorsOutlined />, children: colorMenuItems(d.nodeKey) },
        { key: 'expandChildren', label: '展开全部子节点', icon: <DownOutlined /> },
        { key: 'collapseChildren', label: '收起全部子节点', icon: <UpOutlined /> },
        { type: 'divider' },
        { key: 'newSubtopic', label: '新建子主题', icon: <PlusOutlined /> },
        { key: 'addFiles', label: '添加文件到该主题', icon: <FileAddOutlined /> },
        { key: 'addLink', label: '添加网址', icon: <LinkOutlined /> },
        { type: 'divider' },
        { key: 'copyName', label: '复制名称', icon: <CopyOutlined /> },
        { key: 'copyPath', label: '复制路径', icon: <CopyOutlined /> },
        { type: 'divider' },
        { key: 'delete', label: '删除主题', danger: true, icon: <DeleteOutlined /> },
      );
      return items;
    }

    if (d.kind === 'file') {
      const ref = data.refs.find((r) => r.id === d.refId);
      if (!ref) return items;
      items.push(
        { type: 'divider' },
        { key: 'openFile', label: ref.is_dir ? '打开文件夹' : '打开文件', icon: <RightOutlined /> },
        {
          key: 'note',
          label: data.meta.notes[d.nodeKey] ? '查看/编辑备注' : '添加备注',
          icon: <FileTextOutlined />,
        },
        { key: 'color', label: '颜色', icon: <BgColorsOutlined />, children: colorMenuItems(d.nodeKey) },
        { type: 'divider' },
        { key: 'move', label: '移动到', icon: <SwapOutlined />, children: topicPickItems('move:') },
      );
      if (ref.topic_id) {
        items.push({ key: 'unlink', label: '取消关联', icon: <DisconnectOutlined /> });
      }
      items.push(
        { key: 'addTo', label: '添加到主题', icon: <ApartmentOutlined />, children: topicPickItems('addTo:') },
        ...(ref.is_dir ? [] : [{ key: 'fileTodo', label: '按待办', icon: <CheckSquareOutlined /> }]),
        { key: 'viewTodos', label: '查看待办', icon: <OrderedListOutlined /> },
        { type: 'divider' },
        { key: 'copyName', label: '复制名称', icon: <CopyOutlined /> },
        { key: 'copyPath', label: '复制路径', icon: <CopyOutlined /> },
        { type: 'divider' },
        { key: 'delete', label: ref.is_dir ? '删除文件夹' : '删除文件', danger: true, icon: <DeleteOutlined /> },
      );
      return items;
    }

    if (d.kind === 'group') {
      items.push(
        { type: 'divider' },
        {
          key: 'toggleGroup',
          label: d.collapsed ? '展开' : '收起',
          icon: d.collapsed ? <DownOutlined /> : <UpOutlined />,
        },
        { key: 'expandAll', label: '全部展开', icon: <DownOutlined /> },
        { key: 'collapseAll', label: '全部收起', icon: <UpOutlined /> },
        { key: 'color', label: '颜色', icon: <BgColorsOutlined />, children: colorMenuItems(d.nodeKey) },
        { type: 'divider' },
        { key: 'copyName', label: '复制名称', icon: <CopyOutlined /> },
      );
      // 只读的公共分组（shared:*）不提供编辑操作
      if (d.parentKey && !d.parentKey.startsWith('shared:')) {
        const refsInGroup = groupRefs(d);
        if (refsInGroup.length > 0) {
          items.push({ type: 'divider' });
          if (d.parentKey.startsWith('topic:')) {
            items.push({ key: 'unlinkGroup', label: '取消关联', icon: <DisconnectOutlined /> });
          }
          items.push({ key: 'deleteGroup', label: '删除这组文件', danger: true, icon: <DeleteOutlined /> });
        }
      }
      return items;
    }

    if (d.kind === 'inbox') {
      items.push(
        { type: 'divider' },
        { key: 'inboxAddFiles', label: '添加文件到收集箱', icon: <FileAddOutlined /> },
        { type: 'divider' },
        { key: 'copyName', label: '复制名称', icon: <CopyOutlined /> },
      );
      return items;
    }

    if (d.kind === 'link') {
      items.push(
        { type: 'divider' },
        { key: 'openUrl', label: '打开网址', icon: <LinkOutlined /> },
        { key: 'copyUrl', label: '复制网址', icon: <CopyOutlined /> },
        { key: 'copyName', label: '复制名称', icon: <CopyOutlined /> },
      );
      return items;
    }

    // 只读共享节点：sharedTopic / sharedFile
    items.push({ type: 'divider' }, { key: 'copyName', label: '复制名称', icon: <CopyOutlined /> });
    return items;
  };

  const applyGroupsCollapsed = (keys: string[], collapsed: boolean) => {
    if (!keys.length) {
      message.info('该范围下没有可展开 / 收起的文件分组');
      return;
    }
    if (groupMode === 'expanded') {
      // 展开全部模式下分组被强制展开，先切回「按类型分组」再应用折叠状态
      setGroupModeState('list');
      try {
        setLocalState('canvas_group_mode', 'list');
      } catch {
        /* ignore */
      }
    }
    setCanvasCollapsedBatch(project.id, keys, collapsed);
    bump();
  };

  const handleNodeMenu = (key: string, d: CanvasNodeData) => {
    const topic = d.topicId ? data.topics.find((t) => t.id === d.topicId) : undefined;
    const ref = d.refId ? data.refs.find((r) => r.id === d.refId) : undefined;

    if (key === 'focus') {
      focusNode(d.nodeKey);
      return;
    }
    if (key === 'color') return;
    if (key.startsWith('color:')) {
      const v = key.slice('color:'.length);
      setCanvasColor(project.id, d.nodeKey, v === 'clear' ? null : v);
      bump();
      return;
    }
    if (key === 'copyName') {
      copyText(d.label, '已复制名称');
      return;
    }
    if (key === 'copyPath') {
      if (d.kind === 'topic') copyText(topicPathOf(d.topicId), '已复制主题路径');
      else copyText(d.path ?? d.label, '已复制路径');
      return;
    }
    if (key === 'rename') {
      if (topic) openRenameTopic(topic);
      return;
    }
    if (key === 'note') {
      openNotePrompt(d.nodeKey);
      return;
    }
    if (key === 'expandChildren') {
      if (topic) applyGroupsCollapsed(topicGroupKeys(topic.id), false);
      return;
    }
    if (key === 'collapseChildren') {
      if (topic) applyGroupsCollapsed(topicGroupKeys(topic.id), true);
      return;
    }
    if (key === 'newSubtopic') {
      if (topic) openNewTopic(topic.id);
      return;
    }
    if (key === 'addFiles') {
      if (topic) void addFilesTo(topic.id, 'files');
      return;
    }
    if (key === 'addLink') {
      if (topic) openLinkModal(topic.id);
      return;
    }
    if (key === 'delete') {
      if (d.kind === 'topic' && topic) confirmDeleteTopic(topic);
      else if (d.kind === 'file' && ref) confirmDeleteRef(ref);
      return;
    }
    if (key === 'openFile') {
      if (ref) void openRefFile(ref);
      return;
    }
    if (key === 'unlink') {
      if (!ref) return;
      updateFileRef(ref.id, { topic_id: null });
      bump();
      message.success('已取消关联，文件已移入收集箱');
      return;
    }
    if (key.startsWith('move:') || key.startsWith('addTo:')) {
      if (!ref) return;
      const prefix = key.startsWith('move:') ? 'move:' : 'addTo:';
      const raw = key.slice(prefix.length);
      const target = raw === 'inbox' ? null : raw;
      updateFileRef(ref.id, { topic_id: target });
      bump();
      message.success(target ? '已移动到主题' : '已移动到收集箱');
      return;
    }
    if (key === 'fileTodo') {
      if (ref) openFileTodoPrompt(ref);
      return;
    }
    if (key === 'viewTodos') {
      navigate('/todos');
      return;
    }
    if (key === 'unlinkGroup' || key === 'deleteGroup') {
      if (d.kind !== 'group' || !d.parentKey || d.parentKey.startsWith('shared:')) return;
      const refsInGroup = groupRefs(d);
      if (!refsInGroup.length) return;
      const n = refsInGroup.length;
      if (key === 'unlinkGroup') {
        for (const r of refsInGroup) updateFileRef(r.id, { topic_id: null });
        bump();
        message.success(`已取消关联 ${n} 个文件，可在收集箱中看到`);
        return;
      }
      modal.confirm({
        title: '删除这组文件',
        content: `将移除该组（${d.label}）下的 ${n} 个文件引用，电脑上的文件不会被删除。删除后可在回收站恢复。`,
        okText: '删除',
        okButtonProps: { danger: true },
        cancelText: '取消',
        onOk: () => {
          for (const r of refsInGroup) deleteFileRef(r.id);
          setSelectedKey(null);
          bump();
          message.success(`已删除 ${n} 个文件引用`);
        },
      });
      return;
    }
    if (key === 'toggleGroup') {
      toggleGroup(d.nodeKey, !(d.collapsed ?? false));
      return;
    }
    if (key === 'expandAll' || key === 'collapseAll') {
      let keys: string[] = [];
      if (d.parentKey && d.parentKey.startsWith('topic:')) {
        keys = topicGroupKeys(d.parentKey.slice('topic:'.length));
      } else if (d.parentKey) {
        keys = built.nodes
          .filter((n) => n.data.kind === 'group' && n.data.parentKey === d.parentKey)
          .map((n) => n.data.nodeKey);
      }
      applyGroupsCollapsed(keys, key === 'collapseAll');
      return;
    }
    if (key === 'inboxAddFiles') {
      void addFilesTo(null, 'files');
      return;
    }
    if (key === 'openUrl') {
      void openUrl(d.url);
      return;
    }
    if (key === 'copyUrl') {
      copyText(d.url ?? d.label, '已复制网址');
      return;
    }
  };

  // ---- 缩略图视图数据 ----
  const thumbNodes = useMemo(() => {
    const q = thumbQ.trim().toLowerCase();
    if (!q) return built.nodes;
    return built.nodes.filter((n) => n.data.label.toLowerCase().includes(q));
  }, [built.nodes, thumbQ]);

  const thumbDepth = useMemo(() => {
    const parentOf = new Map<string, string>();
    const topicIds = new Set(data.topics.map((t) => t.id));
    parentOf.set('project', '');
    for (const t of data.topics) {
      parentOf.set(
        `topic:${t.id}`,
        t.parent_id && topicIds.has(t.parent_id) ? `topic:${t.parent_id}` : 'project',
      );
    }
    for (const r of data.refs) {
      parentOf.set(`ref:${r.id}`, r.topic_id && topicIds.has(r.topic_id) ? `topic:${r.topic_id}` : 'inbox');
    }
    for (const w of data.links) {
      parentOf.set(`link:${w.id}`, w.topic_id && topicIds.has(w.topic_id) ? `topic:${w.topic_id}` : 'inbox');
    }
    parentOf.set('inbox', 'project');
    const inheritedIds = new Set(data.inheritedTopics.map((t) => t.id));
    for (const t of data.inheritedTopics) {
      parentOf.set(
        `shared:topic:${t.id}`,
        t.parent_id && inheritedIds.has(t.parent_id) ? `shared:topic:${t.parent_id}` : 'project',
      );
    }
    for (const r of data.inheritedRefs) {
      parentOf.set(`shared:ref:${r.id}`, r.topic_id ? `shared:topic:${r.topic_id}` : 'project');
    }
    for (const n of built.nodes) {
      if (n.data.kind === 'group' && n.data.parentKey) parentOf.set(n.id, n.data.parentKey);
    }
    const cache = new Map<string, number>();
    const depthOf = (id: string, guard: Set<string>): number => {
      const hit = cache.get(id);
      if (hit !== undefined) return hit;
      if (guard.has(id)) return 0;
      guard.add(id);
      const p = parentOf.get(id);
      let dv = 0;
      if (p && p !== '') dv = depthOf(p, guard) + 1;
      cache.set(id, dv);
      return dv;
    };
    for (const n of built.nodes) depthOf(n.id, new Set());
    return (id: string) => cache.get(id) ?? 1;
  }, [data, built.nodes]);

  const topicChildCount = (topicId: string | undefined): number => {
    if (!topicId) return 0;
    const kids = data.topics.filter((t) => t.parent_id === topicId).length;
    const refs = data.refs.filter((r) => r.topic_id === topicId).length;
    const links = data.links.filter((w) => w.topic_id === topicId).length;
    return kids + refs + links;
  };

  const focusFromThumb = (nodeId: string) => {
    setSelectedKey(nodeId);
    setPropsOpen(true);
    setViewMode('mind');
    requestAnimationFrame(() => {
      void rf?.fitView({ nodes: [{ id: nodeId }], padding: 0.4, duration: 300, maxZoom: 1.2 });
    });
  };

  // 快捷键 F2：重命名选中的主题
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F2' || !selTopic) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable)) return;
      const modalOpen = Array.from(document.querySelectorAll('.ant-modal-wrap')).some((el) => {
        const w = el as HTMLElement;
        return w.style.display !== 'none' && w.offsetParent !== null;
      });
      if (modalOpen) return;
      e.preventDefault();
      openRenameTopic(selTopic);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selTopic]);

  const renderOutline = (parentId: string | null, depth: number, list: Topic[]): React.ReactNode => {
    return list
      .filter((t) => (t.parent_id ?? null) === parentId)
      .map((t) => {
        const key = `topic:${t.id}`;
        const kids = list.filter((x) => x.parent_id === t.id);
        const refCount = data.refs.filter((r) => r.topic_id === t.id).length;
        const linkCount = data.links.filter((w) => w.topic_id === t.id).length;
        const nodeColor = built.nodes.find((n) => n.id === key)?.data.color ?? '#64748b';
        return (
          <div key={t.id}>
            <button
              type="button"
              className={cn('cv-out-item', selectedKey === key && 'is-active')}
              style={{ paddingLeft: 10 + depth * 14 }}
              onClick={() => selectAndFocus(key)}
            >
              <span className="cv-out-dot" style={{ background: nodeColor }} />
              <span className="cv-out-name">{t.name}</span>
              {t.shared ? <span className="cv-out-shared">公共</span> : null}
              {refCount + linkCount + kids.length > 0 ? (
                <span className="cv-out-count">{refCount + linkCount + kids.length}</span>
              ) : null}
            </button>
            {renderOutline(t.id, depth + 1, list)}
          </div>
        );
      });
  };

  const hasInbox =
    data.refs.some((r) => !r.topic_id || !data.topics.some((t) => t.id === r.topic_id)) ||
    data.links.some((l) => !l.topic_id || !data.topics.some((t) => t.id === l.topic_id));

  return (
    <div className="cv-shell">


      {/* 中间：画布 */}
      <div className="cv-canvas">
        <div className="cv-toolbar">
          <div className="cv-toolbar-group">
            <Button size="small" icon={<ApartmentOutlined />} onClick={() => openNewTopic(null)}>
              新建主题
            </Button>
            <Dropdown
              trigger={['click']}
              menu={{
                items: [
                  { key: 'files', label: '添加文件', icon: <FileAddOutlined /> },
                  { key: 'folders', label: '添加文件夹', icon: <FolderAddOutlined /> },
                ],
                onClick: ({ key }) => void addFilesTo(selectedTopicId, key === 'folders' ? 'folders' : 'files'),
              }}
            >
              <Button size="small" icon={<FileAddOutlined />}>
                添加文件
              </Button>
            </Dropdown>
            <Button size="small" icon={<LinkOutlined />} onClick={() => openLinkModal(selectedTopicId)}>
              添加网址
            </Button>
            <Button size="small" icon={<ReloadOutlined />} onClick={resetLayout}>
              重置布局
            </Button>
            <Button
              size="small"
              icon={<AimOutlined />}
              onClick={() => void rf?.fitView({ padding: 0.25, duration: 300, maxZoom: 1.1 })}
            >
              适应视图
            </Button>
          </div>
          <div className="cv-toolbar-group">
            <Tooltip title="文件多的主题按类型收成列表，并收起所有列表（画布不再拉得很长）">
              <Button
                size="small"
                type={groupMode === 'list' ? 'primary' : 'default'}
                onClick={() => setGroupMode('list')}
              >
                收成列表
              </Button>
            </Tooltip>
            <Tooltip title="按类型分组，全部展开">
              <Button
                size="small"
                type={groupMode === 'expanded' ? 'primary' : 'default'}
                onClick={() => setGroupMode('expanded')}
              >
                展开全部文件
              </Button>
            </Tooltip>
            <Tooltip title="不分组，每个文件一个节点">
              <Button
                size="small"
                type={groupMode === 'flat' ? 'primary' : 'default'}
                onClick={() => setGroupMode('flat')}
              >
                平铺
              </Button>
            </Tooltip>
            <Tooltip title="只看有未完成待办的文件（Shift+T）；选中文件后按 T 可快速记待办">
              <Button
                size="small"
                type={onlyTodoFiles ? 'primary' : 'default'}
                icon={<CheckSquareOutlined />}
                onClick={() => setOnlyTodoFiles((v) => !v)}
              >
                只看要做的
              </Button>
            </Tooltip>
          </div>
          <div className="cv-toolbar-group cv-toolbar-view">
            <Segmented
              size="small"
              value={viewMode}
              onChange={(v) => setViewMode(v === 'thumb' ? 'thumb' : 'mind')}
              options={[
                { label: '思维导图', value: 'mind' },
                { label: '缩略图', value: 'thumb' },
              ]}
            />
          </div>
        </div>
        <div className="cv-stage">
        <div
          className="cv-flow"
          title="拖拽节点可调整位置 · 双击列表节点展开 / 收起 · 选中文件按 T 记待办 · Shift+T 只看要做的 · 右键节点打开快捷菜单"
        >
          {viewMode === 'thumb' && (
            <div className="cv-thumb-view">
              <div className="cv-thumb-head">
                <Input
                  size="small"
                  allowClear
                  prefix={<SearchOutlined />}
                  placeholder="搜索缩略图…"
                  value={thumbQ}
                  onChange={(e) => setThumbQ(e.target.value)}
                  style={{ width: 220 }}
                />
                <span className="cv-thumb-tip">
                  共 {thumbNodes.length} 个节点 · 点击卡片回到思维导图并聚焦
                </span>
              </div>
              {thumbNodes.length === 0 ? (
                <div className="cv-thumb-empty">没有匹配的节点</div>
              ) : (
                <div className="cv-thumb-grid">
                  {thumbNodes.map((n) => {
                    const d = n.data;
                    const indent = thumbDepth(n.id);
                    const isTopicLike =
                      d.kind === 'topic' ||
                      d.kind === 'inbox' ||
                      d.kind === 'project' ||
                      d.kind === 'sharedTopic';
                    return (
                      <button
                        key={n.id}
                        type="button"
                        className={cn(
                          'cv-thumb-card',
                          `cv-thumb-${d.kind}`,
                          selectedKey === n.id && 'is-active',
                        )}
                        style={{ paddingLeft: 8 + indent * 8 }}
                        title={d.sublabel ? `${d.label}\n${d.sublabel}` : d.label}
                        onClick={() => focusFromThumb(n.id)}
                      >
                        {isTopicLike ? (
                          <span className="cv-thumb-dot" style={{ background: d.color }} />
                        ) : d.kind === 'group' ? (
                          <OrderedListOutlined className="cv-thumb-ico" />
                        ) : d.kind === 'inbox' ? (
                          <InboxOutlined className="cv-thumb-ico" />
                        ) : d.kind === 'link' ? (
                          <LinkOutlined className="cv-thumb-ico" />
                        ) : (
                          <FileTextOutlined className="cv-thumb-ico" />
                        )}
                        <span className="cv-thumb-name">{d.label}</span>
                        {d.kind === 'topic' ? (
                          <span className="cv-thumb-count">{topicChildCount(d.topicId)}</span>
                        ) : null}
                        {d.shared ? <span className="cv-thumb-shared">公共</span> : null}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
          <ReactFlow
            colorMode={theme}
            nodes={nodes}
            edges={edges}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onInit={(inst) => setRf(inst)}
            nodeTypes={nodeTypes}
            fitView
            fitViewOptions={{ padding: 0.28, maxZoom: 1.05 }}
            minZoom={0.25}
            maxZoom={1.6}
            onlyRenderVisibleElements
            nodesConnectable={false}
            deleteKeyCode={null}
            onNodeClick={(e, node) => {
              if (e.button === 2) return;
              setSelectedKey(node.id);
              setPropsOpen(true);
            }}
            onNodeContextMenu={(e, node) => {
              e.preventDefault();
              const d = node.data as CanvasNodeData;
              const items = buildNodeMenuItems(d);
              if (!items.length) return;
              showCtxMenu(e, items, (key) => handleNodeMenu(key, d));
            }}
            onNodeDoubleClick={(_e, node) => {
              const d = node.data as CanvasNodeData;
              if (d.kind === 'group') toggleGroup(d.nodeKey, !(d.collapsed ?? false));
            }}
            onNodeDragStop={(_e, node) => {
              setCanvasPosition(project.id, node.id, Math.round(node.position.x), Math.round(node.position.y));
              bump();
            }}
            onPaneClick={() => setSelectedKey(null)}
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={22} size={1} color={theme === 'dark' ? '#24334d' : '#dbe3ef'} />
            <Controls showInteractive={false} />
            <MiniMap
              pannable
              zoomable
              nodeColor={(n) => (n.data as unknown as CanvasNodeData)?.color ?? '#94a3b8'}
              style={{ border: '1px solid var(--border)', borderRadius: 8 }}
            />
          </ReactFlow>
        </div>

        {/* 左侧目录：悬浮在画布之上，可收起 */}
        {outlineCollapsed ? (
          <Tooltip title="展开主题大纲">
            <button type="button" className="cv-float-toggle cv-float-left" onClick={toggleOutline}>
              <MenuUnfoldOutlined /> 目录
            </button>
          </Tooltip>
        ) : (
      <aside className="cv-outline">
        <div className="cv-outline-head">
          <span className="cv-outline-title">主题大纲</span>
          <Space size={4}>
            <Tooltip title="新建根主题">
              <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => openNewTopic(null)} />
            </Tooltip>
            <Tooltip title="收起目录（悬浮在画布上，不占画布宽度）">
              <Button size="small" type="text" icon={<MenuFoldOutlined />} onClick={toggleOutline} />
            </Tooltip>
          </Space>
        </div>
        <div className="cv-outline-search">
          <Input
            size="small"
            allowClear
            prefix={<SearchOutlined />}
            placeholder="筛选主题 / 文件…"
            value={outlineQ}
            onChange={(e) => setOutlineQ(e.target.value)}
            onPressEnter={() => {
              const first = built.nodes.find((n) => matchKeys.has(n.id));
              if (first) selectAndFocus(first.id);
            }}
          />
        </div>
        <div className="cv-outline-body">
          {hasQuery ? (
            <div className="cv-search-results">
              <div className="cv-outline-section">匹配 {matchKeys.size} 个节点</div>
              {built.nodes
                .filter((n) => matchKeys.has(n.id))
                .map((n) => (
                  <button
                    key={n.id}
                    type="button"
                    className={cn('cv-out-item', selectedKey === n.id && 'is-active')}
                    style={{ paddingLeft: 10 }}
                    onClick={() => selectAndFocus(n.id)}
                  >
                    <span className="cv-out-dot" style={{ background: n.data.color }} />
                    <span className="cv-out-name">{n.data.label}</span>
                    <span className="cv-out-count">{KIND_LABEL[n.data.kind]}</span>
                  </button>
                ))}
              {matchKeys.size === 0 && <div className="cv-outline-empty">没有匹配的主题或文件</div>}
            </div>
          ) : (
            <>
          {data.inheritedTopics.length > 0 && (
            <div className="cv-outline-section">继承自主项目的公共资料</div>
          )}
          {data.inheritedTopics
            .filter((t) => !t.parent_id || !data.inheritedTopics.some((x) => x.id === t.parent_id))
            .map((t) => {
              const key = `shared:topic:${t.id}`;
              const nodeColor = built.nodes.find((n) => n.id === key)?.data.color ?? '#64748b';
              return (
                <button
                  key={key}
                  type="button"
                  className={cn('cv-out-item', selectedKey === key && 'is-active')}
                  style={{ paddingLeft: 10 }}
                  onClick={() => selectAndFocus(key)}
                >
                  <span className="cv-out-dot" style={{ background: nodeColor }} />
                  <span className="cv-out-name">{t.name}</span>
                  <span className="cv-out-shared">公共</span>
                </button>
              );
            })}
          {data.inheritedTopics.length > 0 && <div className="cv-outline-divider" />}
          <div className="cv-outline-section">本项目主题</div>
          {renderOutline(null, 0, data.topics)}
          {data.topics.length === 0 && (
            <div className="cv-outline-empty">还没有主题，点右上角 + 新建一个</div>
          )}
          {hasInbox && (
            <button
              type="button"
              className={cn('cv-out-item', selectedKey === 'inbox' && 'is-active')}
              style={{ paddingLeft: 10 }}
              onClick={() => selectAndFocus('inbox')}
            >
              <span className="cv-out-dot" style={{ background: data.meta.colors['inbox'] ?? '#f59e0b' }} />
              <span className="cv-out-name">收集箱</span>
              <span className="cv-out-count">
                {data.refs.filter((r) => !r.topic_id || !data.topics.some((t) => t.id === r.topic_id)).length +
                  data.links.filter((l) => !l.topic_id || !data.topics.some((t) => t.id === l.topic_id)).length}
              </span>
            </button>
          )}
            </>
          )}
        </div>
        <div className="cv-outline-foot">
          <Button block icon={<FileAddOutlined />} onClick={() => void addFilesTo(selectedTopicId, 'files')}>
            {selectedTopicId ? '添加文件到选中主题' : '添加文件到收集箱'}
          </Button>
        </div>
      </aside>
        )}

        {/* 右侧节点详情：悬浮在画布之上，可关闭 */}
        {sel && propsOpen ? (
      <aside className="cv-props">
        <div className="cv-props-bar">
          <span>节点详情</span>
          <Tooltip title="收起详情">
            <Button size="small" type="text" icon={<CloseOutlined />} onClick={() => setPropsOpen(false)} />
          </Tooltip>
        </div>
        <div className="cv-props-body">
            <div className="cv-props-head">
              <Tag color={sel.kind === 'file' || sel.kind === 'sharedFile' ? 'default' : 'blue'}>
                {KIND_LABEL[sel.kind]}
              </Tag>
              {sel.shared ? <Tag color="orange">公共资料 · 只读</Tag> : null}
              {sel.badge && !sel.shared ? <Tag>{sel.badge}</Tag> : null}
            </div>

            {/* ---------- 项目根节点 ---------- */}
            {sel.kind === 'project' && (
              <>
                <div className="cv-props-title">{sel.label}</div>
                <div className="cv-field">
                  <label>项目颜色</label>
                  <ColorSwatches
                    value={data.meta.colors['project'] ?? null}
                    onChange={(c) => {
                      setCanvasColor(project.id, 'project', c);
                      bump();
                    }}
                  />
                </div>
                <div className="cv-field">
                  <label>节点备注</label>
                  <Input.TextArea
                    rows={3}
                    value={nodeNote}
                    onChange={(e) => setNodeNote(e.target.value)}
                    onBlur={() => {
                      if ((data.meta.notes['project'] ?? '') !== nodeNote.trim()) {
                        setCanvasNote(project.id, 'project', nodeNote);
                        bump();
                      }
                    }}
                    placeholder="关于这个项目画布的说明…"
                  />
                </div>
                <div className="cv-actions">
                  <Button block icon={<PlusOutlined />} onClick={() => openNewTopic(null)}>
                    新建主题
                  </Button>
                  <Button block icon={<FileAddOutlined />} onClick={() => void addFilesTo(selectedTopicId, 'files')}>
                    添加文件到收集箱
                  </Button>
                </div>
              </>
            )}

            {/* ---------- 主题（可编辑） ---------- */}
            {sel.kind === 'topic' && selTopic && (
              <>
                <div className="cv-field">
                  <label>主题名称</label>
                  <Input
                    value={topicName}
                    onChange={(e) => setTopicName(e.target.value)}
                    onBlur={() => {
                      const v = topicName.trim();
                      if (v && v !== selTopic.name) {
                        renameTopic(selTopic.id, v);
                        bump();
                      }
                    }}
                    onPressEnter={(e) => (e.target as HTMLInputElement).blur()}
                  />
                </div>
                <div className="cv-field">
                  <label>主题颜色</label>
                  <ColorSwatches
                    value={data.meta.colors[sel.nodeKey] ?? null}
                    onChange={(c) => {
                      setCanvasColor(project.id, sel.nodeKey, c);
                      bump();
                    }}
                  />
                </div>
                <div className="cv-field">
                  <label>节点备注</label>
                  <Input.TextArea
                    rows={3}
                    value={nodeNote}
                    onChange={(e) => setNodeNote(e.target.value)}
                    onBlur={() => {
                      if ((data.meta.notes[sel.nodeKey] ?? '') !== nodeNote.trim()) {
                        setCanvasNote(project.id, sel.nodeKey, nodeNote);
                        bump();
                      }
                    }}
                    placeholder="这个文件夹是怎么来的、这份资料是做什么用的…"
                  />
                </div>
                <div className="cv-field cv-field-inline">
                  <label>共享给子项目（公共资料）</label>
                  <Switch
                    checked={selTopic.shared === 1}
                    onChange={(checked) => {
                      setTopicShared(selTopic.id, checked);
                      bump();
                    }}
                  />
                </div>
                <div className="cv-actions">
                  <Button block icon={<PlusOutlined />} onClick={() => openNewTopic(selTopic.id)}>
                    添加子主题
                  </Button>
                  <Button block icon={<FileAddOutlined />} onClick={() => void addFilesTo(selTopic.id, 'files')}>
                    添加文件到此主题
                  </Button>
                  <Button
                    block
                    icon={<OrderedListOutlined />}
                    onClick={() => {
                      const n = renumberTopicFiles(project.id, selTopic.id);
                      bump();
                      message.success(`已按当前顺序给 ${n} 个文件编号`);
                    }}
                  >
                    一键编号（按当前顺序）
                  </Button>
                  {selTopic.numbered === 1 ? (
                    <Button
                      block
                      onClick={() => {
                        setTopicNumbered(selTopic.id, false);
                        bump();
                      }}
                    >
                      取消编号
                    </Button>
                  ) : null}
                  <Button block onClick={() => openRenameTopic(selTopic)}>
                    重命名
                  </Button>
                  <Button block danger icon={<DeleteOutlined />} onClick={() => confirmDeleteTopic(selTopic)}>
                    删除主题
                  </Button>
                </div>
              </>
            )}

            {/* ---------- 文件引用（可编辑） ---------- */}
            {sel.kind === 'file' && selRef && (
              <>
                <div className="cv-props-title">{selRef.name}</div>
                <div className="cv-field">
                  <label>本机路径</label>
                  <Typography.Text className="cv-path" copyable={{ text: selRef.path }} ellipsis={{ tooltip: selRef.path }}>
                    {selRef.path}
                  </Typography.Text>
                </div>
                <div className="cv-kv">
                  <span>类型</span>
                  <b>{selRef.is_dir ? '文件夹' : '文件'}</b>
                  <span>大小</span>
                  <b>{selRef.is_dir ? '—' : formatBytes(selRef.size)}</b>
                  <span>修改时间</span>
                  <b>{selRef.modified ? formatDateTime(new Date(selRef.modified).toISOString()) : '—'}</b>
                  <span>身份指纹</span>
                  <b className="cv-fp">{selRef.fingerprint ?? '—'}</b>
                </div>
                {exists === false && <div className="cv-warn">⚠ 文件已不在原路径，可能被移动或删除</div>}
                {exists === true && <div className="cv-ok">✓ 文件存在</div>}
                <div className="cv-field">
                  <label>所属主题</label>
                  <Select
                    style={{ width: '100%' }}
                    value={selRef.topic_id ?? ''}
                    onChange={(v) => {
                      updateFileRef(selRef.id, { topic_id: v === '' ? null : v });
                      bump();
                    }}
                    options={[
                      { value: '', label: '收集箱（未分类）' },
                      ...data.topics.map((t) => ({ value: t.id, label: t.name })),
                    ]}
                  />
                </div>
                <div className="cv-field">
                  <label>节点颜色</label>
                  <ColorSwatches
                    value={data.meta.colors[sel.nodeKey] ?? null}
                    onChange={(c) => {
                      setCanvasColor(project.id, sel.nodeKey, c);
                      bump();
                    }}
                  />
                </div>
                <div className="cv-field">
                  <label>节点备注</label>
                  <Input.TextArea
                    rows={2}
                    value={nodeNote}
                    onChange={(e) => setNodeNote(e.target.value)}
                    onBlur={() => {
                      if ((data.meta.notes[sel.nodeKey] ?? '') !== nodeNote.trim()) {
                        setCanvasNote(project.id, sel.nodeKey, nodeNote);
                        bump();
                      }
                    }}
                    placeholder="这份文档是做什么用的…"
                  />
                </div>

                <div className="cv-field">
                  <label>
                    显示顺序{selRefIndex >= 0 ? `（第 ${selRefIndex + 1} / ${selRefSiblings.length}）` : ''}
                  </label>
                  <Space size={6}>
                    <Button
                      size="small"
                      icon={<ArrowUpOutlined />}
                      disabled={selRefIndex <= 0}
                      onClick={() => moveRef(selRef, -1)}
                    >
                      上移
                    </Button>
                    <Button
                      size="small"
                      icon={<ArrowDownOutlined />}
                      disabled={selRefIndex < 0 || selRefIndex >= selRefSiblings.length - 1}
                      onClick={() => moveRef(selRef, 1)}
                    >
                      下移
                    </Button>
                  </Space>
                </div>

                <div className="cv-field">
                  <label>文件待办（选中文件后按 T 快速添加）</label>
                  <div className="file-todo-list">
                    {fileTodos.map((t) => (
                      <div key={t.id} className={cn('file-todo-row', !!t.done && 'is-done')}>
                        <Checkbox
                          checked={!!t.done}
                          onChange={(e) => {
                            toggleTodo(t.id, e.target.checked);
                            bump();
                          }}
                        />
                        <span className="file-todo-title">{t.title}</span>
                        <button
                          type="button"
                          className="icon-btn icon-danger"
                          title="删除待办"
                          onClick={() => {
                            deleteTodo(t.id);
                            bump();
                          }}
                        >
                          <DeleteOutlined />
                        </button>
                      </div>
                    ))}
                    {fileTodos.length === 0 && (
                      <div className="cv-muted file-todo-empty">还没有待办，按 T 记一件</div>
                    )}
                  </div>
                </div>

                <div className="cv-actions">
                  <Button block icon={<CheckSquareOutlined />} onClick={() => openFileTodoPrompt(selRef)}>
                    记一件待办（T）
                  </Button>
                  <Button block icon={<RightOutlined />} onClick={() => void openRefFile(selRef)}>
                    打开文件
                  </Button>
                  <Button block onClick={() => void revealPath(selRef.path)}>
                    在文件夹中显示
                  </Button>
                  <Button block onClick={() => void refreshRefInfo(selRef)}>
                    检查 / 刷新文件信息
                  </Button>
                  <Button block icon={<LinkOutlined />} onClick={() => void relinkRef(selRef)}>
                    重新关联文件位置
                  </Button>
                  <Button block danger icon={<DeleteOutlined />} onClick={() => confirmDeleteRef(selRef)}>
                    移除引用
                  </Button>
                </div>
              </>
            )}

            {/* ---------- 按类型收成列表的分组节点 ---------- */}
            {sel.kind === 'group' && (
              <>
                <div className="cv-props-title">{sel.label}</div>
                <p className="cv-muted">
                  这个主题下的文件较多，已按类型收成列表。双击节点或点下方按钮展开 / 收起；展开后可以逐个查看文件。
                </p>
                <div className="cv-actions">
                  <Button block onClick={() => toggleGroup(sel.nodeKey, !(sel.collapsed ?? false))}>
                    {sel.collapsed ? `展开这 ${selGroupItems.length} 个文件` : '收成列表'}
                  </Button>
                </div>
                <div className="cv-field">
                  <label>包含的文件</label>
                  <div className="group-item-list">
                    {selGroupItems.map((r) => (
                      <div key={r.id} className="group-item-row" title={r.path}>
                        <span className="group-item-name">{r.name}</span>
                        <span className="cv-muted">{r.is_dir ? '文件夹' : formatBytes(r.size)}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </>
            )}

            {/* ---------- 网址引用（可编辑） ---------- */}
            {sel.kind === 'link' && selLink && (
              <>
                <div className="cv-props-title">{selLink.title || selLink.url}</div>
                <div className="cv-field">
                  <label>网址</label>
                  <Input
                    value={linkUrlDraft}
                    onChange={(e) => setLinkUrlDraft(e.target.value)}
                    onBlur={() => {
                      const v = linkUrlDraft.trim();
                      if (v && v !== selLink.url) {
                        updateWebLink(selLink.id, { url: v });
                        bump();
                      }
                    }}
                    placeholder="https://…"
                  />
                </div>
                <div className="cv-field">
                  <label>显示标题（留空显示网址）</label>
                  <Input
                    value={linkTitleDraft}
                    onChange={(e) => setLinkTitleDraft(e.target.value)}
                    onBlur={() => {
                      const v = linkTitleDraft.trim();
                      if (v !== selLink.title) {
                        updateWebLink(selLink.id, { title: v });
                        bump();
                      }
                    }}
                    placeholder="例如：政策原文 / 规范公告"
                  />
                </div>
                <div className="cv-field">
                  <label>所属主题</label>
                  <Select
                    style={{ width: '100%' }}
                    value={selLink.topic_id ?? ''}
                    onChange={(v) => {
                      updateWebLink(selLink.id, { topic_id: v === '' ? null : v });
                      bump();
                    }}
                    options={[
                      { value: '', label: '收集箱（未分类）' },
                      ...data.topics.map((t) => ({ value: t.id, label: t.name })),
                    ]}
                  />
                </div>
                <div className="cv-field">
                  <label>节点颜色</label>
                  <ColorSwatches
                    value={data.meta.colors[sel.nodeKey] ?? null}
                    onChange={(c) => {
                      setCanvasColor(project.id, sel.nodeKey, c);
                      bump();
                    }}
                  />
                </div>
                <div className="cv-field">
                  <label>节点备注</label>
                  <Input.TextArea
                    rows={2}
                    value={nodeNote}
                    onChange={(e) => setNodeNote(e.target.value)}
                    onBlur={() => {
                      if ((data.meta.notes[sel.nodeKey] ?? '') !== nodeNote.trim()) {
                        setCanvasNote(project.id, sel.nodeKey, nodeNote);
                        bump();
                      }
                    }}
                    placeholder="这个网址是做什么用的…"
                  />
                </div>
                <div className="cv-actions">
                  <Button block icon={<LinkOutlined />} onClick={() => void openUrl(selLink.url)}>
                    打开网址
                  </Button>
                  <Button
                    block
                    danger
                    icon={<DeleteOutlined />}
                    onClick={() => {
                      modal.confirm({
                        title: '移除网址引用',
                        content: '只是从画布上移除这条网址引用。',
                        okText: '移除',
                        okButtonProps: { danger: true },
                        cancelText: '取消',
                        onOk: () => {
                          deleteWebLink(selLink.id);
                          setSelectedKey(null);
                          bump();
                          message.success('网址引用已移除');
                        },
                      });
                    }}
                  >
                    移除网址
                  </Button>
                </div>
              </>
            )}

            {/* ---------- 收集箱 ---------- */}
            {sel.kind === 'inbox' && (
              <>
                <div className="cv-props-title">收集箱</div>
                <p className="cv-muted">还没有分类的文件都放在这里，选中文件节点后可以把它移到某个主题下。</p>
                <div className="cv-field">
                  <label>节点备注</label>
                  <Input.TextArea
                    rows={3}
                    value={nodeNote}
                    onChange={(e) => setNodeNote(e.target.value)}
                    onBlur={() => {
                      if ((data.meta.notes['inbox'] ?? '') !== nodeNote.trim()) {
                        setCanvasNote(project.id, 'inbox', nodeNote);
                        bump();
                      }
                    }}
                    placeholder="备注…"
                  />
                </div>
                <div className="cv-actions">
                  <Button block icon={<FileAddOutlined />} onClick={() => void addFilesTo(null, 'files')}>
                    添加文件到收集箱
                  </Button>
                </div>
              </>
            )}

            {/* ---------- 共享节点（只读） ---------- */}
            {(sel.kind === 'sharedTopic' || sel.kind === 'sharedFile') && (
              <>
                <div className="cv-props-title">{sel.label}</div>
                <p className="cv-muted">
                  来自主项目的公共资料，在这里只读显示，修改请到主项目的画布中进行。
                </p>
                {sel.kind === 'sharedFile' && sel.path && (
                  <>
                    <div className="cv-field">
                      <label>本机路径</label>
                      <Typography.Text className="cv-path" copyable={{ text: sel.path }} ellipsis={{ tooltip: sel.path }}>
                        {sel.path}
                      </Typography.Text>
                    </div>
                    <div className="cv-kv">
                      <span>大小</span>
                      <b>{sel.isDir ? '文件夹' : formatBytes(sel.size ?? 0)}</b>
                      <span>修改时间</span>
                      <b>{sel.modified ? formatDateTime(new Date(sel.modified).toISOString()) : '—'}</b>
                    </div>
                    <div className="cv-actions">
                      <Button
                        block
                        onClick={() => {
                          const id = (sel.refId || '').trim();
                          const r = data.inheritedRefs.find((x) => x.id === id);
                          if (r) void openRefFile(r);
                          else void openPath(sel.path);
                        }}
                      >
                        打开文件
                      </Button>
                      <Button block onClick={() => void revealPath(sel.path)}>
                        在文件夹中显示
                      </Button>
                    </div>
                  </>
                )}
              </>
            )}
          </div>

      </aside>
        ) : sel ? (
          <Tooltip title="展开节点详情">
            <button type="button" className="cv-float-toggle cv-float-right" onClick={() => setPropsOpen(true)}>
              详情
            </button>
          </Tooltip>
        ) : null}
      </div>
      </div>



      {/* 添加网址引用弹窗 */}
      <Modal
        open={linkModal.open}
        title={linkModal.topicId ? '添加网址到选中主题' : '添加网址到收集箱'}
        okText="添加"
        cancelText="取消"
        onCancel={() => setLinkModal({ open: false, topicId: null })}
        onOk={createLink}
        forceRender
      >
        <div className="cv-field">
          <label>网址</label>
          <Input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="https://…（不写协议会自动补 https://）"
          />
        </div>
        <div className="cv-field" style={{ marginTop: 10 }}>
          <label>显示标题（可选）</label>
          <Input
            value={linkTitle}
            onChange={(e) => setLinkTitle(e.target.value)}
            placeholder="例如：政策原文 / 规范公告 / 甲方网盘"
            onPressEnter={createLink}
          />
        </div>
      </Modal>

      {/* 新建/重命名主题弹窗 */}
      <PromptDialog
        open={prompt.open}
        title={prompt.title}
        defaultValue={prompt.defaultValue}
        placeholder={
          prompt.mode === 'fileTodo'
            ? '要办的事，例如：核对这条图纸的编号与版本'
            : prompt.mode === 'note'
              ? '输入节点备注'
              : '输入主题名称'
        }
        okText={prompt.mode === 'fileTodo' ? '记下待办' : undefined}
        onCancel={() => setPrompt((p) => ({ ...p, open: false }))}
        onOk={onPromptOk}
      />

      {/* 浏览器模式：手动填写文件引用 */}
      <Modal
        open={manual.open}
        title="手动添加文件引用（浏览器模式无法读取本地路径）"
        okText="添加"
        cancelText="取消"
        onCancel={() => setManual((m) => ({ ...m, open: false }))}
        onOk={onManualOk}
        forceRender
      >
        <div className="cv-field">
          <label>文件完整路径</label>
          <Input
            value={manualPath}
            onChange={(e) => setManualPath(e.target.value)}
            placeholder="例如 D:\\项目资料\\现状调研\\访谈纪要.docx"
          />
        </div>
        <div className="cv-field">
          <label>显示名称（留空则取路径最后一段）</label>
          <Input
            value={manualName}
            onChange={(e) => setManualName(e.target.value)}
            placeholder="访谈纪要.docx"
          />
        </div>
      </Modal>

      {/* 节点 / 画布右键菜单 */}
      <ContextMenu state={ctxState} onClose={hideCtxMenu} />
    </div>
  );
}
