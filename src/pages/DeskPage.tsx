import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  App,
  Button,
  Card,
  Empty,
  Input,
  Modal,
  Select,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import {
  ArrowLeftOutlined,
  DeleteOutlined,
  FileAddOutlined,
  FolderOpenOutlined,
  MobileOutlined,
  PlusOutlined,
  ReloadOutlined,
  SearchOutlined,
  SendOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import { desktop } from '../desktop';
import type { DeskItem, DeskState } from '../env';
import { addFileRef, listProjects, listTopics } from '../db/repo';
import { formatBytes, formatDateTime } from '../utils';

const EMPTY: DeskState = { ok: true, items: [], totalSize: 0, watchDirs: [], autoCollect: false, deskDir: '' };

function extLabel(name: string): string {
  const m = /\.([a-zA-Z0-9]{1,6})$/.exec(name || '');
  return m ? m[1].toUpperCase() : 'FILE';
}

export default function DeskPage() {
  const { rev, navigate, bump, isElectron } = useApp();
  const { message, modal } = App.useApp();
  const [state, setState] = useState<DeskState>(EMPTY);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [watchOpen, setWatchOpen] = useState(false);
  const [placeItem, setPlaceItem] = useState<DeskItem | null>(null);
  const [placeProject, setPlaceProject] = useState<string | undefined>(undefined);
  const [placeTopic, setPlaceTopic] = useState<string | null>(null);
  const [noteItem, setNoteItem] = useState<DeskItem | null>(null);
  const [noteText, setNoteText] = useState('');
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [phoneUrls, setPhoneUrls] = useState<string[]>([]);
  const [phoneQr, setPhoneQr] = useState('');
  const [dragOver, setDragOver] = useState(false);
  const autoDetectTried = useRef(false);

  const projects = useMemo(() => listProjects({ parentId: null }), [state.items.length, rev]);
  const topics = useMemo(
    () => (placeProject ? listTopics(placeProject) : []),
    [placeProject, state.items.length],
  );

  const refresh = useCallback(async () => {
    if (!isElectron) return;
    try {
      const s = await desktop.deskList();
      if (s && s.ok && Array.isArray(s.items)) setState(s);
    } catch {
      /* ignore */
    }
  }, [isElectron]);

  useEffect(() => {
    void refresh();
    const off = desktop.onDeskChanged(() => void refresh());
    return off;
  }, [refresh]);

  // 首次打开案头：自动识别微信 / QQ 默认收件文件夹，免去用户自己找路径
  useEffect(() => {
    if (!isElectron || autoDetectTried.current) return;
    if (!state.deskDir) return; // 等首次 list 完成
    autoDetectTried.current = true;
    (async () => {
      try {
        const cur = state.watchDirs;
        const s = await desktop.deskAutoDetectWatchDirs();
        if (s?.ok) {
          setState(s);
          const newly = (s.detected || []).filter((d) => !cur.includes(d.path));
          if (newly.length) {
            const names = [...new Set(newly.map((d) => d.label))].join('、');
            message.info(`已自动找到并加入 ${newly.length} 个收件文件夹（${names}），可在「自动收件」里开启`);
          }
        }
      } catch {
        /* ignore */
      }
    })();
  }, [isElectron, state.deskDir, state.watchDirs, message]);

  // 打开「从手机传」时获取局域网地址并生成二维码
  useEffect(() => {
    if (!phoneOpen) return;
    let alive = true;
    (async () => {
      try {
        const info = await desktop.deskPhoneInfo();
        if (!alive) return;
        setPhoneUrls(info.urls || []);
        const url = (info.urls || [])[0] || '';
        if (url) {
          const mod = await import('qrcode');
          const dataUrl = await mod.default.toDataURL(url, { width: 220, margin: 1 });
          if (alive) setPhoneQr(dataUrl);
        } else {
          setPhoneQr('');
        }
      } catch {
        /* ignore */
      }
    })();
    return () => {
      alive = false;
    };
  }, [phoneOpen]);

  const filtered = useMemo(() => {
    const kw = q.trim().toLowerCase();
    if (!kw) return state.items;
    return state.items.filter(
      (it) =>
        it.name.toLowerCase().includes(kw) ||
        (it.note || '').toLowerCase().includes(kw) ||
        (it.sourceLabel || '').toLowerCase().includes(kw),
    );
  }, [state.items, q]);

  /** 只有返回了完整案头状态时才更新界面（取消选择文件返回 {ok:false,canceled:true}，不能直接 setState 否则会白屏） */
  const applyDeskState = (s: DeskState | null | undefined) => {
    if (s && s.ok && Array.isArray(s.items)) setState(s);
  };

  const addFiles = async () => {
    if (!isElectron) {
      message.info('浏览器预览模式不支持案头功能，请在桌面版使用');
      return;
    }
    setBusy(true);
    try {
      const s = await desktop.deskAddFiles();
      applyDeskState(s);
      if (s?.added) message.success(`已添加 ${s.added} 个文件到案头`);
    } catch (e) {
      message.error('添加失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusy(false);
    }
  };

  const removeOne = (it: DeskItem) => {
    modal.confirm({
      title: '从案头删除？',
      content: `会删除案头里的副本「${it.name}」，你原来位置的文件不受影响。`,
      okText: '删除',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        applyDeskState(await desktop.deskRemove(it.id));
      },
    });
  };

  const clearAll = () => {
    if (!state.items.length) return;
    modal.confirm({
      title: '清空案头？',
      content: `将删除案头里的全部 ${state.items.length} 个文件副本（原始位置的文件不受影响）。`,
      okText: '清空',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        applyDeskState(await desktop.deskClear());
        message.success('案头已清空');
      },
    });
  };

  const openPlace = (it: DeskItem) => {
    setPlaceItem(it);
    setPlaceProject(undefined);
    setPlaceTopic(null);
  };

  const doPlace = async () => {
    if (!placeItem) return;
    if (!placeProject) {
      message.warning('请选择要放进哪个项目');
      return;
    }
    const proj = projects.find((p) => p.id === placeProject);
    if (!proj) return;
    const r = await desktop.deskPlaceToProject({ id: placeItem.id, projectName: proj.name });
    if (!r.ok || !r.path) {
      message.error(r.error || '放进项目失败');
      return;
    }
    addFileRef(proj.id, placeTopic, {
      path: r.path,
      name: r.name || placeItem.name,
      size: placeItem.size,
      modified: Date.now(),
    });
    bump();
    await refresh();
    message.success(`已放进项目「${proj.name}」${placeTopic ? '的主题' : '的收集箱'}`);
    setPlaceItem(null);
  };

  const onDropFiles = async (e: React.DragEvent) => {
    e.preventDefault();
    setDragOver(false);
    if (!isElectron) return;
    const files = Array.from(e.dataTransfer.files || []);
    const paths = files.map((f) => desktop.getPathForFile(f)).filter((p) => !!p);
    if (!paths.length) {
      message.warning('没有识别到拖入的文件');
      return;
    }
    const s = await desktop.deskAddPaths(paths);
    applyDeskState(s);
    if (s?.added) message.success(`已拖入 ${s.added} 个文件到案头`);
    else if (s?.ok) message.warning('没有添加成功：案头只接收文件，文件夹请先压缩或打开后拖入其中的文件');
  };

  const saveNote = async () => {
    if (!noteItem) return;
    applyDeskState(await desktop.deskSetNote(noteItem.id, noteText));
    setNoteItem(null);
    message.success('备注已保存');
  };

  return (
    <div
      className="page"
      style={{ position: 'relative' }}
      onDragOver={(e) => {
        e.preventDefault();
        if (isElectron) setDragOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target) setDragOver(false);
      }}
      onDrop={(e) => void onDropFiles(e)}
    >
      {dragOver ? (
        <div className="desk-drop-mask">
          <div>松开鼠标，把文件放进案头</div>
        </div>
      ) : null}
      <div className="page-head">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <Button type="text" icon={<ArrowLeftOutlined />} onClick={() => navigate('/')} />
          <div>
            <h2 className="page-title" style={{ marginBottom: 0 }}>
              案头
            </h2>
            <div className="page-sub">
              统一收集中转临时文件：来自手动添加、自动收件文件夹或手机传过来的文件，先放这里，再放进项目
            </div>
          </div>
        </div>
        <Space wrap>
          <Button icon={<FileAddOutlined />} loading={busy} onClick={() => void addFiles()}>
            添加文件
          </Button>
          <Button icon={<MobileOutlined />} disabled={!isElectron} onClick={() => setPhoneOpen(true)}>
            从手机传
          </Button>
          <Button icon={<FolderOpenOutlined />} disabled={!isElectron} onClick={() => setWatchOpen(true)}>
            自动收件
          </Button>
          <Button danger icon={<DeleteOutlined />} disabled={!state.items.length} onClick={clearAll}>
            清空…
          </Button>
        </Space>
      </div>

      <Card size="small" style={{ marginBottom: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <Tag color={state.autoCollect ? 'blue' : 'default'}>
            {state.autoCollect ? `自动收件中 · ${state.watchDirs.length} 个文件夹` : '自动收件未开启'}
          </Tag>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            共 {state.items.length} 个文件 · 占用 {formatBytes(state.totalSize)} · 存在{' '}
            {state.deskDir || '本机数据目录/desk'}
          </Typography.Text>
          {state.watchDirs.length > 0 ? (
            <Button size="small" type="link" onClick={() => setWatchOpen(true)}>
              管理收件文件夹
            </Button>
          ) : null}
          <div style={{ marginLeft: 'auto', display: 'flex', gap: 8, alignItems: 'center' }}>
            <Input
              allowClear
              prefix={<SearchOutlined />}
              placeholder="搜索文件名 / 备注 / 来源"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              style={{ width: 240 }}
            />
            <Tooltip title="刷新">
              <Button icon={<ReloadOutlined />} onClick={() => void refresh()} />
            </Tooltip>
          </div>
        </div>
      </Card>

      <Card size="small">
        <Table<DeskItem>
          rowKey="id"
          size="small"
          dataSource={filtered}
          pagination={{ pageSize: 20, hideOnSinglePage: true }}
          locale={{
            emptyText: (
              <Empty
                image={Empty.PRESENTED_IMAGE_SIMPLE}
                description={
                  isElectron
                    ? '案头还是空的：点右上角「添加文件」，或开启「自动收件」自动收集微信 / QQ / 下载文件夹里的新文件'
                    : '浏览器预览模式不支持案头功能，请在桌面版使用'
                }
              />
            ),
          }}
          columns={[
            {
              title: '名称',
              dataIndex: 'name',
              render: (_, it) => (
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <div className="desk-file-badge">{extLabel(it.name)}</div>
                  <div style={{ minWidth: 0 }}>
                    <a
                      style={{ fontWeight: 600, wordBreak: 'break-all' }}
                      onClick={async () => {
                        const r = await desktop.deskOpenItem(it.id);
                        if (!r.ok) message.error(r.error || '打开失败');
                      }}
                    >
                      {it.name}
                    </a>
                    {it.note ? (
                      <div style={{ color: 'var(--text-muted)', fontSize: 12 }}>备注：{it.note}</div>
                    ) : null}
                  </div>
                </div>
              ),
            },
            {
              title: '来源',
              dataIndex: 'sourceLabel',
              width: 170,
              render: (v: string) => (
                <span style={{ color: 'var(--text-muted)', fontSize: 12 }}>
                  <i
                    style={{
                      display: 'inline-block',
                      width: 6,
                      height: 6,
                      borderRadius: 999,
                      background: '#94a3b8',
                      marginRight: 6,
                    }}
                  />
                  {v || '自己放的'}
                </span>
              ),
            },
            {
              title: '大小',
              dataIndex: 'size',
              width: 100,
              render: (v: number) => <span style={{ color: 'var(--text-muted)' }}>{formatBytes(v)}</span>,
            },
            {
              title: '收到时间',
              dataIndex: 'createdAt',
              width: 150,
              render: (v: string) => <span style={{ color: 'var(--text-muted)' }}>{formatDateTime(v)}</span>,
            },
            {
              title: '操作',
              width: 260,
              render: (_, it) => (
                <Space size={4} wrap>
                  <Button size="small" type="primary" icon={<SendOutlined />} onClick={() => openPlace(it)}>
                    放进项目…
                  </Button>
                  <Button
                    size="small"
                    onClick={() => {
                      setNoteItem(it);
                      setNoteText(it.note || '');
                    }}
                  >
                    备注
                  </Button>
                  <Button
                    size="small"
                    onClick={async () => {
                      await desktop.deskShowItem(it.id);
                    }}
                  >
                    定位
                  </Button>
                  <Button size="small" danger icon={<DeleteOutlined />} onClick={() => removeOne(it)} />
                </Space>
              ),
            },
          ]}
        />
      </Card>

      {/* 自动收件设置 */}
      <Modal
        open={watchOpen}
        title="自动收件设置"
        onCancel={() => setWatchOpen(false)}
        footer={
          <Space>
            <Button onClick={() => setWatchOpen(false)}>关闭</Button>
            <Button
              onClick={async () => {
                const s = await desktop.deskAutoDetectWatchDirs(true);
                applyDeskState(s);
                const n = s?.detected?.length ?? 0;
                if (n) message.success(`已自动找到并添加 ${n} 个微信 / QQ 收件文件夹`);
                else message.info('没有找到微信 / QQ 的默认收件文件夹，可以手动添加');
              }}
            >
              自动查找微信 / QQ 收件夹
            </Button>
            <Button
              icon={<PlusOutlined />}
              onClick={async () => {
                const s = await desktop.deskPickWatchDirs();
                applyDeskState(s);
              }}
            >
              添加收件文件夹…
            </Button>
          </Space>
        }
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12 }}>
          <Switch
            checked={state.autoCollect}
            onChange={async (v) => {
              const s = await desktop.deskSetAutoCollect(v);
              applyDeskState(s);
              message.success(v ? '已开启自动收件：新收到的文件会自动进入案头' : '已关闭自动收件');
            }}
          />
          <span>开启自动收件</span>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            开启后只收集之后新出现或变化的文件，不会把文件夹里的老文件全部吸进来
          </Typography.Text>
        </div>
        <div style={{ marginBottom: 8, fontWeight: 600 }}>监听的文件夹（例如微信 / QQ 接收文件夹、浏览器下载文件夹）</div>
        {!state.watchDirs.length ? (
          <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="还没有添加收件文件夹" />
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
            {state.watchDirs.map((d) => (
              <div
                key={d}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  padding: '6px 10px',
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                }}
              >
                <span style={{ flex: 1, wordBreak: 'break-all', fontSize: 12 }}>{d}</span>
                <Button
                  size="small"
                  danger
                  type="text"
                  onClick={async () => {
                    const s = await desktop.deskRemoveWatchDir(d);
                    applyDeskState(s);
                  }}
                >
                  移除
                </Button>
              </div>
            ))}
          </div>
        )}
      </Modal>

      {/* 放进项目 */}
      <Modal
        open={!!placeItem}
        title={`放进项目：${placeItem?.name ?? ''}`}
        okText="放进项目"
        cancelText="取消"
        onCancel={() => setPlaceItem(null)}
        onOk={() => void doPlace()}
        okButtonProps={{ disabled: !placeProject }}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
          <div>
            <div style={{ marginBottom: 6 }}>选择项目</div>
            <Select
              style={{ width: '100%' }}
              placeholder="选择项目"
              value={placeProject}
              onChange={(v) => {
                setPlaceProject(v);
                setPlaceTopic(null);
              }}
              options={projects.map((p) => ({ value: p.id, label: `${p.name}${p.code ? `（${p.code}）` : ''}` }))}
              showSearch
              optionFilterProp="label"
            />
          </div>
          <div>
            <div style={{ marginBottom: 6 }}>放到哪个主题（可不选，默认进收集箱）</div>
            <Select
              style={{ width: '100%' }}
              placeholder="收集箱"
              value={placeTopic ?? undefined}
              onChange={(v) => setPlaceTopic(v ?? null)}
              options={topics.map((t) => ({ value: t.id, label: t.name }))}
              allowClear
              disabled={!placeProject}
            />
          </div>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            文件会从案头移动到项目自己的文件夹里并生成资料引用，案头里对应条目会被移除，腾出空间。
          </Typography.Text>
        </div>
      </Modal>


      {/* 从手机传 */}
      <Modal
        open={phoneOpen}
        title="从手机传到案头"
        onCancel={() => setPhoneOpen(false)}
        footer={<Button onClick={() => setPhoneOpen(false)}>关闭</Button>}
      >
        <div style={{ textAlign: 'center' }}>
          <div style={{ color: 'var(--text-muted)', fontSize: 13, marginBottom: 12 }}>
            手机和电脑连同一个 WiFi，用手机相机 / 微信扫下面的二维码，选照片或文件上传，文件会直接进入案头。
          </div>
          {phoneQr ? (
            <img src={phoneQr} alt="手机上传二维码" style={{ width: 220, height: 220 }} />
          ) : (
            <div style={{ color: 'var(--text-muted)', fontSize: 12, padding: 20 }}>
              正在生成二维码…（如果一直没有，请检查网络或手动复制链接）
            </div>
          )}
          {phoneUrls.length ? (
            <div style={{ marginTop: 12, wordBreak: 'break-all' }}>
              {phoneUrls.map((u) => (
                <div key={u} style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 8 }}>
                  <Typography.Text code style={{ fontSize: 12 }}>
                    {u}
                  </Typography.Text>
                  <Button
                    size="small"
                    onClick={async () => {
                      try {
                        await desktop.nearbyCopyText(u);
                        message.success('链接已复制');
                      } catch {
                        /* ignore */
                      }
                    }}
                  >
                    复制
                  </Button>
                </div>
              ))}
            </div>
          ) : (
            <div style={{ color: 'var(--danger, #dc2626)', fontSize: 12, marginTop: 10 }}>
              没有找到局域网地址，请确认电脑已连接 WiFi / 网线
            </div>
          )}
          <div style={{ color: 'var(--text-muted)', fontSize: 12, marginTop: 12 }}>
            手机不用装软件，只走局域网；上传后的文件来源显示为「手机传的」。
          </div>
        </div>
      </Modal>

      {/* 编辑备注 */}
      <Modal
        open={!!noteItem}
        title="案头文件备注"
        okText="保存"
        cancelText="取消"
        onCancel={() => setNoteItem(null)}
        onOk={() => void saveNote()}
      >
        <Input.TextArea
          rows={3}
          value={noteText}
          onChange={(e) => setNoteText(e.target.value)}
          placeholder="例如：待确认是否属于厦门第三东通道、发给业主的版本…"
        />
      </Modal>
    </div>
  );
}
