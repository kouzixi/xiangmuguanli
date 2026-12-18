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
import { App, Button, Dropdown, Empty, Input, Modal, Select, Space, Switch, Tag, Tooltip, Typography } from 'antd';
import {
  AimOutlined,
  ApartmentOutlined,
  DeleteOutlined,
  FileAddOutlined,
  FolderAddOutlined,
  LinkOutlined,
  PlusOutlined,
  ReloadOutlined,
  RightOutlined,
  SearchOutlined,
} from '@ant-design/icons';
import {
  addFileRef,
  createWebLink,
  deleteFileRef,
  deleteTopic,
  deleteWebLink,
  getCanvasMeta,
  listFileRefs,
  listInheritedShared,
  listTopics,
  renameTopic,
  resetCanvasPositions,
  setCanvasColor,
  setCanvasNote,
  setCanvasPosition,
  setTopicShared,
  createTopic,
  updateFileRef,
  updateWebLink,
  listWebLinks,
} from '../db/repo';
import { desktop } from '../desktop';
import { useApp } from '../app-context';
import { applyRelink, baseName, pickAndAddRefs } from '../db/fileOps';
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

// ------------------------------------------------------------
// 节点数据与自定义节点渲染
// ------------------------------------------------------------

type CanvasNodeData = {
  nodeKey: string;
  kind: 'project' | 'topic' | 'file' | 'link' | 'inbox' | 'sharedTopic' | 'sharedFile';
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
  /** 大纲搜索时：非匹配节点变淡 */
  dimmed?: boolean;
  /** 大纲搜索时：匹配节点高亮 */
  hit?: boolean;
};

type CanvasFlowNode = Node<CanvasNodeData, 'canvas'>;

function CanvasNodeView({ data, selected }: NodeProps<CanvasFlowNode>) {
  return (
    <div
      className={cn('cv-node', `cv-kind-${data.kind}`, selected && 'is-selected', data.dimmed && 'is-dim', data.hit && 'is-hit')}
      style={{ ['--node-color' as string]: data.color } as React.CSSProperties}
    >
      <Handle type="target" position={Position.Left} className="cv-handle" isConnectable={false} />
      <span className="cv-dot" style={{ background: data.color }} />
      <div className="cv-text">
        <div className="cv-title" title={data.label}>
          {data.label}
        </div>
        {data.sublabel ? (
          <div className="cv-sub" title={data.sublabel}>
            {data.sublabel}
          </div>
        ) : null}
      </div>
      {data.badge ? <span className="cv-badge">{data.badge}</span> : null}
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
  };
}

const GAP_X = 300;
const GAP_Y = 74;

const KIND_LABEL: Record<CanvasNodeData['kind'], string> = {
  project: '项目',
  topic: '主题',
  file: '文件引用',
  link: '网址引用',
  inbox: '收集箱',
  sharedTopic: '公共主题',
  sharedFile: '公共文件',
};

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
}

