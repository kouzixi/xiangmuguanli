import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  App,
  Button,
  Card,
  Col,
  Descriptions,
  Input,
  InputNumber,
  Modal,
  Popconfirm,
  Progress,
  Row,
  Space,
  Switch,
  Table,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import {
  ApiOutlined,
  CheckCircleOutlined,
  CloudDownloadOutlined,
  CloudSyncOutlined,
  CloudUploadOutlined,
  CopyOutlined,
  DownloadOutlined,
  ReloadOutlined,
  SaveOutlined,
  SyncOutlined,
  UploadOutlined,
  FolderOutlined,
  FolderOpenOutlined,
  FileOutlined,
} from '@ant-design/icons';
import { desktop } from '../desktop';
import type { UpdateStatus, SyncServerState } from '../env';
import { useApp } from '../app-context';
import {
  clearOutbox,
  getLocalState,
  listLocalState,
  listOutbox,
  outboxTableStats,
  outboxTotal,
  setLocalState,
} from '../db/repo';
import { exportBackup, importBackup, schemaVersion } from '../db/database';
import { cleanupSampleData, detectSampleData } from '../db/projectPackage';
import {
  clearRecentChanges,
  enqueueAllRowsForSync,
  getSyncStatus,
  listRecentChanges,
  parseConnectCode,
  setSyncConfig,
  syncNow,
  SYNC_TABLE_LABEL,
  testSyncConnection,
  type RecentChange,
} from '../db/syncEngine';
import { countPendingUploads, enqueuePendingUploads, getFileProgressList, subscribeFileProgress, type FileProgress } from '../db/fileSync';
import type { OutboxRow } from '../types';
import { formatBytes, formatDateTime, nowIso } from '../utils';
import { SYNC_DEFAULT_PORT } from '../utils/network';

const TBL_LABEL: Record<string, string> = {
  stages: '阶段',
  people: '人员',
  projects: '项目',
  project_members: '项目成员',
  todos: '待办',
  topics: '画布主题',
  file_refs: '文件引用',
  version_groups: '版本组',
  version_members: '版本成员',
  canvas_colors: '画布颜色',
  canvas_notes: '画布备注',
  canvas_positions: '画布位置',
  canvas_collapsed: '画布折叠',
  app_settings: '应用设置',
  quick_notes: '随手记',
  organizations: '单位',
  contacts: '联系人',
  project_contacts: '项目联系人',
  library_items: '资料库',
  project_library: '项目依据',
  knowledge_docs: '知识库',
  project_reviews: '项目审查',
  review_participants: '审查人员',
  deliveries: '交付记录',
  delivery_items: '交付文件',
  web_links: '网址引用',
};

/** 相对时间（最近变更列表用）：刚刚 / 3 分钟前 / 2 小时前 / 昨天以前的绝对时间 */
function relativeTime(iso: string): string {
  if (!iso) return '—';
  const t = dayjs(iso);
  if (!t.isValid()) return iso;
  const sec = dayjs().diff(t, 'second');
  if (sec < 0) return formatDateTime(iso);
  if (sec < 60) return '刚刚';
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day < 30) return `${day} 天前`;
  return formatDateTime(iso);
}

