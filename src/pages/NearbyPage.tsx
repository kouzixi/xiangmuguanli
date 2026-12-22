import { useCallback, useEffect, useMemo, useState } from 'react';
import { App, Button, Empty, Input, InputNumber, Progress, Space, Switch, Tag, Tooltip } from 'antd';
import {
  CheckCircleOutlined,
  CloseCircleOutlined,
  CopyOutlined,
  DesktopOutlined,
  FolderOpenOutlined,
  FolderOutlined,
  LinkOutlined,
  MobileOutlined,
  QrcodeOutlined,
  ReloadOutlined,
  SendOutlined,
  SettingOutlined,
  StopOutlined,
  ThunderboltOutlined,
  UsergroupAddOutlined,
  WifiOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import {
  clearNearbyTransfers,
  deleteNearbyTransfer,
  listNearbyTransfers,
} from '../db/repo';
import type { NearbyPeer, NearbyState, NearbyTransfer, NearbyTransferHistory } from '../types';
import { formatBytes, formatDateTime } from '../utils';
import { NEARBY_DEFAULT_UDP_PORT, NEARBY_DEFAULT_HTTP_PORT } from '../utils/network';

function speedText(v: number): string {
  if (!v || v <= 0) return '';
  return formatBytes(v) + '/s';
}

function etaText(t: NearbyTransfer): string {
  if (!t.totalBytes || !t.doneBytes || !t.speed || t.speed <= 0) return '';
  const remain = Math.max(0, t.totalBytes - t.doneBytes);
  const sec = Math.round(remain / t.speed);
  if (!Number.isFinite(sec) || sec <= 0) return '';
  if (sec < 60) return `约 ${sec} 秒`;
  if (sec < 3600) return `约 ${Math.ceil(sec / 60)} 分钟`;
  return `约 ${(sec / 3600).toFixed(1)} 小时`;
}

function statusTag(status: string) {
  if (status === 'done') return <Tag color="green">已完成</Tag>;
  if (status === 'failed') return <Tag color="red">失败</Tag>;
  if (status === 'canceled') return <Tag>已取消</Tag>;
  if (status === 'transferring') return <Tag color="processing">传输中</Tag>;
  return <Tag>{status}</Tag>;
}

function avatarColor(seed: string): string {
  const palette = ['#565ad9', '#2563eb', '#0891b2', '#7c3aed', '#db2777', '#ea580c', '#16a34a', '#0d9488'];
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return palette[h % palette.length];
}

export default function NearbyPage() {
  const { rev, bump, desktop, isElectron } = useApp();
  const { message, modal } = App.useApp();
  const [state, setState] = useState<NearbyState | null>(null);
  const [qr, setQr] = useState('');
  const [dragOver, setDragOver] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [manualIp, setManualIp] = useState('');
  const [manualPort, setManualPort] = useState('');
  const [refreshing, setRefreshing] = useState(false);

  const history = useMemo<NearbyTransferHistory[]>(() => listNearbyTransfers(60), [rev]);

  // 订阅主进程推送的附近同事状态
  useEffect(() => {
    let alive = true;
    if (!desktop.isElectron) return;
    desktop
      .nearbyState()
      .then((s) => {
        if (alive) setState(s);
      })
      .catch(() => {});
    const off = desktop.onNearbyState((s) => {
      if (alive) setState(s);
    });
    return () => {
      alive = false;
      off();
    };
  }, [desktop]);

  useEffect(() => {
    if (state) setNameDraft(state.settings.name);
  }, [state?.settings.name]);

  // 分享链接 → 二维码（本地生成，不联网）
  useEffect(() => {
    let alive = true;
    const url = state?.share?.url;
    if (!url) {
      setQr('');
      return;
    }
    import('qrcode')
      .then((mod) =>
        mod.default.toDataURL(url, {
          width: 220,
          margin: 1,
          color: { dark: '#252525', light: '#ffffff' },
        }),
      )
      .then((dataUrl) => {
        if (alive) setQr(dataUrl);
      })
      .catch(() => {
        if (alive) setQr('');
      });
    return () => {
      alive = false;
    };
  }, [state?.share?.url]);

  const updateSettings = useCallback(
    async (patch: Record<string, unknown>) => {
      if (!desktop.isElectron) return;
      try {
        const s = await desktop.nearbyUpdateSettings(patch);
        if (s) setState(s);
      } catch (e) {
        message.error('保存设置失败：' + (e instanceof Error ? e.message : String(e)));
      }
    },
    [desktop, message],
  );

  const refresh = async () => {
    if (!desktop.isElectron) return;
    setRefreshing(true);
    try {
      const s = await desktop.nearbyRefresh();
      if (s) setState(s);
    } finally {
      setRefreshing(false);
    }
  };

  const sendPathsTo = async (peer: NearbyPeer, paths: string[]) => {
    if (!paths.length) return;
    message.info(`开始向「${peer.name}」发送 ${paths.length} 项…`);
    try {
      const r = await desktop.nearbySend({ deviceId: peer.deviceId }, paths);
      if (r.ok) message.success('发送完成');
      else if (r.canceled) message.info(r.error || '对方取消了接收');
      else message.error('发送失败：' + (r.error || '未知错误'));
    } catch (e) {
      message.error('发送失败：' + (e instanceof Error ? e.message : String(e)));
    }
  };

  const pickAndSend = async (peer: NearbyPeer, kind: 'files' | 'folders') => {
    if (!isElectron) {
      message.info('浏览器预览模式不支持局域网传输，请使用桌面版');
      return;
    }
    const picked = kind === 'folders' ? await desktop.pickFolders() : await desktop.pickFiles();
    if (!picked.length) return;
    await sendPathsTo(peer, picked.map((p) => p.path));
  };

  const onDropOnPeer = async (e: React.DragEvent, peer: NearbyPeer) => {
    e.preventDefault();
    setDragOver(null);
    const files = Array.from(e.dataTransfer.files || []);
    const paths = files.map((f) => desktop.getPathForFile(f)).filter(Boolean);
    if (!paths.length) {
      message.info('无法读取拖入文件的路径，请使用「发送文件」按钮选择');
      return;
    }
    await sendPathsTo(peer, paths);
  };

  const doShare = async (kind: 'files' | 'folders') => {
    if (!isElectron) {
      message.info('浏览器预览模式不支持共享下载，请使用桌面版');
      return;
    }
    const picked = kind === 'folders' ? await desktop.pickFolders() : await desktop.pickFiles();
    if (!picked.length) return;
    const paths = picked.map((p) => p.path);
    const r = share ? await desktop.nearbyShareAdd(paths) : await desktop.nearbyShare(paths);
    if (!r.ok) message.error(r.error || '开启共享失败');
  };

  const copyText = async (text: string, okMsg: string) => {
    if (!text) return;
    const r = await desktop.nearbyCopyText(text);
    if (r.ok) message.success(okMsg);
    else message.error('复制失败：' + (r.error || '未知原因'));
  };

  const manualConnect = async () => {
    if (!manualIp.trim()) {
      message.warning('请输入对方的 IP 地址');
      return;
    }
    const r = await desktop.nearbyManualAdd(manualIp.trim(), Number(manualPort) || 0);
    if (r.ok) {
      message.success(`已连接：${r.name || manualIp}`);
      setManualIp('');
    } else {
      message.error(r.error || '连接失败');
    }
  };

  const openHistory = async (h: NearbyTransferHistory) => {
    let paths: string[] = [];
    try {
      paths = h.paths_json ? JSON.parse(h.paths_json) : [];
    } catch {
      paths = [];
    }
    if (h.direction === 'receive' && h.save_path) {
      const r = await desktop.openPath(h.save_path);
      if (!r.ok) message.warning('无法打开：' + (r.error || '文件可能已被移动'));
      return;
    }
    if (paths.length) {
      const r = await desktop.openPath(paths[0]);
      if (!r.ok) message.warning('无法打开：' + (r.error || '文件可能已被移动'));
    } else {
      message.info('这条记录没有可打开的文件');
    }
  };

  const resendHistory = async (h: NearbyTransferHistory) => {
    if (!h.peer_id) {
      message.info('找不到对方设备信息');
      return;
    }
    const peer = state?.peers.find((p) => p.deviceId === h.peer_id && p.online);
    if (!peer) {
      message.warning('对方设备当前不在线，无法重新发送');
      return;
    }
    let paths: string[] = [];
    try {
      paths = h.paths_json ? JSON.parse(h.paths_json) : [];
    } catch {
      paths = [];
    }
    if (!paths.length) {
      message.info('这条记录没有保存源文件路径');
      return;
    }
    await sendPathsTo(peer, paths);
  };

  const inviteText = () => {
    const url = state?.settings.downloadUrl || 'https://github.com/kouzixi/xiangmuguanli/releases';
    return `我在用「厦金大桥测控中心项目管理」的「附近同事」功能，同一局域网内可以直接互传文件、文件夹，手机扫码也能下载。安装地址：${url}`;
  };

  if (!isElectron) {
    return (
      <div className="page nearby-page">
        <div className="page-head">
          <div>
            <h2 className="page-title">附近同事</h2>
            <div className="page-sub">局域网内自动发现同事并互传文件</div>
          </div>
        </div>
        <div className="empty-wrap">
          <Empty description="浏览器预览模式不支持局域网设备发现与传输，请使用桌面版" />
        </div>
      </div>
    );
  }

  const device = state?.device;
  const settings = state?.settings;
  const peers = state?.peers || [];
  const activeTransfers = state?.activeTransfers || [];
  const share = state?.share || null;
  const invite = inviteText();

  return (
    <div className="page nearby-page">
      <div className="page-head">
        <div>
          <h2 className="page-title">
            <WifiOutlined /> 附近同事
          </h2>
          <div className="page-sub">同一局域网里开着本软件的同事会自动出现，文件 / 文件夹直接点对点传输；手机扫码就能下载共享文件。</div>
        </div>
        <Space size={6} wrap>
          <Tag className="nb-pill nb-pill-blue" icon={<ThunderboltOutlined />}>
            局域网高速传输
          </Tag>
          <Tag className="nb-pill nb-pill-green" icon={<FolderOutlined />}>
            文件及文件夹共享
          </Tag>
          <Tag className="nb-pill nb-pill-pink" icon={<CheckCircleOutlined />}>
            无需注册登录
          </Tag>
        </Space>
      </div>

      <div className="nb-layout">
        {/* ---------------- 左侧主功能区 ---------------- */}
        <div className="nb-main">
          <section className="nb-card">
            <div className="nb-card-head">
              <div>
                <div className="nb-card-title">同一网络里的同事</div>
                <div className="nb-card-sub">
                  {device?.enabled
                    ? `自动发现同一局域网内的设备${device?.visible ? '' : '（当前对同事不可见）'}`
                    : '附近同事功能已关闭，可在右侧设置里重新开启'}
                </div>
              </div>
              <Tooltip title="重新搜索 / 重试手动设备">
                <Button size="small" icon={<ReloadOutlined />} loading={refreshing} onClick={() => void refresh()}>
                  刷新
                </Button>
              </Tooltip>
            </div>

            {!device?.enabled ? (
              <div className="nb-empty">
                <div className="nb-empty-title">附近同事功能已关闭</div>
                <div className="nb-empty-desc">开启后，同一局域网里的同事会自动出现在这里，也可以生成二维码让手机下载文件。</div>
              </div>
            ) : peers.length === 0 ? (
              <div className="nb-empty">
                <div className="nb-empty-title">邀请同事安装软件，就能在这里互传文件</div>
                <div className="nb-empty-desc">
                  同一局域网内，开着本软件的同事会自动发现；不经过公网服务器，也不需要登录账号。
                </div>
                <div className="nb-empty-features">
                  <div className="nb-empty-feat">
                    <ThunderboltOutlined />
                    <b>局域网高速文件传输</b>
                    <span>同一网络内直接传输，不绕云端</span>
                  </div>
                  <div className="nb-empty-feat">
                    <FolderOutlined />
                    <b>文件及文件夹共享</b>
                    <span>支持多级文件夹，保持目录结构</span>
                  </div>
                  <div className="nb-empty-feat">
                    <CheckCircleOutlined />
                    <b>无需注册登录</b>
                    <span>打开软件即可被发现</span>
                  </div>
                </div>
                <Button type="primary" icon={<CopyOutlined />} onClick={() => void copyText(invite, '已复制邀请说明')}>
                  复制邀请
                </Button>
                <div className="nb-empty-tip">找不到同事？可以让对方点右侧「按地址连接」输入本机 IP 与端口，或检查两台电脑是否在同一网络。</div>
              </div>
            ) : (
              <div className="nb-peer-grid">
                {peers.map((p) => (
                  <div
                    key={p.deviceId}
                    className={`nb-peer-card${dragOver === p.deviceId ? ' is-dragover' : ''}${!p.online ? ' is-offline' : ''}`}
                    onDragOver={(e) => {
                      if (!p.online) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = 'copy';
                      if (dragOver !== p.deviceId) setDragOver(p.deviceId);
                    }}
                    onDragLeave={() => {
                      if (dragOver === p.deviceId) setDragOver(null);
                    }}
                    onDrop={(e) => void onDropOnPeer(e, p)}
                  >
                    <div className="nb-peer-top">
                      <div className="nb-avatar" style={{ background: avatarColor(p.deviceId || p.name) }}>
                        {(p.name || '?').slice(0, 1).toUpperCase()}
                      </div>
                      <div className="nb-peer-info">
                        <div className="nb-peer-name" title={p.name}>
                          {p.name}
                        </div>
                        <div className="nb-peer-meta">
                          <span className={`nb-dot${p.online ? ' is-online' : ''}`} />
                          {p.online ? '在线' : '离线'}
                          {p.manual ? ' · 手动连接' : ''}
                        </div>
                      </div>
                    </div>
                    <div className="nb-peer-ip">
                      <DesktopOutlined /> {p.ip}:{p.port}
                    </div>
                    <div className="nb-peer-actions">
                      <Button
                        size="small"
                        icon={<SendOutlined />}
                        disabled={!p.online}
                        onClick={() => void pickAndSend(p, 'files')}
                      >
                        发送文件
                      </Button>
                      <Button
                        size="small"
                        icon={<FolderOutlined />}
                        disabled={!p.online}
                        onClick={() => void pickAndSend(p, 'folders')}
                      >
                        发送文件夹
                      </Button>
                    </div>
                    {dragOver === p.deviceId ? <div className="nb-drop-hint">松开即可发送给 {p.name}</div> : null}
                  </div>
                ))}
              </div>
            )}
            <div className="nb-peer-tip">
              也可以把文件直接拖到上面的设备卡片上发送；接收方会弹出确认窗口。传输使用同网段 HTTP 直连，不经过公网。
            </div>
          </section>

          {(activeTransfers.length > 0 || true) && (
            <section className="nb-card">
              <div className="nb-card-head">
                <div>
                  <div className="nb-card-title">最近收发</div>
                  <div className="nb-card-sub">收发记录只存在这台电脑上；删除记录不会删除实际文件</div>
                </div>
                {history.length > 0 ? (
                  <Button
                    size="small"
                    danger
                    onClick={() => {
                      modal.confirm({
                        title: '清空收发历史？',
                        content: '只清空这台电脑上的传输记录，不会删除任何实际文件。',
                        okText: '清空',
                        okButtonProps: { danger: true },
                        cancelText: '取消',
                        onOk: () => {
                          clearNearbyTransfers();
                          bump();
                        },
                      });
                    }}
                  >
                    清空历史
                  </Button>
                ) : null}
              </div>

              {activeTransfers.length > 0 ? (
                <div className="nb-active-list">
                  {activeTransfers.map((t) => {
                    const percent = t.totalBytes > 0 ? Math.min(100, Math.round((t.doneBytes / t.totalBytes) * 100)) : 0;
                    return (
                      <div key={t.id} className="nb-active-row">
                        <div className="nb-active-head">
                          <Tag color={t.direction === 'send' ? 'blue' : 'purple'}>
                            {t.direction === 'send' ? '发送' : '接收'}
                          </Tag>
                          <span className="nb-active-name" title={t.name}>
                            {t.name}
                          </span>
                          <span className="nb-active-peer">{t.direction === 'send' ? `→ ${t.peerName}` : `← ${t.peerName}`}</span>
                          <span className="nb-active-stat">
                            {formatBytes(t.doneBytes)} / {formatBytes(t.totalBytes)}
                            {t.speed > 0 ? ` · ${speedText(t.speed)}` : ''}
                            {etaText(t) ? ` · ${etaText(t)}` : ''}
                          </span>
                          <Button
                            size="small"
                            danger
                            icon={<StopOutlined />}
                            onClick={async () => {
                              const r = await desktop.nearbyCancel(t.id);
                              if (!r.ok) message.warning(r.error || '取消失败');
                            }}
                          >
                            取消
                          </Button>
                        </div>
                        <Progress percent={percent} size="small" status={t.status === 'failed' ? 'exception' : 'active'} />
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {history.length === 0 && activeTransfers.length === 0 ? (
                <div className="nb-empty nb-empty-small">
                  <div className="nb-empty-desc">还没有收发过文件。收发记录只存在这台电脑上。</div>
                </div>
              ) : (
                <div className="nb-history-list">
                  {history.map((h) => {
                    const icon = h.direction === 'send' ? <SendOutlined /> : <FolderOpenOutlined />;
                    return (
                      <div key={h.id} className="nb-history-row">
                        <div className="nb-history-icon">{icon}</div>
                        <div className="nb-history-main">
                          <div className="nb-history-name" title={h.name}>
                            {h.name}
                          </div>
                          <div className="nb-history-meta">
                            <Tag color={h.direction === 'send' ? 'blue' : 'purple'}>
                              {h.direction === 'send' ? '发送给' : '接收自'} {h.peer_name}
                            </Tag>
                            <span>{formatBytes(h.total_bytes)}</span>
                            {h.file_count > 1 ? <span>· {h.file_count} 个文件</span> : null}
                            <span>· {formatDateTime(h.created_at)}</span>
                            {statusTag(h.status)}
                            {h.error ? (
                              <Tooltip title={h.error}>
                                <span className="nb-history-error">
                                  <CloseCircleOutlined /> {h.error.slice(0, 28)}
                                </span>
                              </Tooltip>
                            ) : null}
                          </div>
                        </div>
                        <div className="nb-history-actions">
                          <Button size="small" type="text" onClick={() => void openHistory(h)}>
                            打开
                          </Button>
                          {h.direction === 'send' ? (
                            <Button size="small" type="text" onClick={() => void resendHistory(h)}>
                              重新发送
                            </Button>
                          ) : null}
                          <Button
                            size="small"
                            type="text"
                            danger
                            onClick={() => {
                              deleteNearbyTransfer(h.id);
                              bump();
                            }}
                          >
                            删除
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>

        {/* ---------------- 右侧辅助区 ---------------- */}
        <div className="nb-side">
          <section className="nb-card nb-device-card">
            <div className="nb-device-head">
              <div className="nb-avatar nb-avatar-lg" style={{ background: avatarColor(device?.deviceId || 'self') }}>
                {(device?.name || '我').slice(0, 1).toUpperCase()}
              </div>
              <div className="nb-device-meta">
                <div className="nb-device-name-row">
                  <span className="nb-device-name" title={device?.name}>
                    {device?.name || '这台电脑'}
                  </span>
                  <Tag color="blue">我</Tag>
                </div>
                <div className="nb-device-ip">
                  {device?.ip || '127.0.0.1'}
                  {device?.port ? `:${device.port}` : ''}
                </div>
                <div className="nb-device-id" title={device?.deviceId}>
                  设备码 {(device?.deviceId || '').slice(0, 8).toUpperCase()}
                </div>
              </div>
            </div>
            <div className="nb-device-row">
              <span>让同事看到我</span>
              <Switch checked={!!device?.visible} onChange={(v) => void updateSettings({ visible: v })} />
            </div>
            <div className="nb-device-row">
              <span>我的名字</span>
              <Input
                size="small"
                style={{ width: 168 }}
                value={nameDraft}
                maxLength={40}
                onChange={(e) => setNameDraft(e.target.value)}
                onBlur={() => {
                  const v = nameDraft.trim();
                  if (v && v !== settings?.name) void updateSettings({ name: v });
                  else if (!v) setNameDraft(settings?.name || '');
                }}
                onPressEnter={(e) => (e.target as HTMLInputElement).blur()}
              />
            </div>
            {device?.ips && device.ips.length > 1 ? (
              <div className="nb-device-nics">
                网卡：{device.nics.map((n) => `${n.name} ${n.address}`).join(' / ')}
              </div>
            ) : null}
          </section>

          <section className="nb-card nb-share-card">
            <div className="nb-card-title">发给没装软件的同事或手机</div>
            <div className="nb-card-sub">对方用手机或浏览器打开就能下载</div>
            <div className="nb-qr-wrap">
              {share && qr ? (
                <img className="nb-qr" src={qr} alt="分享二维码" />
              ) : (
                <div className="nb-qr-placeholder">
                  <QrcodeOutlined />
                </div>
              )}
            </div>
            {share ? (
              <>
                <div className="nb-share-link">
                  <LinkOutlined />
                  <span className="nb-share-url" title={share.url}>
                    {share.url}
                  </span>
                </div>
                <div className="nb-share-meta">
                  共 {share.files.length} 个文件 · {formatBytes(share.totalBytes)} · 已下载 {share.downloads} 次
                </div>
                <div className="nb-share-files">
                  {share.files.map((f) => (
                    <div key={f.index} className="nb-share-file" title={f.name}>
                      <FolderOutlined />
                      <span>{f.name}</span>
                      <span className="cv-muted">{formatBytes(f.size)}</span>
                      <Tooltip title="从共享中移除">
                        <button
                          type="button"
                          className="icon-btn"
                          onClick={async () => {
                            const r = await desktop.nearbyShareRemove(f.index);
                            if (!r.ok) message.warning(r.error || '移除失败');
                          }}
                        >
                          ×
                        </button>
                      </Tooltip>
                    </div>
                  ))}
                </div>
                <div className="nb-share-btns">
                  <Button size="small" icon={<CopyOutlined />} onClick={() => void copyText(share.url, '下载链接已复制')}>
                    复制链接
                  </Button>
                  <Button size="small" danger icon={<StopOutlined />} onClick={() => void desktop.nearbyStopShare()}>
                    停止共享
                  </Button>
                </div>
                <div className="nb-share-btns">
                  <Button size="small" icon={<FolderOpenOutlined />} onClick={() => void doShare('files')}>
                    添加文件
                  </Button>
                  <Button size="small" icon={<FolderOutlined />} onClick={() => void doShare('folders')}>
                    添加文件夹
                  </Button>
                </div>
              </>
            ) : (
              <>
                <div className="nb-share-hint">选好文件，这里出现二维码和链接</div>
                <div className="nb-share-btns">
                  <Button size="small" disabled={!device?.enabled} icon={<FolderOpenOutlined />} onClick={() => void doShare('files')}>
                    选文件
                  </Button>
                  <Button size="small" disabled={!device?.enabled} icon={<FolderOutlined />} onClick={() => void doShare('folders')}>
                    选文件夹
                  </Button>
                </div>
              </>
            )}
            <div className="nb-share-note">手机需和电脑连接同一局域网；关闭软件或停止共享后链接立即失效。局域网 HTTP 共享不加密，请勿分享敏感文件。</div>
          </section>

          <section className="nb-card nb-settings-card">
            <div className="nb-card-title">
              <SettingOutlined /> 设置
            </div>
            <div className="nb-setting-row">
              <label>接收位置</label>
              <div className="nb-setting-path" title={settings?.receiveDir}>
                {settings?.receiveDir || '—'}
              </div>
              <Space size={6}>
                <Button
                  size="small"
                  onClick={async () => {
                    const r = await desktop.nearbyPickReceiveDir();
                    if (r.ok) message.success('接收位置已更新');
                  }}
                >
                  选择
                </Button>
                <Button size="small" onClick={() => void desktop.nearbyOpenReceiveDir()}>
                  打开
                </Button>
              </Space>
            </div>

            <div className="nb-setting-block">
              <label>找不到同事？按地址连接</label>
              <div className="nb-manual-row">
                <Input
                  size="small"
                  placeholder="对方 IP（对方软件「附近同事」本机卡片上显示）"
                  value={manualIp}
                  onChange={(e) => setManualIp(e.target.value)}
                  onPressEnter={() => void manualConnect()}
                />
                <Input
                  size="small"
                  style={{ width: 92 }}
                  placeholder="端口"
                  value={manualPort}
                  onChange={(e) => setManualPort(e.target.value)}
                  onPressEnter={() => void manualConnect()}
                />
                <Button size="small" type="primary" onClick={() => void manualConnect()}>
                  连接
                </Button>
              </div>
              <div className="nb-setting-hint">对方的 IP 与端口显示在对方软件右侧的本机设备卡片里。</div>
            </div>

            <div className="nb-device-row">
              <span>附近同事（总开关）</span>
              <Switch checked={!!device?.enabled} onChange={(v) => void updateSettings({ enabled: v })} />
            </div>

            <details className="nb-advanced">
              <summary>高级设置</summary>
              <div className="nb-setting-row nb-setting-col">
                <label>并发传输任务数</label>
                <InputNumber
                  size="small"
                  min={1}
                  max={4}
                  value={settings?.concurrency ?? 2}
                  onChange={(v) => void updateSettings({ concurrency: v ?? 2 })}
                  style={{ width: 88 }}
                />
              </div>
              <div className="nb-setting-row nb-setting-col">
                <label>发现端口（UDP）</label>
                <InputNumber
                  size="small"
                  min={1024}
                  max={65535}
                  value={settings?.udpPort ?? NEARBY_DEFAULT_UDP_PORT}
                  onChange={(v) => void updateSettings({ udpPort: v ?? NEARBY_DEFAULT_UDP_PORT })}
                  style={{ width: 120 }}
                />
              </div>
              <div className="nb-setting-row nb-setting-col">
                <label>接收端口（HTTP，固定）</label>
                <InputNumber
                  size="small"
                  min={1024}
                  max={65535}
                  value={settings?.httpPort ?? NEARBY_DEFAULT_HTTP_PORT}
                  onChange={(v) => void updateSettings({ httpPort: v ?? NEARBY_DEFAULT_HTTP_PORT })}
                  style={{ width: 120 }}
                />
              </div>
              <div className="nb-setting-hint">
                固定 HTTP 端口后，对方「按地址连接」只需填 IP 和这个端口（默认 {NEARBY_DEFAULT_HTTP_PORT}），重启后依然有效；若被占用会自动改用随机端口。
              </div>
              <div className="nb-setting-hint">
                修改 UDP 端口后需重启软件生效（双方需一致或使用「按地址连接」）。
              </div>
              <div className="nb-setting-hint">
                本机 IP：{device?.ips?.join(' / ') || '未检测到局域网地址'}
                {device?.port ? ` · HTTP 端口：${device.port}` : ''}
              </div>
            </details>
          </section>
        </div>
      </div>
    </div>
  );
}