function buildCanvas(project: ProjectView, data: CanvasData): BuiltCanvas {
  const { topics, refs, links, inheritedTopics, inheritedRefs, meta } = data;
  const tmpMap = new Map<string, TmpNode>();
  const edges: Edge[] = [];

  const makeEdge = (p: TmpNode, c: TmpNode): Edge => {
    const sharedTarget = c.key.startsWith('shared:');
    return {
      id: `e:${p.key}>${c.key}`,
      source: p.key,
      target: c.key,
      type: 'default',
      selectable: false,
      focusable: false,
      style: {
        stroke: sharedTarget ? '#94a3b8' : '#c7d2e0',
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

  const addRef = (r: FileRef, parent: TmpNode, depth: number, parentColor: string, shared: boolean) => {
    const key = shared ? `shared:ref:${r.id}` : `ref:${r.id}`;
    const color = meta.colors[key] ?? parentColor;
    const note = meta.notes[key];
    const sub = (r.is_dir ? '文件夹' : formatBytes(r.size)) + (shared ? ' · 公共资料' : '');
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
          badge: shared ? '公共' : undefined,
          refId: r.id,
          path: r.path,
          size: r.size,
          modified: r.modified,
          isDir: !!r.is_dir,
          shared,
        },
      },
    };
    link(parent, tmp);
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
      for (const r of krefs) addRef(r, tmp, depth + 1, color, true);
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
          badge: t.shared ? '公共' : undefined,
          topicId: t.id,
        },
      },
    };
    link(parent, tmp);
    for (const c of kids) addOwnTopic(c, tmp, depth + 1);
    for (const r of krefs) addRef(r, tmp, depth + 1, color, false);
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
    for (const r of inboxRefs) addRef(r, inboxTmp, 2, inboxColor, false);
    for (const w of inboxLinks) addLink(w, inboxTmp, 2, inboxColor);
  }

  // ---- 4) 自动树形布局：叶子按顺序纵向排开，父节点居中 ----
  let cursorY = 0;
  const layout = (t: TmpNode): void => {
    const x = t.depth * GAP_X;
    // 先把 x 暂存在 y 之外，用节点位置字段暂存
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
  return { nodes: ordered, edges, positions };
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
  const { rev, bump, theme } = useApp();
  const { message, modal } = App.useApp();

  const data = useMemo<CanvasData>(() => loadCanvasData(project.id), [project.id, rev]);
  const built = useMemo<BuiltCanvas>(() => buildCanvas(project, data), [project, data]);
  const positionsRef = useRef(built.positions);
  positionsRef.current = built.positions;

  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [outlineQ, setOutlineQ] = useState('');
  const [rf, setRf] = useState<ReactFlowInstance<CanvasFlowNode, Edge> | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<CanvasFlowNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>([]);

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

  const flowNodes = useMemo(
    () =>
      built.nodes.map((n) => ({
        ...n,
        selected: n.id === selectedKey,
        data: {
          ...n.data,
          dimmed: hasQuery && !matchKeys.has(n.id),
          hit: hasQuery && matchKeys.has(n.id),
        },
      })),
    [built, selectedKey, hasQuery, matchKeys],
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
    if (!built.nodes.some((n) => n.id === initialNodeKey)) return;
    initialFocusedRef.current = true;
    const timer = setTimeout(() => selectAndFocus(initialNodeKey), 80);
    return () => clearTimeout(timer);
  }, [initialNodeKey, rf, built.nodes, selectAndFocus]);

  // ---- 弹窗状态 ----
  const [prompt, setPrompt] = useState<{
    open: boolean;
    mode: 'newTopic' | 'childTopic' | 'renameTopic';
    title: string;
    defaultValue: string;
    parentId?: string | null;
    topicId?: string;
  }>({ open: false, mode: 'newTopic', title: '', defaultValue: '' });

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
      content: '主题下的子主题和文件引用会移动到上一级（文件本身不会受到影响）。',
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
    modal.confirm({
      title: '移除文件引用',
      content: '只是从画布上移除这条引用，电脑上的文件不会被删除。',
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
      {/* 左侧：主题大纲 */}
      <aside className="cv-outline">
        <div className="cv-outline-head">
          <span className="cv-outline-title">主题大纲</span>
          <Space size={4}>
            <Tooltip title="新建根主题">
              <Button size="small" type="primary" icon={<PlusOutlined />} onClick={() => openNewTopic(null)} />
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

      {/* 中间：画布 */}
      <div className="cv-canvas">
        <div className="cv-toolbar">
          <Space size={6}>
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
          </Space>
          <span className="cv-toolbar-hint">拖拽节点可调整位置 · 点击节点编辑属性</span>
        </div>
        <div className="cv-flow">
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
            nodesConnectable={false}
            deleteKeyCode={null}
            onNodeClick={(_e, node) => setSelectedKey(node.id)}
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
      </div>

      {/* 右侧：节点属性面板 */}
      <aside className="cv-props">
        {!sel ? (
          <div className="cv-props-empty">
            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="点击画布上的节点查看详情" />
            <ul className="cv-tips">
              <li>主题只存在于软件里，可嵌套，不占硬盘目录</li>
              <li>文件引用不移动文件本身，只记录路径与身份指纹</li>
              <li>未分类的文件进入「收集箱」，可再移到主题下</li>
              <li>节点颜色、备注、手动位置都按「项目+节点」记录</li>
            </ul>
          </div>
        ) : (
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
                <div className="cv-actions">
                  <Button block icon={<RightOutlined />} onClick={() => void openPath(selRef.path)}>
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
                      <Button block onClick={() => void openPath(sel.path)}>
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
        )}
      </aside>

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
        placeholder="输入主题名称"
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
    </div>
  );
}