export default function SyncPage() {
  const { rev, bump, info, isElectron } = useApp();
  const { message, modal } = App.useApp();
  const [exporting, setExporting] = useState(false);
  const [schemaVer, setSchemaVer] = useState(0);
  const [update, setUpdate] = useState<UpdateStatus>({ state: 'idle', message: '' });
  const [checking, setChecking] = useState(false);
  const [srv, setSrv] = useState<SyncServerState | null>(null);
  const [portDraft, setPortDraft] = useState<number>(SYNC_DEFAULT_PORT);
  const [storageDraft, setStorageDraft] = useState('');
  const [shareUnc, setShareUnc] = useState(() => getSyncStatus().shareUnc);
  const [progressList, setProgressList] = useState<FileProgress[]>(() => getFileProgressList());
  const [serverBusy, setServerBusy] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncTick, setSyncTick] = useState(0);
  // 服务端连接二维码
  const [qrOpen, setQrOpen] = useState(false);
  const [qrUrl, setQrUrl] = useState('');
  // 客户端快速接入（粘贴连接码）
  const [connectInput, setConnectInput] = useState('');
  const [quickOpen, setQuickOpen] = useState<boolean>(() => !getSyncStatus().serverUrl);
  const [connecting, setConnecting] = useState(false);

  const status = useMemo(() => getSyncStatus(), [rev]);
  const [serverUrl, setServerUrl] = useState<string>(() => status.serverUrl);
  const [token, setToken] = useState<string>(() => status.token);
  const [autoSync, setAutoSync] = useState<boolean>(() => status.autoSync);
  const [draftsInit, setDraftsInit] = useState(false);

  // 首次读到本地数据库后再同步草稿（react 严格模式下避免初始空值覆盖）
  useEffect(() => {
    if (draftsInit) return;
    const s = getSyncStatus();
    setServerUrl(s.serverUrl);
    setToken(s.token);
    setAutoSync(s.autoSync);
    setShareUnc(s.shareUnc);
    setDraftsInit(true);
  }, [draftsInit]);

  const loadServerState = useCallback(async () => {
    if (!isElectron) return;
    try {
      const s = await desktop.syncServerState();
      setSrv(s);
      setPortDraft(s.configuredPort || SYNC_DEFAULT_PORT);
      setStorageDraft(s.storageRoot || '');
    } catch {
      /* ignore */
    }
  }, [isElectron]);

  useEffect(() => {
    void loadServerState();
  }, [loadServerState]);

  useEffect(() => {
    const off = subscribeFileProgress(() => setProgressList(getFileProgressList()));
    return off;
  }, []);

  // 服务端连接码 → 二维码（本地生成，不联网）
  useEffect(() => {
    let alive = true;
    const code = srv?.connectCode || '';
    if (!qrOpen || !code) {
      setQrUrl('');
      return;
    }
    import('qrcode')
      .then((mod) =>
        mod.default.toDataURL(code, {
          width: 200,
          margin: 1,
          color: { dark: '#252525', light: '#ffffff' },
        }),
      )
      .then((dataUrl) => {
        if (alive) setQrUrl(dataUrl);
      })
      .catch(() => {
        if (alive) setQrUrl('');
      });
    return () => {
      alive = false;
    };
  }, [qrOpen, srv?.connectCode]);

  const pendingFiles = useMemo(() => countPendingUploads(), [rev]);

  useEffect(() => {
    let off: (() => void) | undefined;
    (async () => {
      try {
        setUpdate(await desktop.updateStatus());
        off = desktop.onUpdateStatus((s) => setUpdate(s));
      } catch {
        /* ignore */
      }
    })();
    return () => off?.();
  }, []);

  useEffect(() => {
    try {
      setSchemaVer(schemaVersion());
    } catch {
      setSchemaVer(0);
    }
  }, [rev]);

  const total = useMemo(() => outboxTotal(), [rev]);
  const stats = useMemo(() => outboxTableStats(), [rev]);
  const rows = useMemo(() => listOutbox(80), [rev]);
  const local = useMemo(() => listLocalState(), [rev]);

  const recent = useMemo(() => listRecentChanges(50), [rev, syncTick]);

  const lastResult = useMemo(() => {
    try {
      return JSON.parse(status.lastResult || '{}') as { pushed?: number; pulled?: number; conflicts?: number; skipped?: number };
    } catch {
      return {};
    }
  }, [status.lastResult]);

  const checkUpdate = async () => {
    setChecking(true);
    try {
      const cfg = getSyncStatus();
      const lanBase = cfg.serverUrl || (srv && srv.enabled && srv.port ? `http://127.0.0.1:${srv.port}` : '');
      const r = await desktop.checkForUpdates(lanBase ? { lanUrl: lanBase } : undefined);
      setUpdate(r);
      if (r.state === 'latest') message.success('当前已是最新版本');
      else if (r.state === 'error' || r.state === 'dev') message.info(r.message);
      else message.info(r.message || '已开始检查更新');
    } finally {
      setChecking(false);
    }
  };

  const doExport = async () => {
    setExporting(true);
    try {
      const r = await exportBackup();
      if (r.ok) message.success('备份已导出：' + (r.path ?? ''));
      else if (!r.canceled) message.error('导出失败');
    } catch (e) {
      message.error('导出失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setExporting(false);
    }
  };

  const doImport = () => {
    modal.confirm({
      title: '导入数据库备份？',
      content: '导入会用备份文件完全替换当前所有数据，且不可撤销。建议先导出一份当前备份。是否继续？',
      okText: '导入并替换',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        const r = await importBackup();
        if (r.ok) {
          message.success('导入成功，正在重新加载…');
          setTimeout(() => window.location.reload(), 600);
        } else if (!r.canceled) {
          message.error(r.error || '导入失败');
        }
      },
    });
  };

  const copy = async (text: string, tip: string) => {
    if (!text) return;
    const r = await desktop.nearbyCopyText(text);
    if (r.ok) message.success(tip);
    else message.error('复制失败：' + (r.error || '未知原因'));
  };

  // ---------------- 服务端操作 ----------------
  const updateServer = async (patch: Partial<{ enabled: boolean; port: number; token: string; dataDir: string; storageRoot: string }>) => {
    if (!isElectron) return;
    setServerBusy(true);
    try {
      const s = await desktop.syncServerUpdate(patch);
      setSrv(s);
      if (s.error) message.warning(s.error);
    } catch (e) {
      message.error('保存服务端设置失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setServerBusy(false);
    }
  };

  const pickServerDataDir = async () => {
    if (!isElectron) return;
    const r = await desktop.syncPickDataDir();
    if (r.ok && r.state) {
      setSrv(r.state);
      message.success('服务端数据目录已更新');
    }
  };

  const pickStorageRoot = async () => {
    if (!isElectron) return;
    const r = await desktop.syncPickStorageRoot();
    if (r.ok && r.state) {
      setSrv(r.state);
      setStorageDraft(r.state.storageRoot || '');
      message.success('共享目录已设置');
    }
  };

  const regenerateToken = () => {
    modal.confirm({
      title: '重新生成同步令牌？',
      content: '重新生成后，其他电脑需要用新令牌重新填写，旧的令牌立即失效。是否继续？',
      okText: '重新生成',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        const s = await desktop.syncGenerateToken();
        setSrv(s);
        message.success('同步令牌已重新生成，请把新令牌发给其他电脑');
      },
    });
  };

  // ---------------- 客户端操作 ----------------
  /** 首次连接成功后提示：以服务器数据为准，清理本机的示例项目 / 示例资料 */
  const maybeCleanupSamples = async () => {
    try {
      if (getLocalState('sync_first_connected')) return;
      const det = detectSampleData();
      if (!det.hasAny) {
        setLocalState('sync_first_connected', nowIso());
        return;
      }
      const segs = [`${det.projects.length} 个示例项目`];
      if (det.libraryItems.length) segs.push(`${det.libraryItems.length} 条示例资料`);
      if (det.contacts.length) segs.push(`${det.contacts.length} 个示例联系人`);
      if (det.organizations.length) segs.push(`${det.organizations.length} 个示例单位`);
      if (det.people.length) segs.push(`${det.people.length} 个示例人员`);
      modal.confirm({
        title: '发现本机还有示例数据',
        content: `本机存在 ${segs.join(' / ')}。是否清理？清理后它们会进回收站，以服务器上的正式项目为准。`,
        okText: '清理示例数据',
        cancelText: '暂不清理',
        onOk: () => {
          try {
            cleanupSampleData();
            bump();
            message.success('已清理示例数据');
          } catch (e) {
            message.error('清理失败：' + (e instanceof Error ? e.message : String(e)));
          }
          setLocalState('sync_first_connected', nowIso());
        },
        onCancel: () => {
          setLocalState('sync_first_connected', nowIso());
        },
      });
    } catch {
      /* ignore */
    }
  };

  /** 连接到一台全新的空服务器时，提示是否把本机全部数据补传上去 */
  const promptEmptyServer = (seq?: number) => {
    if (Number(seq || 0) > 0) return;
    modal.confirm({
      title: '这台服务器还是空的',
      content: '是否把本机现有的项目、人员、资料库、联系人等全部数据上传到这台服务器？如果这是团队已有的服务器，请点「暂不上传」，先同步服务器数据。',
      okText: '全量上传本机数据',
      cancelText: '暂不上传',
      onOk: async () => {
        const r = enqueueAllRowsForSync();
        message.info(`已登记 ${r.total} 条本机记录，开始上传…`);
        await runSync(false);
      },
    });
  };

  /** 粘贴连接码 → 解析 → 写入配置 → 测试连接 */
  const applyConnectCode = async (raw: string) => {
    const parsed = parseConnectCode(raw);
    if (!parsed) {
      message.error('连接码格式不正确');
      return;
    }
    if (!isElectron) {
      message.info('浏览器预览模式不支持同步连接测试');
      return;
    }
    const url = `http://${parsed.host}:${parsed.port}`;
    // 连接码里没带令牌时（如只填了 ip:port），用输入框里已填的令牌
    const tk = parsed.token || token.trim();
    setSyncConfig({ serverUrl: url, token: tk });
    setServerUrl(url);
    setToken(tk);
    bump();
    setConnecting(true);
    try {
      message.info('正在连接…');
      const r = await testSyncConnection(url, tk);
      if (r.ok) {
        message.success('已连接到 ' + (parsed.name || parsed.host));
        await maybeCleanupSamples();
        promptEmptyServer(r.seq);
      } else {
        message.error(r.error || '连接失败');
      }
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setConnecting(false);
    }
  };

  const saveClientConfig = () => {
    setSyncConfig({ serverUrl, token, autoSync, shareUnc });
    bump();
  };

  const testConn = async () => {
    if (!isElectron) {
      message.info('浏览器预览模式不支持同步连接测试');
      return;
    }
    const ta = token.trim();
    setSyncConfig({ serverUrl, token: ta, autoSync, shareUnc });
    bump();
    message.info('正在测试连接…');
    const r = await testSyncConnection(serverUrl, ta);
    if (r.ok) {
      message.success(`连接成功${r.name ? '（' + r.name + '）' : ''}，服务器当前 seq ${r.seq ?? 0}`);
      await maybeCleanupSamples();
      promptEmptyServer(r.seq);
    } else message.error(r.error || '连接失败');
  };

  const runSync = async (pushOnly = false) => {
    if (!isElectron) {
      message.info('浏览器预览模式不支持同步');
      return;
    }
    if (!serverUrl.trim() || !token.trim()) {
      message.warning('请先填写同步服务器地址和同步令牌');
      return;
    }
    setSyncConfig({ serverUrl, token, autoSync, shareUnc });
    setSyncBusy(true);
    try {
      const r = await syncNow({ pushOnly });
      bump();
      setSyncTick((t) => t + 1);
      if (r.ok) {
        void enqueuePendingUploads();
        message.success(
          `同步完成：上传 ${r.pushed} 条，下载 ${r.pulled} 条${r.conflicts ? `，保留本地较新版本 ${r.conflicts} 条` : ''}`,
        );
      } else {
        message.error('同步失败：' + (r.error || '未知错误'));
      }
    } catch (e) {
      message.error('同步失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setSyncBusy(false);
    }
  };

  const columns: ColumnsType<OutboxRow> = [
    {
      title: '表',
      width: 160,
      render: (_, r) => (
        <span>
          <Tag color="blue">{TBL_LABEL[r.tbl] ?? r.tbl}</Tag>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {r.tbl}
          </Typography.Text>
        </span>
      ),
    },
    {
      title: '记录 ID',
      render: (_, r) => (
        <Typography.Text code copyable={{ text: r.row_id }} style={{ fontSize: 12 }}>
          {r.row_id}
        </Typography.Text>
      ),
    },
    {
      title: '变更时间',
      width: 180,
      render: (_, r) => formatDateTime(r.changed_at),
    },
    {
      title: '状态',
      width: 100,
      render: () => <Tag color="processing">待上传</Tag>,
    },
  ];

  const recentColumns: ColumnsType<RecentChange> = [
    {
      title: '时间',
      width: 110,
      render: (_, r) => (
        <Tooltip title={r.changedAt ? formatDateTime(r.changedAt) : ''}>
          <span>{relativeTime(r.changedAt)}</span>
        </Tooltip>
      ),
    },
    {
      title: '设备',
      width: 150,
      render: (_, r) => <span>{r.deviceName || (r.deviceId || '').slice(0, 6) || '—'}</span>,
    },
    {
      title: '类型',
      width: 110,
      render: (_, r) => <Tag color="geekblue">{SYNC_TABLE_LABEL[r.tbl] ?? r.tbl}</Tag>,
    },
    {
      title: '内容',
      render: (_, r) => (
        <Typography.Text ellipsis={{ tooltip: r.title || '（无标题）' }} style={{ maxWidth: 620 }}>
          {r.title || '（无标题）'}
        </Typography.Text>
      ),
    },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2 className="page-title">同步队列</h2>
          <div className="page-sub">
            局域网自建同步服务：一台常开电脑开启「同步服务端」，其他电脑填地址和令牌即可双向同步所有项目数据
          </div>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => { bump(); void loadServerState(); }}>
            刷新
          </Button>
          <Button icon={<UploadOutlined />} disabled={!isElectron} onClick={doImport}>
            导入数据库备份
          </Button>
          <Button icon={<DownloadOutlined />} loading={exporting} disabled={!isElectron} onClick={() => void doExport()}>
            导出数据库备份
          </Button>
        </Space>
      </div>

      <Row gutter={[14, 14]}>
        {/* ---------- 客户端：同步到服务器 ---------- */}
        <Col xs={24} lg={12}>
          <Card
            size="small"
            title={
              <span>
                <CloudSyncOutlined /> 同步到服务器
                {status.serverUrl && status.token ? <Tag color="green" style={{ marginLeft: 8 }}>已配置</Tag> : <Tag style={{ marginLeft: 8 }}>未配置</Tag>}
              </span>
            }
          >
            {/* ---- 快速接入（粘贴连接码） ---- */}
            <div
              style={{
                background: quickOpen ? '#f0f7ff' : '#fafafa',
                border: quickOpen ? '1px solid #91caff' : '1px solid #f0f0f0',
                borderRadius: 6,
                padding: quickOpen ? '10px 12px' : '6px 10px',
                marginBottom: 10,
              }}
            >
              {quickOpen ? (
                <>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
                    <b>快速接入</b>
                    {status.serverUrl ? (
                      <Button type="link" size="small" onClick={() => setQuickOpen(false)}>
                        收起
                      </Button>
                    ) : null}
                  </div>
                  <Input.Search
                    value={connectInput}
                    onChange={(e) => setConnectInput(e.target.value)}
                    onSearch={(v) => void applyConnectCode(v)}
                    placeholder="粘贴连接码，例如 xjjt://sync?host=192.168.x.x&port=8787&token=…"
                    enterButton="接入"
                    loading={connecting}
                    allowClear
                  />
                  <div className="cv-muted" style={{ fontSize: 12, marginTop: 6 }}>
                    也可以用手机扫描服务端电脑上的二维码，把识别出的文字粘贴到这里
                  </div>
                </>
              ) : (
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                  <b>快速接入</b>
                  <span className="cv-muted" style={{ fontSize: 12 }}>
                    已配置服务器；可粘贴新连接码覆盖
                  </span>
                  <Button size="small" onClick={() => setQuickOpen(true)}>
                    粘贴连接码
                  </Button>
                </div>
              )}
            </div>
            <div className="cv-field">
              <label>服务器地址（对方软件的「本机作为同步服务端」里显示）</label>
              <Input
                value={serverUrl}
                onChange={(e) => setServerUrl(e.target.value)}
                placeholder="粘贴服务端页面「服务地址」里的地址，例如 http://<服务器IP>:<端口>"
              />
            </div>
            <div className="cv-field" style={{ marginTop: 8 }}>
              <label>同步令牌</label>
              <Input.Password
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="从服务端页面复制同步令牌"
                visibilityToggle
              />
            </div>
            <div className="cv-field cv-field-inline" style={{ marginTop: 10 }}>
              <label>自动同步（启动时 / 修改后 / 每 60 秒）</label>
              <Switch
                checked={autoSync}
                onChange={(v) => {
                  setAutoSync(v);
                  setSyncConfig({ serverUrl, token, autoSync: v });
                  bump();
                }}
              />
            </div>
            <div className="cv-field" style={{ marginTop: 8 }}>
              <label>共享 UNC 路径（可选：填 \\服务器IP\共享名，大文件可直接打开不走下载）</label>
              <Input
                value={shareUnc}
                onChange={(e) => setShareUnc(e.target.value)}
                placeholder="\\\\服务器IP\\共享文件夹名（服务端共享存储目录的网络路径，可留空）"
              />
            </div>
            <Space wrap style={{ marginTop: 10 }}>
              <Button icon={<ApiOutlined />} onClick={() => void testConn()}>
                测试连接
              </Button>
              <Button icon={<SaveOutlined />} onClick={() => { saveClientConfig(); message.success('同步设置已保存'); }}>
                保存设置
              </Button>
              <Button type="primary" icon={<SyncOutlined spin={syncBusy} />} loading={syncBusy} onClick={() => void runSync(false)}>
                立即同步
              </Button>
              <Tooltip title="仅把本机改动上传到服务器，不拉取远端改动">
                <Button icon={<CloudUploadOutlined />} disabled={syncBusy} onClick={() => void runSync(true)}>
                  仅上传
                </Button>
              </Tooltip>
              <Tooltip title="把本机项目、人员、资料库、联系人等全部历史记录重新登记为待上传，适合换服务器后对方看不到历史数据时使用">
                <Button
                  icon={<CloudUploadOutlined />}
                  disabled={syncBusy}
                  onClick={() => {
                    modal.confirm({
                      title: '全量补传本机数据？',
                      content:
                        '会把本机所有可同步记录（项目、人员、资料库、联系人、知识库等）重新加入待上传队列并推送到当前服务器，随后自动上传资料实体文件。用于换服务器或对方缺少历史数据时补传。',
                      okText: '开始全量补传',
                      cancelText: '取消',
                      onOk: async () => {
                        const r = enqueueAllRowsForSync();
                        message.info(`已登记 ${r.total} 条本机记录，开始上传…`);
                        await runSync(false);
                      },
                    });
                  }}
                >
                  全量补传本机数据
                </Button>
              </Tooltip>
            </Space>

            <Descriptions column={1} size="small" colon={false} labelStyle={{ width: 120 }} style={{ marginTop: 12 }}>
              <Descriptions.Item label="上次同步">
                {status.lastAt ? formatDateTime(status.lastAt) : '还没有同步过'}
              </Descriptions.Item>
              <Descriptions.Item label="上次结果">
                {status.lastError ? (
                  <span style={{ color: '#dc2626' }}>失败：{status.lastError}</span>
                ) : status.lastResult ? (
                  <span>
                    上传 {lastResult.pushed ?? 0} 条 · 下载 {lastResult.pulled ?? 0} 条
                    {lastResult.conflicts ? ` · 保留本地较新 ${lastResult.conflicts} 条` : ''}
                  </span>
                ) : (
                  '—'
                )}
              </Descriptions.Item>
              <Descriptions.Item label="同步游标">seq {status.cursor}</Descriptions.Item>
              <Descriptions.Item label="本机设备号">
                <Typography.Text code style={{ fontSize: 12 }}>
                  {status.deviceId}
                </Typography.Text>
              </Descriptions.Item>
            </Descriptions>
            <div className="cv-muted" style={{ fontSize: 12, marginTop: 6 }}>
              同步范围：所有项目的数据库记录（项目 / 画布 / 资料引用 / 待办 / 知识库 / 资料库条目 / 通讯录 / 审查 / 交付 / 设置等）。
              本机的文件全文索引缓存、附近同事收发记录不会上传；项目实体文件和资料库附件不在数据库里，需要放在各电脑都能访问的共享目录。
            </div>
          </Card>
        </Col>

        {/* ---------- 服务端设置 ---------- */}
        <Col xs={24} lg={12}>
          <Card
            size="small"
            title={
              <span>
                <CloudUploadOutlined /> 本机作为同步服务端
                {srv?.running ? <Tag color="green" style={{ marginLeft: 8 }}>运行中</Tag> : srv?.enabled ? <Tag color="red" style={{ marginLeft: 8 }}>启动失败</Tag> : <Tag style={{ marginLeft: 8 }}>未开启</Tag>}
              </span>
            }
            extra={isElectron ? (
              <Tooltip title="只在选定的那台常开电脑上开启">
                <Switch
                  checked={!!srv?.enabled}
                  loading={serverBusy}
                  onChange={(v) => void updateServer({ enabled: v })}
                />
              </Tooltip>
            ) : null}
          >
            {srv?.error ? <div className="cv-warn">⚠ {srv.error}</div> : null}
            <Descriptions column={1} size="small" colon={false} labelStyle={{ width: 104 }}>
              <Descriptions.Item label="服务地址">
                {srv?.urls && srv.urls.length ? (
                  <Space direction="vertical" size={2}>
                    {srv.urls.map((u) => (
                      <span key={u}>
                        <Typography.Text code copyable={{ text: u }} style={{ fontSize: 12 }}>
                          {u}
                        </Typography.Text>
                      </span>
                    ))}
                  </Space>
                ) : (
                  <span className="cv-muted">开启后显示本机局域网地址</span>
                )}
              </Descriptions.Item>
              <Descriptions.Item label="同步令牌">
                <Space size={6} wrap>
                  <Typography.Text code copyable={{ text: srv?.token ?? '' }} style={{ fontSize: 12 }}>
                    {srv?.token || '—'}
                  </Typography.Text>
                  <Button size="small" onClick={() => void copy(srv?.token ?? '', '同步令牌已复制')}>
                    复制
                  </Button>
                  <Button size="small" danger onClick={regenerateToken}>
                    重新生成
                  </Button>
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="同事接入">
                <Space size={6} wrap>
                  <Button size="small" onClick={() => setQrOpen(true)} disabled={!srv}>
                    显示连接二维码
                  </Button>
                  <span className="cv-muted" style={{ fontSize: 12 }}>
                    同事扫码或粘贴连接码即可一键接入
                  </span>
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="监听端口">
                <Space size={6}>
                  <InputNumber
                    size="small"
                    min={1024}
                    max={65535}
                    value={portDraft}
                    onChange={(v) => setPortDraft(Number(v) || SYNC_DEFAULT_PORT)}
                    style={{ width: 100 }}
                  />
                  <Button size="small" onClick={() => void updateServer({ port: portDraft })}>
                    保存端口
                  </Button>
                  <span className="cv-muted" style={{ fontSize: 12 }}>默认 {SYNC_DEFAULT_PORT}（可改）</span>
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="数据目录">
                <Space size={6} wrap>
                  <Typography.Text code style={{ fontSize: 12 }} ellipsis={{ tooltip: srv?.dataDir }}>
                    {srv?.dataDir || '—'}
                  </Typography.Text>
                  <Button size="small" onClick={() => void pickServerDataDir()}>
                    选择
                  </Button>
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="共享存储目录">
                <Space size={6} wrap>
                  <Input
                    size="small"
                    style={{ width: 210 }}
                    value={storageDraft}
                    onChange={(e) => setStorageDraft(e.target.value)}
                    placeholder="选择一个文件夹作为共享存储目录（可放任意硬盘 / 共享盘）"
                  />
                  <Button size="small" onClick={() => void updateServer({ storageRoot: storageDraft })}>
                    保存
                  </Button>
                  <Button size="small" onClick={() => void pickStorageRoot()}>
                    选择
                  </Button>
                  {srv?.storageReady ? <Tag color="green">就绪</Tag> : <Tag color="orange">目录不存在</Tag>}
                </Space>
              </Descriptions.Item>
              <Descriptions.Item label="升级包目录">
                <Typography.Text code style={{ fontSize: 12 }} copyable={{ text: srv?.updatesDir ?? '' }} ellipsis={{ tooltip: srv?.updatesDir }}>
                  {srv?.updatesDir || '开启服务端后自动创建'}
                </Typography.Text>
                <div className="cv-muted" style={{ fontSize: 11, marginTop: 2 }}>
                  把新版本的安装包、.blockmap、latest.yml 放到这里，其他电脑「检查更新」即可自动升级
                </div>
              </Descriptions.Item>
              <Descriptions.Item label="变更记录">
                {srv ? `${srv.changeCount} 条 · 最新 seq ${srv.seq}` : '—'}
              </Descriptions.Item>
            </Descriptions>
            <div className="cv-muted" style={{ fontSize: 12, marginTop: 6 }}>
              把这台电脑作为中心：保持开机、不睡眠，首次启动防火墙弹窗点「允许访问」；其他电脑在左侧填写上面的服务地址 + 同步令牌即可。
              所有项目数据都会同步；资料库附件 / 项目实体文件请放共享目录。
            </div>
          </Card>
        </Col>

        {/* ---------- 资料文件同步 ---------- */}
        <Col xs={24}>
          <Card
            size="small"
            title={
              <span>
                <CloudUploadOutlined /> 资料文件同步
                <Tag color={pendingFiles > 0 ? 'processing' : 'default'} style={{ marginLeft: 8 }}>
                  待上传 {pendingFiles} 个文件
                </Tag>
              </span>
            }
            extra={
              <Button size="small" icon={<FolderOpenOutlined />} disabled={!isElectron} onClick={() => void desktop.nearbyOpenReceiveDir()}>
                打开接收目录
              </Button>
            }
          >
            <div className="cv-muted" style={{ fontSize: 12, marginBottom: 8 }}>
              项目资料和资料库附件的实体文件会通过独立通道上传到服务端共享目录（materials / library）：
              流式分块（8MB）、断点续传、SHA-256 校验、相同内容去重；其他电脑打开时按「本机原路径 → 共享 UNC 路径 → 从服务器下载缓存」三级解析。
              当前服务端共享目录：{srv?.storageRoot ? <Typography.Text code>{srv.storageRoot}</Typography.Text> : <span style={{ color: '#d97706' }}>未设置（在右侧服务端卡片里选择共享存储目录）</span>}
            </div>
            {progressList.filter((p) => p.phase !== 'done' && p.phase !== 'exists').length > 0 ? (
              <div className="nb-active-list">
                {progressList
                  .filter((p) => p.phase !== 'done' && p.phase !== 'exists')
                  .map((p) => {
                    const percent = p.total > 0 ? Math.min(100, Math.round((p.loaded / p.total) * 100)) : 0;
                    return (
                      <div key={p.taskId} className="nb-active-row">
                        <div className="nb-active-head">
                          <Tag color={p.direction === 'upload' ? 'blue' : 'purple'}>
                            {p.direction === 'upload' ? '上传' : '下载'}
                          </Tag>
                          <FileOutlined />
                          <span className="nb-active-name" title={p.name}>
                            {p.name}
                          </span>
                          <span className="nb-active-stat">
                            {p.phase === 'hashing'
                              ? `校验中 ${Math.round((p.loaded / Math.max(1, p.total)) * 100)}%`
                              : p.phase === 'failed'
                                ? `失败：${p.error || '未知错误'}`
                                : `${formatBytes(p.loaded)} / ${formatBytes(p.total)}${p.speed > 0 ? ` · ${formatBytes(p.speed)}/s` : ''}`}
                          </span>
                        </div>
                        <Progress percent={percent} size="small" status={p.phase === 'failed' ? 'exception' : 'active'} />
                      </div>
                    );
                  })}
              </div>
            ) : (
              <div className="cv-muted" style={{ fontSize: 12 }}>
                {pendingFiles > 0 ? '正在排队准备上传…' : '当前没有正在传输的文件（新添加的资料会在同步后自动上传）。'}
              </div>
            )}
          </Card>
        </Col>

        {/* ---------- 软件更新 ---------- */}
        <Col xs={24}>
          <Card
            size="small"
            title="软件更新"
            extra={
              <Space>
                {update.state === 'downloaded' ? (
                  <Button size="small" type="primary" icon={<CheckCircleOutlined />} onClick={() => void desktop.installUpdate()}>
                    重启安装 v{update.version}
                  </Button>
                ) : (
                  <Button size="small" icon={<CloudDownloadOutlined />} loading={checking} onClick={() => void checkUpdate()}>
                    检查更新
                  </Button>
                )}
              </Space>
            }
          >
            <Descriptions column={{ xs: 1, md: 2 }} size="small" colon={false} labelStyle={{ width: 110 }}>
              <Descriptions.Item label="当前版本">v{info?.version ?? '2.9.0'}</Descriptions.Item>
              <Descriptions.Item label="更新状态">{update.message || '尚未检查'}</Descriptions.Item>
            </Descriptions>
            <div className="cv-muted" style={{ fontSize: 12 }}>
              配了同步服务器时会优先从局域网服务器更新：把新版本的 <code>XJJT-Setup-版本.exe</code>、<code>.blockmap</code>、<code>latest.yml</code> 放到服务器共享存储目录下的 <code>updates\\</code> 文件夹即可（服务端页面上会显示完整路径）；
              各电脑点「检查更新」自动下载，完成后点「重启安装」自动覆盖升级（不需要先卸载旧版本，用户数据在 %APPDATA% 不会丢）。未配服务器时走 GitHub Releases。
            </div>
          </Card>
        </Col>

        {/* ---------- 待上传队列明细 ---------- */}
        <Col xs={24}>
          <Card
            size="small"
            title={
              <span>
                待上传队列 sync_outbox
                <Tag color={total > 0 ? 'processing' : 'default'} style={{ marginLeft: 8 }}>
                  {total} 条
                </Tag>
              </span>
            }
            extra={
              <Space>
                <Button size="small" icon={<SyncOutlined spin={syncBusy} />} loading={syncBusy} onClick={() => void runSync(false)}>
                  立即同步
                </Button>
              </Space>
            }
          >
            <div className="cv-muted" style={{ fontSize: 12, marginBottom: 8 }}>
              本机每次新增 / 修改 / 删除（软删除）都会自动进入这里；点「立即同步」或等自动同步上传成功后自动清空对应记录。
            </div>
            <div className="outbox-stats">
              {stats.length === 0 ? (
                <span className="cv-muted">队列为空（所有改动都已同步 / 尚未产生改动）</span>
              ) : (
                stats.map((s) => (
                  <Tag key={s.tbl} color="geekblue">
                    {TBL_LABEL[s.tbl] ?? s.tbl} <b>{s.cnt}</b>
                  </Tag>
                ))
              )}
            </div>
            <Table<OutboxRow>
              rowKey={(r) => `${r.tbl}:${r.row_id}`}
              size="small"
              columns={columns}
              dataSource={rows}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              locale={{ emptyText: '队列为空' }}
            />
          </Card>
        </Col>

        {/* ---------- 最近变更（其它电脑改了什么） ---------- */}
        <Col xs={24}>
          <Card
            size="small"
            title={
              <span>
                最近变更
                <Tag style={{ marginLeft: 8 }}>{recent.length}</Tag>
              </span>
            }
            extra={
              <Popconfirm
                title="清空最近变更记录？"
                okText="清空"
                cancelText="取消"
                onConfirm={() => {
                  clearRecentChanges();
                  bump();
                  message.success('已清空最近变更');
                }}
              >
                <Button size="small" danger disabled={!recent.length}>
                  清空
                </Button>
              </Popconfirm>
            }
          >
            <Table<RecentChange>
              rowKey={(r) => String(r.seq)}
              size="small"
              columns={recentColumns}
              dataSource={recent}
              pagination={{ pageSize: 10, hideOnSinglePage: true }}
              locale={{ emptyText: '同步后会在这里显示其它电脑的改动' }}
            />
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card size="small" title="本机数据库">
            <Descriptions column={{ xs: 1, md: 2 }} size="small" colon={false} labelStyle={{ width: 110 }}>
              <Descriptions.Item label="运行模式">
                {isElectron ? `桌面版（Electron ${info?.electron ?? ''}）` : '浏览器预览（localStorage 持久化）'}
              </Descriptions.Item>
              <Descriptions.Item label="应用版本">v{info?.version ?? '2.9.0'}</Descriptions.Item>
              <Descriptions.Item label="数据目录" span={2}>
                <Typography.Text code copyable={{ text: info?.dataDir ?? '' }} style={{ fontSize: 12 }}>
                  {info?.dataDir ?? '—'}
                </Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="数据库文件" span={2}>
                <Typography.Text code copyable={{ text: info?.dbPath ?? '' }} style={{ fontSize: 12 }}>
                  {info?.dbPath ?? '—'}
                </Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="数据库版本">v{schemaVer}（PRAGMA user_version）</Descriptions.Item>
              <Descriptions.Item label="待上传变更">{total} 条</Descriptions.Item>
            </Descriptions>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card size="small" title="同步实现说明">
            <ol className="arch-list">
              <li>
                <b>自动登记</b>：所有可同步表都有触发器，任何改动自动写入 <code>sync_outbox</code>，业务代码不用关心上传。
              </li>
              <li>
                <b>推送</b>：同步时按 outbox 查出每行完整数据（含 <code>deleted_at</code> 墓碑）发给服务端，成功后只删除发送期间未再次修改的记录。
              </li>
              <li>
                <b>拉取</b>：按服务端递增 <code>seq</code> 游标增量拉取；写入前在 <code>sync_incoming</code> 登记防回环，按本地表结构白名单安全写入。
              </li>
              <li>
                <b>冲突</b>：同一行两边都改时按 <code>updated_at</code> 后改覆盖（本地较新的保留本地改动）；建议各电脑开启 Windows 自动校准时间。
              </li>
              <li>
                <b>不同步</b>：<code>local_state</code>、<code>sync_outbox/incoming</code>、文件全文索引缓存 <code>file_texts</code>、附近同事收发记录 <code>nearby_transfers</code>。
              </li>
            </ol>
          </Card>
        </Col>

        <Col xs={24}>
          <Card size="small" title="本机状态 local_state">
            <Table<{ key: string; value: string }>
              rowKey="key"
              size="small"
              pagination={{ pageSize: 8, hideOnSinglePage: true }}
              dataSource={local}
              locale={{ emptyText: '暂无本机状态记录' }}
              columns={[
                { title: '键', dataIndex: 'key', width: 220, render: (v: string) => <Typography.Text code>{v}</Typography.Text> },
                { title: '值', dataIndex: 'value', render: (v: string) => <Typography.Text ellipsis={{ tooltip: v }} style={{ maxWidth: 700 }}>{v}</Typography.Text> },
              ]}
            />
          </Card>
        </Col>
      </Row>

      {/* ---------- 服务端连接二维码 ---------- */}
      <Modal
        open={qrOpen}
        onCancel={() => setQrOpen(false)}
        footer={<Button onClick={() => setQrOpen(false)}>关闭</Button>}
        title="同事接入 · 连接二维码"
        width={420}
      >
        <div style={{ textAlign: 'center' }}>
          {qrUrl ? (
            <img src={qrUrl} alt="连接二维码" width={200} height={200} style={{ width: 200, height: 200 }} />
          ) : (
            <div className="cv-muted" style={{ fontSize: 12, padding: '40px 0' }}>
              {srv?.connectCode ? '正在生成二维码…' : '请先开启同步服务端后刷新'}
            </div>
          )}
        </div>
        <div style={{ marginTop: 12 }}>
          <div className="cv-muted" style={{ fontSize: 12, marginBottom: 4 }}>
            连接码文字
          </div>
          <Typography.Text
            code
            copyable={{ text: srv?.connectCode ?? '' }}
            style={{ fontSize: 12, wordBreak: 'break-all', whiteSpace: 'pre-wrap' }}
          >
            {srv?.connectCode || '—'}
          </Typography.Text>
        </div>
        <div className="cv-muted" style={{ fontSize: 12, marginTop: 10 }}>
          同事在软件「同步队列」页点「粘贴连接码」，用手机扫码或把这段文字发给他即可
        </div>
      </Modal>
    </div>
  );
}
