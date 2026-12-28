import { useDeferredValue, useEffect, useMemo, useState } from 'react';
import { App, Button, Checkbox, Empty, Input, Modal, Popconfirm, Select, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  ApartmentOutlined,
  ArrowDownOutlined,
  ArrowUpOutlined,
  CheckSquareOutlined,
  DeleteOutlined,
  EyeOutlined,
  FileAddOutlined,
  FileOutlined,
  FolderAddOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  LinkOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  SyncOutlined,
} from '@ant-design/icons';
import { useApp } from '../../app-context';
import {
  addVersionMember,
  createFileTodo,
  createVersionGroup,
  countIndexedFiles,
  deleteFileRef,
  deleteTodo,
  deleteVersionGroup,
  fileTodoCounts,
  getCanvasMeta,
  clearCanvasPositionsFor,
  listFileRefs,
  listInheritedShared,
  listTodos,
  listTopics,
  listVersionGroups,
  removeVersionMember,
  renameVersionGroup,
  reorderFileRefs,
  searchFileContents,
  setVersionMemberStatus,
  toggleTodo,
} from '../../db/repo';
import { indexProjectFiles } from '../../db/fileIndex';
import { resolveFileRefPath } from '../../db/fileSync';
import { addPickedRefs, applyRelink } from '../../db/fileOps';
import type { FileRef, ProjectView, VersionGroup } from '../../types';
import { formatBytes, formatDateTime } from '../../utils';
import PromptDialog from '../../components/PromptDialog';
import FilePreviewModal from '../../components/FilePreviewModal';

interface Props {
  project: ProjectView;
}

interface MatRow {
  key: string;
  ref: FileRef;
  shared: boolean;
  topicId: string | null;
  topicLabel: string;
  note: string;
  nodeKey: string;
  /** 未完成的文件待办数 */
  openTodos: number;
}

export default function MaterialsTab({ project }: Props) {
  const { rev, bump, navigate, desktop, isElectron } = useApp();
  const { message } = App.useApp();

  const ownRefs = useMemo(() => listFileRefs(project.id), [project.id, rev]);
  const topics = useMemo(() => listTopics(project.id), [project.id, rev]);
  const inherited = useMemo(() => listInheritedShared(project.id), [project.id, rev]);
  const meta = useMemo(() => getCanvasMeta(project.id), [project.id, rev]);
  const groups = useMemo(() => listVersionGroups(project.id), [project.id, rev]);
  const todoCounts = useMemo(() => fileTodoCounts(project.id), [project.id, rev]);
  const allTodos = useMemo(() => listTodos({ projectId: project.id }).filter((t) => !!t.file_ref_id), [project.id, rev]);
  const indexedCount = useMemo(() => countIndexedFiles(project.id), [project.id, rev]);
  const indexableCount = useMemo(() => ownRefs.filter((r) => !r.is_dir).length, [ownRefs]);

  const [q, setQ] = useState('');
  const dq = useDeferredValue(q);
  // 全文搜索走 SQL LIKE（只取命中行与摘要），不把所有文件正文加载到内存里
  const contentHits = useMemo(() => {
    const s = dq.trim();
    const map = new Map<string, string>();
    if (!s) return map;
    try {
      for (const h of searchFileContents(s, project.id, 500)) map.set(h.ref_id, h.snippet);
    } catch {
      /* 忽略搜索失败 */
    }
    return map;
  }, [dq, project.id, rev]);
  const [topicF, setTopicF] = useState<string>('all');
  const [onlyTodo, setOnlyTodo] = useState(false);
  const [indexing, setIndexing] = useState(false);
  const [checklistOpen, setChecklistOpen] = useState(false);
  const [checkSel, setCheckSel] = useState<Record<string, boolean>>({});
  const [batchTitle, setBatchTitle] = useState('');
  const [todoPrompt, setTodoPrompt] = useState<{ open: boolean; refId?: string; title: string }>({
    open: false,
    title: '',
  });
  const [existsMap, setExistsMap] = useState<Record<string, boolean>>({});
  const [checkTick, setCheckTick] = useState(0);
  const [preview, setPreview] = useState<{ open: boolean; path: string; name: string }>({
    open: false,
    path: '',
    name: '',
  });

  // 进入资料页时自动在后台为本项目的文件建立 / 更新全文索引（只处理新增或改过的文件）
  useEffect(() => {
    if (!desktop.isElectron) return;
    let alive = true;
    setIndexing(true);
    indexProjectFiles(project.id)
      .then((s) => {
        if (!alive) return;
        setIndexing(false);
        if (s.indexed > 0) bump();
      })
      .catch(() => {
        if (alive) setIndexing(false);
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [project.id, desktop]);

  // 自动检查本项目文件是否还在原路径（Electron 下可用）
  // 只在文件列表（路径 / 大小 / 修改时间）变化或手动点「检查文件状态」时才重新 stat，避免每次界面刷新都扫盘
  const refSignature = useMemo(
    () => ownRefs.map((r) => `${r.id}|${r.path}|${r.size}|${r.modified ?? ''}`).join('\n'),
    [ownRefs],
  );
  useEffect(() => {
    let alive = true;
    if (!desktop.isElectron || ownRefs.length === 0) {
      setExistsMap({});
      return;
    }
    desktop
      .statPaths(ownRefs.map((r) => r.path))
      .then((res) => {
        if (!alive) return;
        const m: Record<string, boolean> = {};
        ownRefs.forEach((r, i) => {
          m[r.id] = !!res[i]?.exists;
        });
        setExistsMap(m);
      })
      .catch(() => {
        /* 忽略检查失败 */
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refSignature, checkTick, desktop]);

  const rows = useMemo<MatRow[]>(() => {
    const topicMap = new Map(topics.map((t) => [t.id, t] as const));
    const own: MatRow[] = ownRefs.map((r) => ({
      key: `own:${r.id}`,
      ref: r,
      shared: false,
      topicId: r.topic_id ?? null,
      topicLabel: r.topic_id ? topicMap.get(r.topic_id)?.name ?? '未知主题' : '收集箱（未分类）',
      note: meta.notes[`ref:${r.id}`] ?? '',
      nodeKey: `ref:${r.id}`,
      openTodos: todoCounts[r.id]?.open ?? 0,
    }));
    const inhTopicMap = new Map(inherited.topics.map((t) => [t.id, t] as const));
    const inh: MatRow[] = inherited.refs.map((r) => ({
      key: `shared:${r.id}`,
      ref: r,
      shared: true,
      topicId: r.topic_id ?? null,
      topicLabel: `${r.topic_id ? inhTopicMap.get(r.topic_id)?.name ?? '公共主题' : '公共资料'} · 主体在主项目`,
      note: meta.notes[`shared:ref:${r.id}`] ?? '',
      nodeKey: `shared:ref:${r.id}`,
      openTodos: 0,
    }));
    return [...own, ...inh];
  }, [ownRefs, inherited, meta, topics, todoCounts]);

  const filtered = useMemo<MatRow[]>(() => {
    const s = dq.trim().toLowerCase();
    return rows.filter((r) => {
      if (topicF === '__inbox' && (r.shared || r.topicId !== null)) return false;
      if (topicF === '__shared' && !r.shared) return false;
      if (topicF.startsWith('topic:') && (r.shared || r.topicId !== topicF.slice('topic:'.length))) {
        return false;
      }
      if (onlyTodo && (r.shared || r.openTodos <= 0)) return false;
      if (!s) return true;
      return (
        r.ref.name.toLowerCase().includes(s) ||
        r.ref.path.toLowerCase().includes(s) ||
        r.topicLabel.toLowerCase().includes(s) ||
        r.note.toLowerCase().includes(s) ||
        (!r.shared && contentHits.has(r.ref.id))
      );
    });
  }, [rows, dq, topicF, onlyTodo, contentHits]);

  const checklistRows = useMemo(() => rows.filter((r) => !r.shared), [rows]);

  const runIndex = async (force: boolean) => {
    if (!desktop.isElectron) {
      message.info('浏览器预览模式不支持建立文件全文索引');
      return;
    }
    setIndexing(true);
    try {
      const s = await indexProjectFiles(project.id, { force });
      bump();
      message.success(
        s.indexed > 0
          ? `全文索引完成：新建 ${s.indexed} 个${s.failed ? `，${s.failed} 个无法提取文字` : ''}`
          : s.failed > 0
            ? `没有新的可索引文件（${s.failed} 个无法提取文字）`
            : '全文索引已是最新',
      );
    } catch (e) {
      message.error('建立全文索引失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setIndexing(false);
    }
  };

  const moveRow = (row: MatRow, dir: -1 | 1) => {
    const siblings = ownRefs.filter((r) => (r.topic_id ?? null) === (row.ref.topic_id ?? null));
    const idx = siblings.findIndex((r) => r.id === row.ref.id);
    const swap = idx + dir;
    if (idx < 0 || swap < 0 || swap >= siblings.length) return;
    const ids = siblings.map((r) => r.id);
    const a = ids[idx];
    ids[idx] = ids[swap];
    ids[swap] = a;
    reorderFileRefs(ids);
    clearCanvasPositionsFor(project.id, ids.map((id) => `ref:${id}`));
    bump();
  };

  const addBatchTodos = () => {
    const title = batchTitle.trim();
    if (!title) {
      message.warning('请先填写要记的待办内容');
      return;
    }
    const ids = ownRefs.filter((r) => checkSel[r.id]).map((r) => r.id);
    if (!ids.length) {
      message.warning('请先勾选要记待办的文件');
      return;
    }
    for (const id of ids) createFileTodo(project.id, id, title);
    setCheckSel({});
    setBatchTitle('');
    bump();
    message.success(`已给 ${ids.length} 个文件各记一条待办`);
  };

  // ---------------- 文件操作 ----------------
  const openPathByString = async (p: string) => {
    if (!desktop.isElectron) {
      message.info('浏览器预览模式不支持打开本地文件');
      return;
    }
    const r = await desktop.openPath(p);
    if (!r.ok) message.warning('无法打开：' + (r.error ?? '路径不存在'));
  };

  const openFile = async (row: MatRow) => {
    if (!desktop.isElectron) {
      message.info('浏览器预览模式不支持打开本地文件');
      return;
    }
    const resolved = await resolveFileRefPath(row.ref);
    if (!resolved.ok || !resolved.path) {
      message.warning(resolved.error || '无法获取文件');
      return;
    }
    const r = await desktop.openPath(resolved.path);
    if (!r.ok) message.warning('无法打开：' + (r.error ?? '路径不存在'));
  };

  const previewRowFile = async (row: MatRow) => {
    const resolved = await resolveFileRefPath(row.ref);
    if (!resolved.ok || !resolved.path) {
      message.warning(resolved.error || '无法获取文件');
      return;
    }
    setPreview({ open: true, path: resolved.path, name: row.ref.name });
  };

  const addFiles = async (kind: 'files' | 'folders') => {
    if (!desktop.isElectron) {
      message.info('浏览器预览模式无法打开系统文件对话框，请在画布的属性面板中手动添加文件引用');
      return;
    }
    const topicId = topicF.startsWith('topic:') ? topicF.slice('topic:'.length) : null;
    const picked = kind === 'folders' ? await desktop.pickFolders() : await desktop.pickFiles();
    if (!picked.length) return;
    const res = addPickedRefs(project.id, topicId, picked);
    if (res.added) {
      message.success(`已关联 ${res.added} 项${res.skipped ? `（跳过重复 ${res.skipped} 项）` : ''}`);
    } else {
      message.info('所选文件都已关联在本项目中');
    }
    bump();
    // 新加入的文件在后台补建全文索引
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

  const relink = async (ref: FileRef) => {
    if (!desktop.isElectron) {
      message.info('浏览器预览模式不支持重新关联本地文件');
      return;
    }
    const picked = await desktop.pickFiles();
    if (!picked.length) return;
    applyRelink(ref, picked[0]);
    message.success('已重新关联到：' + picked[0].path);
    bump();
  };

  const goCanvasNode = (row: MatRow) => {
    navigate(`/projects/${project.id}?tab=canvas&node=${encodeURIComponent(row.nodeKey)}`);
  };

  const columns: ColumnsType<MatRow> = [
    {
      title: '资料名称',
      width: 280,
      render: (_, row) => {
        const snippet = contentHits.get(row.ref.id);
        return (
          <div className="mat-name-cell">
            <span className="mat-icon">{row.ref.is_dir ? <FolderOutlined /> : <FileOutlined />}</span>
            <div className="mat-name-text">
              <div className="mat-name">
                {row.ref.name}
                {row.shared ? (
                  <Tag color="orange" className="ml6">
                    公共
                  </Tag>
                ) : null}
                {row.openTodos > 0 ? (
                  <Tag color="orange" className="ml6">
                    待办 {row.openTodos}
                  </Tag>
                ) : null}
              </div>
              {row.note ? <div className="mat-sub">备注：{row.note}</div> : null}
              {snippet ? <div className="mat-sub">内容命中：{snippet}</div> : null}
              {row.shared ? <div className="mat-sub">继承自主项目的公共资料</div> : null}
            </div>
          </div>
        );
      },
    },
    {
      title: '所属主题',
      width: 150,
      render: (_, row) => (
        <Tag color={row.shared ? 'orange' : row.topicLabel.startsWith('收集箱') ? 'default' : 'blue'}>
          {row.topicLabel}
        </Tag>
      ),
    },
    {
      title: '本机路径',
      render: (_, row) => (
        <Typography.Text className="mat-path" ellipsis={{ tooltip: row.ref.path }} copyable={{ text: row.ref.path }}>
          {row.ref.path}
        </Typography.Text>
      ),
    },
    {
      title: '大小',
      width: 84,
      render: (_, row) => (row.ref.is_dir ? '—' : formatBytes(row.ref.size)),
    },
    {
      title: '修改时间',
      width: 142,
      render: (_, row) =>
        row.ref.modified ? formatDateTime(new Date(row.ref.modified).toISOString()) : '—',
    },
    {
      title: '状态',
      width: 128,
      render: (_, row) => {
        if (row.shared && !row.ref.storage_path) return <Tag>公共</Tag>;
        const e = existsMap[row.ref.id];
        if (row.ref.storage_path) {
          if (e === true) return (
            <Space size={4} wrap>
              <Tag color="green">存在</Tag>
              <Tag color="blue">已同步</Tag>
            </Space>
          );
          return (
            <Space size={4} wrap>
              <Tag color="blue">服务器已有</Tag>
            </Space>
          );
        }
        if (e === undefined) return <Tag>未检查</Tag>;
        return e ? <Tag color="green">存在</Tag> : <Tag color="red">已丢失</Tag>;
      },
    },
    {
      title: '操作',
      width: 280,
      render: (_, row) => (
        <Space size={0}>
          {!row.ref.is_dir && (
            <Tooltip title="预览文件（图片 / PDF / Excel / Word·PPT 文本 / DXF / 文本）">
              <Button
                type="text"
                size="small"
                icon={<EyeOutlined />}
                onClick={() => void previewRowFile(row)}
              />
            </Tooltip>
          )}
          <Tooltip title="用系统程序打开">
            <Button type="text" size="small" icon={<FolderOpenOutlined />} onClick={() => void openFile(row)} />
          </Tooltip>
          <Tooltip title="在画布中定位">
            <Button type="text" size="small" icon={<ApartmentOutlined />} onClick={() => goCanvasNode(row)} />
          </Tooltip>
          {!row.shared && (
            <>
              <Tooltip title="给这个文件记一件待办">
                <Button
                  type="text"
                  size="small"
                  icon={<CheckSquareOutlined />}
                  onClick={() => setTodoPrompt({ open: true, refId: row.ref.id, title: row.ref.name })}
                />
              </Tooltip>
              <Tooltip title="上移">
                <Button type="text" size="small" icon={<ArrowUpOutlined />} onClick={() => moveRow(row, -1)} />
              </Tooltip>
              <Tooltip title="下移">
                <Button type="text" size="small" icon={<ArrowDownOutlined />} onClick={() => moveRow(row, 1)} />
              </Tooltip>
              <Tooltip title="重新关联文件位置（文件被移动或改名后）">
                <Button type="text" size="small" icon={<LinkOutlined />} onClick={() => void relink(row.ref)} />
              </Tooltip>
              <Popconfirm
                title="移除引用？"
                description="只从项目里移除引用，电脑上的文件不会被删除。可在「回收站」恢复。"
                okText="移除"
                cancelText="取消"
                onConfirm={() => {
                  deleteFileRef(row.ref.id);
                  bump();
                  message.success('引用已移除');
                }}
              >
                <Tooltip title="移除引用">
                  <Button type="text" size="small" danger icon={<DeleteOutlined />} />
                </Tooltip>
              </Popconfirm>
            </>
          )}
        </Space>
      ),
    },
  ];

  // ---------------- 版本组 ----------------
  const [vgPrompt, setVgPrompt] = useState<{
    open: boolean;
    mode: 'new' | 'rename';
    groupId?: string;
    defaultValue: string;
  }>({ open: false, mode: 'new', defaultValue: '' });

  const onVgPromptOk = (name: string) => {
    if (vgPrompt.mode === 'new') {
      createVersionGroup(project.id, name);
    } else if (vgPrompt.groupId) {
      renameVersionGroup(vgPrompt.groupId, name);
    }
    setVgPrompt((p) => ({ ...p, open: false }));
    bump();
  };

  const renderGroup = (g: VersionGroup) => {
    const finalMember = g.members.find((m) => m.status === 'final');
    const available = ownRefs.filter((r) => !g.members.some((m) => m.path === r.path));
    return (
      <div className="vg-card" key={g.id}>
        <div className="vg-head">
          <div className="vg-title">
            <Tag color="purple">版本组</Tag>
            <b>{g.name}</b>
            <span className="vg-sub">
              {g.members.length} 个版本{finalMember ? ` · 定稿：${finalMember.name}` : ''}
            </span>
          </div>
          <Space size={4}>
            <Button size="small" onClick={() => setVgPrompt({ open: true, mode: 'rename', groupId: g.id, defaultValue: g.name })}>
              重命名
            </Button>
            <Popconfirm
              title="删除这个版本组？"
              description="只删除版本关系，不删除电脑上的文件。"
              okText="删除"
              cancelText="取消"
              onConfirm={() => {
                deleteVersionGroup(g.id);
                bump();
                message.success('版本组已删除');
              }}
            >
              <Button size="small" danger>
                删除
              </Button>
            </Popconfirm>
          </Space>
        </div>
        {g.members.length === 0 ? (
          <div className="vg-empty">还没有版本文件，从下方把文件引用加入这个版本组。</div>
        ) : (
          <div className="vg-members">
            {g.members.map((m) => (
              <div key={m.id} className="vg-row">
                <span className="vg-name" title={m.path}>
                  {m.name}
                </span>
                <span className="vg-meta">
                  {formatBytes(m.size)} · {m.modified ? formatDateTime(new Date(m.modified).toISOString()) : '—'}
                </span>
                <Select
                  size="small"
                  style={{ width: 88 }}
                  value={m.status}
                  onChange={(v) => {
                    setVersionMemberStatus(m.id, v as 'draft' | 'final' | 'archived');
                    bump();
                    message.success(v === 'final' ? `已把「${m.name}」设为定稿` : '版本状态已更新');
                  }}
                  options={[
                    { value: 'draft', label: '草稿' },
                    { value: 'final', label: '定稿' },
                    { value: 'archived', label: '归档' },
                  ]}
                />
                <Tooltip title="预览文件（图片 / PDF / Excel / DXF / 文本）">
                  <button
                    type="button"
                    className="icon-btn"
                    onClick={() => setPreview({ open: true, path: m.path, name: m.name })}
                  >
                    <EyeOutlined />
                  </button>
                </Tooltip>
                <Tooltip title="用系统程序打开">
                  <button type="button" className="icon-btn" onClick={() => void openPathByString(m.path)}>
                    <FolderOpenOutlined />
                  </button>
                </Tooltip>
                <Popconfirm
                  title="从版本组移除这个文件？"
                  okText="移除"
                  cancelText="取消"
                  onConfirm={() => {
                    removeVersionMember(m.id);
                    bump();
                  }}
                >
                  <button type="button" className="icon-btn icon-danger">
                    <DeleteOutlined />
                  </button>
                </Popconfirm>
              </div>
            ))}
          </div>
        )}
        <div className="vg-add">
          <Select
            size="small"
            showSearch
            optionFilterProp="label"
            placeholder="从本项目的文件引用中选择加入版本…"
            style={{ width: 320 }}
            value={undefined}
            onChange={(refId: string) => {
              const ref = ownRefs.find((r) => r.id === refId);
              if (!ref) return;
              const memberId = addVersionMember(g.id, project.id, {
                path: ref.path,
                name: ref.name,
                size: ref.size,
                modified: ref.modified,
                fingerprint: ref.fingerprint,
              });
              if (!memberId) message.info('该文件已在这个版本组中');
              bump();
            }}
            options={available.map((r) => ({ value: r.id, label: r.name }))}
            notFoundContent="没有可添加的文件引用"
          />
        </div>
      </div>
    );
  };

  return (
    <div className="tab-scroll">
      <div className="mat-toolbar">
        <Input
          allowClear
          prefix={<SearchOutlined />}
          placeholder="搜索资料名称 / 路径 / 主题 / 备注 / 文件内容"
          style={{ width: 320 }}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <Select
          style={{ width: 190 }}
          value={topicF}
          onChange={(v) => setTopicF(v)}
          options={[
            { value: 'all', label: '全部资料' },
            { value: '__inbox', label: '收集箱（未分类）' },
            ...topics.map((t) => ({ value: `topic:${t.id}`, label: t.name })),
            ...(inherited.refs.length ? [{ value: '__shared', label: '公共资料（继承自主项目）' }] : []),
          ]}
        />
        <Checkbox checked={onlyTodo} onChange={(e) => setOnlyTodo(e.target.checked)}>
          只看要做的
        </Checkbox>
        <Button icon={<FileAddOutlined />} onClick={() => void addFiles('files')}>
          添加文件
        </Button>
        <Button icon={<FolderAddOutlined />} onClick={() => void addFiles('folders')}>
          添加文件夹
        </Button>
        {isElectron && (
          <Button icon={<ReloadOutlined />} onClick={() => setCheckTick((t) => t + 1)}>
            检查文件状态
          </Button>
        )}
        <Button icon={<CheckSquareOutlined />} onClick={() => setChecklistOpen(true)}>
          清单表
        </Button>
        <Tooltip title="把 PDF / Word / Excel / PPT / DXF / 文本里的正文提取出来，用于按内容搜索">
          <Button icon={<SyncOutlined spin={indexing} />} loading={indexing} onClick={() => void runIndex(false)}>
            全文索引 {indexedCount}/{indexableCount}
          </Button>
        </Tooltip>
        <span className="mat-count">
          共 {rows.length} 条{filtered.length !== rows.length ? `，显示 ${filtered.length} 条` : ''}
        </span>
      </div>

      {rows.length === 0 ? (
        <div className="empty-wrap">
          <Empty description="这个项目还没有关联任何文件资料">
            <Button type="primary" icon={<FileAddOutlined />} onClick={() => void addFiles('files')}>
              添加文件
            </Button>
          </Empty>
        </div>
      ) : (
        <Table<MatRow>
          rowKey="key"
          size="small"
          columns={columns}
          dataSource={filtered}
          pagination={{ pageSize: 15, hideOnSinglePage: true, showTotal: (n) => `共 ${n} 条` }}
          locale={{ emptyText: '没有匹配的资料' }}
          scroll={{ x: 1120 }}
        />
      )}

      <div className="vg-section">
        <div className="vg-section-head">
          <div>
            <h3>版本组</h3>
            <span className="section-caption-inline">
              同一份文档的多个文件（v1、修改稿、最终版…）归为一组，标出「定稿」，每组最多一个定稿
            </span>
          </div>
          <Button icon={<PlusOutlined />} onClick={() => setVgPrompt({ open: true, mode: 'new', defaultValue: '' })}>
            新建版本组
          </Button>
        </div>
        {groups.length === 0 ? (
          <div className="vg-empty-line">还没有版本组。把同一定稿的不同版本归到一组，方便分辨哪个是定稿。</div>
        ) : (
          <div className="vg-list">{groups.map(renderGroup)}</div>
        )}
      </div>

      <PromptDialog
        open={vgPrompt.open}
        title={vgPrompt.mode === 'new' ? '新建版本组' : '重命名版本组'}
        defaultValue={vgPrompt.defaultValue}
        placeholder="例如：总平面图、可研报告"
        onCancel={() => setVgPrompt((p) => ({ ...p, open: false }))}
        onOk={onVgPromptOk}
      />

      <PromptDialog
        open={todoPrompt.open}
        title={`给「${todoPrompt.title}」记一件待办`}
        defaultValue=""
        placeholder="要办的事，例如：核对这条图纸的编号与版本"
        okText="记下待办"
        onCancel={() => setTodoPrompt({ open: false, title: '' })}
        onOk={(v) => {
          if (todoPrompt.refId) createFileTodo(project.id, todoPrompt.refId, v);
          setTodoPrompt({ open: false, title: '' });
          bump();
          message.success('文件待办已添加');
        }}
      />

      <Modal
        open={checklistOpen}
        title="文件待办清单"
        footer={null}
        width={780}
        onCancel={() => setChecklistOpen(false)}
        destroyOnClose
      >
        <div className="cv-muted" style={{ marginBottom: 8, fontSize: 12 }}>
          勾选一批文件（本项目共 {checklistRows.length} 个文件），可以给它们各记一条相同的待办；下面的文件待办可以直接勾选完成。
        </div>
        <div className="mat-checklist">
          {checklistRows.map((row) => (
            <label key={row.key} className="mat-checklist-row">
              <Checkbox
                checked={!!checkSel[row.ref.id]}
                onChange={(e) => setCheckSel((prev) => ({ ...prev, [row.ref.id]: e.target.checked }))}
              />
              <span className="mat-checklist-name">{row.ref.name}</span>
              {row.openTodos > 0 ? <Tag color="orange">待办 {row.openTodos}</Tag> : <Tag>{row.topicLabel}</Tag>}
            </label>
          ))}
          {checklistRows.length === 0 && <div className="cv-muted">这个项目还没有关联文件</div>}
        </div>
        <Space style={{ marginTop: 10, width: '100%' }}>
          <Input
            value={batchTitle}
            onChange={(e) => setBatchTitle(e.target.value)}
            placeholder="给勾选的文件各记一条待办，例如：送审前核对版本"
            style={{ flex: 1 }}
            onPressEnter={addBatchTodos}
          />
          <Button type="primary" onClick={addBatchTodos}>
            给勾选文件各记一条
          </Button>
        </Space>
        <div className="cv-outline-section" style={{ marginTop: 14 }}>
          文件待办（当前项目共 {allTodos.length} 条）
        </div>
        {allTodos.map((t) => (
          <div key={t.id} className="mat-checklist-row">
            <Checkbox
              checked={!!t.done}
              onChange={(e) => {
                toggleTodo(t.id, e.target.checked);
                bump();
              }}
            />
            <span className={t.done ? 'is-done' : undefined} style={{ flex: 1 }}>
              {t.title}
            </span>
            <span className="cv-muted">{t.file_name ?? '（文件已移除）'}</span>
            <Button
              type="text"
              size="small"
              danger
              icon={<DeleteOutlined />}
              onClick={() => {
                deleteTodo(t.id);
                bump();
              }}
            />
          </div>
        ))}
        {allTodos.length === 0 && <div className="cv-muted">还没有文件待办</div>}
      </Modal>

      <FilePreviewModal
        open={preview.open}
        path={preview.path}
        name={preview.name}
        onClose={() => setPreview((p) => ({ ...p, open: false }))}
      />
    </div>
  );
}
