import { useCallback, useEffect, useRef, useState } from 'react';
import { App, Button, Card, Col, Descriptions, Input, Popconfirm, Row, Space, Switch, Table, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import {
  DownloadOutlined,
  FolderOpenOutlined,
  ImportOutlined,
  ReloadOutlined,
  SaveOutlined,
  UploadOutlined,
} from '@ant-design/icons';
import { useApp } from '../app-context';
import { exportBackup, exportBytes, importBackup, replaceWithBackupBytes, schemaVersion } from '../db/database';
import { getLocalState, setLocalState } from '../db/repo';
import { localDateStamp } from '../db/autoBackup';
import { desktop } from '../desktop';
import type { BackupFileInfo } from '../env';
import { formatBytes, formatDateTime, nowIso } from '../utils';

function todayStamp(): string {
  return localDateStamp();
}

export default function SettingsPage() {
  const { rev, bump, info, isElectron } = useApp();
  const { message, modal } = App.useApp();

  const defaultBackupDir = info?.documentsDir ? `${info.documentsDir}\\厦金大桥测控中心项目管理备份` : '';
  const [backupDir, setBackupDir] = useState<string>(() => {
    try {
      return getLocalState('backupDir') ?? '';
    } catch {
      return '';
    }
  });
  const [autoBackup, setAutoBackup] = useState<boolean>(() => {
    try {
      return getLocalState('autoBackup') === '1';
    } catch {
      return false;
    }
  });
  const [backups, setBackups] = useState<BackupFileInfo[]>([]);
  const [busy, setBusy] = useState(false);
  const [libDir, setLibDir] = useState<string>(info?.libraryDir ?? '');
  const [schemaVer, setSchemaVer] = useState(0);
  const dirInit = useRef(false);

  // 没设置过备份文件夹时，默认用「文档\厦金大桥测控中心项目管理备份」（只初始化一次，用户清空输入时不再强行改回）
  useEffect(() => {
    if (dirInit.current || !defaultBackupDir) return;
    dirInit.current = true;
    if (!backupDir) setBackupDir(defaultBackupDir);
  }, [backupDir, defaultBackupDir]);

  useEffect(() => {
    setLibDir(info?.libraryDir ?? '');
  }, [info?.libraryDir]);

  useEffect(() => {
    try {
      setSchemaVer(schemaVersion());
    } catch {
      setSchemaVer(0);
    }
  }, [rev]);

  const refreshBackups = useCallback(
    async (dir: string) => {
      if (!isElectron || !dir) {
        setBackups([]);
        return;
      }
      try {
        setBackups(await desktop.backupList(dir));
      } catch {
        setBackups([]);
      }
    },
    [isElectron],
  );

  useEffect(() => {
    void refreshBackups(backupDir);
  }, [backupDir, refreshBackups, rev]);

  const pickBackupDir = async () => {
    if (!isElectron) {
      message.info('浏览器预览模式不支持选择备份文件夹');
      return;
    }
    const dir = await desktop.pickDirectory();
    if (!dir) return;
    setBackupDir(dir);
    try {
      setLocalState('backupDir', dir);
    } catch {
      /* ignore */
    }
    message.success('备份文件夹已设置');
  };

  const writeBackupToDir = useCallback(
    async (silent: boolean) => {
      if (!isElectron) {
        message.info('浏览器预览模式不支持备份文件夹');
        return;
      }
      if (!backupDir) {
        message.warning('请先选择备份文件夹');
        return;
      }
      setBusy(true);
      try {
        const bytes = exportBytes();
        const r = await desktop.backupWrite(backupDir, bytes);
        if (r.ok) {
          try {
            setLocalState('lastBackupAt', nowIso());
            // 用本地日期记录「今天已备份」，避免 UTC / 本地时区跨天时重复自动备份
            setLocalState('lastBackupDate', todayStamp());
          } catch {
            /* ignore */
          }
          await refreshBackups(backupDir);
          bump();
          if (!silent) message.success('备份已保存：' + (r.path ?? ''));
        } else if (!silent) {
          message.error('备份失败：' + (r.error ?? '未知错误'));
        }
      } catch (e) {
        if (!silent) message.error('备份失败：' + (e instanceof Error ? e.message : String(e)));
      } finally {
        setBusy(false);
      }
    },
    [backupDir, isElectron, message, refreshBackups, bump],
  );

  const restoreFromBackup = (file: BackupFileInfo) => {
    modal.confirm({
      title: '从这个备份恢复？',
      content: `恢复会用备份「${file.name}」完全替换当前所有数据，且不可撤销。建议先做一份当前备份。是否继续？`,
      okText: '恢复并替换',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        const r = await desktop.backupRead(file.path);
        if (!r.ok || !r.bytes) {
          message.error(r.error || '读取备份失败');
          return;
        }
        const rep = await replaceWithBackupBytes(r.bytes);
        if (rep.ok) {
          message.success('恢复成功，正在重新加载…');
          setTimeout(() => window.location.reload(), 600);
        } else {
          message.error(rep.error || '恢复失败');
        }
      },
    });
  };

  const restoreFromFile = () => {
    modal.confirm({
      title: '从备份文件恢复？',
      content: '选择一个 .sqlite 备份文件，恢复会用备份完全替换当前所有数据，且不可撤销。是否继续？',
      okText: '选择备份文件',
      okButtonProps: { danger: true },
      cancelText: '取消',
      onOk: async () => {
        const r = await importBackup();
        if (r.ok) {
          message.success('恢复成功，正在重新加载…');
          setTimeout(() => window.location.reload(), 600);
        } else if (!r.canceled) {
          message.error(r.error || '恢复失败');
        }
      },
    });
  };

  const exportToFile = async () => {
    try {
      const r = await exportBackup();
      if (r.ok) message.success('备份已导出：' + (r.path ?? ''));
      else if (!r.canceled) message.error('导出失败');
    } catch (e) {
      message.error('导出失败：' + (e instanceof Error ? e.message : String(e)));
    }
  };

  const changeLibraryDir = async () => {
    if (!isElectron) {
      message.info('浏览器预览模式不支持修改附件目录');
      return;
    }
    const r = await desktop.chooseLibraryDir();
    if (!r.ok) {
      if (!r.canceled) message.error(r.error || '设置失败');
      return;
    }
    setLibDir(r.dir ?? '');
    message.success(`附件目录已切换到：${r.dir ?? ''}${r.copied ? `（已复制 ${r.copied} 个已有文件）` : ''}，重新打开程序后完全生效`);
  };

  const columns: ColumnsType<BackupFileInfo> = [
    {
      title: '备份文件',
      render: (_, f) => (
        <Typography.Text code copyable={{ text: f.path }} style={{ fontSize: 12 }}>
          {f.name}
        </Typography.Text>
      ),
    },
    { title: '大小', width: 92, render: (_, f) => formatBytes(f.size) },
    { title: '时间', width: 150, render: (_, f) => formatDateTime(new Date(f.modified).toISOString()) },
    {
      title: '操作',
      width: 90,
      render: (_, f) => (
        <Button size="small" danger onClick={() => restoreFromBackup(f)}>
          恢复
        </Button>
      ),
    },
  ];

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2 className="page-title">设置</h2>
          <div className="page-sub">数据与备份 · 附件存放位置 · 本地存储信息</div>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={bump}>
            刷新
          </Button>
        </Space>
      </div>

      <Row gutter={[14, 14]}>
        <Col xs={24} lg={12}>
          <Card size="small" title="数据与备份">
            <Descriptions column={1} size="small" colon={false} labelStyle={{ width: 112 }}>
              <Descriptions.Item label="数据目录">
                <Typography.Text code copyable={{ text: info?.dataDir ?? '' }} style={{ fontSize: 12 }}>
                  {info?.dataDir ?? '—'}
                </Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="数据库文件">
                <Typography.Text code copyable={{ text: info?.dbPath ?? '' }} style={{ fontSize: 12 }}>
                  {info?.dbPath ?? '—'}
                </Typography.Text>
              </Descriptions.Item>
              <Descriptions.Item label="数据库版本">v{schemaVer}</Descriptions.Item>
            </Descriptions>

            <div className="cv-field" style={{ marginTop: 10 }}>
              <label>备份文件夹</label>
              <Space.Compact style={{ width: '100%' }}>
                <Input
                  value={backupDir}
                  onChange={(e) => setBackupDir(e.target.value)}
                  onBlur={() => {
                    try {
                      setLocalState('backupDir', backupDir.trim());
                    } catch {
                      /* ignore */
                    }
                  }}
                  placeholder="例如 D:\项目备份\厦金大桥测控中心"
                />
                <Button icon={<FolderOpenOutlined />} onClick={() => void pickBackupDir()}>
                  选择文件夹
                </Button>
              </Space.Compact>
              <div className="cv-muted" style={{ fontSize: 12, marginTop: 4 }}>
                备份文件夹可以放在另一块硬盘或移动硬盘上，换电脑时把这里的 .sqlite 拷走即可恢复。
              </div>
            </div>

            <Space wrap style={{ marginTop: 10 }}>
              <Button
                type="primary"
                icon={<SaveOutlined />}
                loading={busy}
                disabled={!isElectron}
                onClick={() => void writeBackupToDir(false)}
              >
                立即备份
              </Button>
              <Button icon={<DownloadOutlined />} disabled={!isElectron} onClick={() => void exportToFile()}>
                备份到文件…
              </Button>
              <Button icon={<UploadOutlined />} disabled={!isElectron} onClick={restoreFromFile}>
                从备份文件恢复…
              </Button>
            </Space>

            <div className="cv-field cv-field-inline" style={{ marginTop: 12 }}>
              <label>自动备份（每天首次启动时自动备份一份）</label>
              <Tooltip title="默认关闭。开启后每次启动检查当天是否已备份，没有则自动备份到上面的备份文件夹">
                <Switch
                  checked={autoBackup}
                  onChange={(checked) => {
                    setAutoBackup(checked);
                    try {
                      setLocalState('autoBackup', checked ? '1' : '0');
                    } catch {
                      /* ignore */
                    }
                    if (!checked) {
                      message.info('已关闭自动备份');
                      return;
                    }
                    message.success('已开启自动备份：每天首次启动自动备份一份');
                    // 开启时如果今天还没备份过，立即备份一份
                    let lastDate = '';
                    try {
                      lastDate = getLocalState('lastBackupDate') ?? '';
                      if (!lastDate) {
                        const at = getLocalState('lastBackupAt') ?? '';
                        if (at) {
                          const d = new Date(at);
                          if (!Number.isNaN(d.getTime())) lastDate = localDateStamp(d);
                        }
                      }
                    } catch {
                      lastDate = '';
                    }
                    if (backupDir && lastDate !== todayStamp()) void writeBackupToDir(true);
                  }}
                />
              </Tooltip>
            </div>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card
            size="small"
            title={
              <span>
                备份列表
                <Tag color="blue" style={{ marginLeft: 8 }}>
                  {backups.length} 份
                </Tag>
              </span>
            }
            extra={
              <Button size="small" icon={<ReloadOutlined />} onClick={() => void refreshBackups(backupDir)}>
                刷新
              </Button>
            }
          >
            <Table<BackupFileInfo>
              rowKey="path"
              size="small"
              columns={columns}
              dataSource={backups}
              pagination={{ pageSize: 8, hideOnSinglePage: true }}
              locale={{ emptyText: '备份文件夹里还没有备份文件，点「立即备份」生成一份' }}
            />
          </Card>

          <Card size="small" title="附件（资料库文件）存放位置" style={{ marginTop: 14 }}>
            <Descriptions column={1} size="small" colon={false} labelStyle={{ width: 112 }}>
              <Descriptions.Item label="当前目录">
                <Typography.Text code copyable={{ text: libDir }} style={{ fontSize: 12 }}>
                  {libDir || '—'}
                </Typography.Text>
              </Descriptions.Item>
            </Descriptions>
            <div className="cv-muted" style={{ fontSize: 12, margin: '6px 0 10px' }}>
              资料库里导入的规范文件默认放在软件数据目录。可以改到别的硬盘，已有的文件会自动复制过去（原文件保留）。
            </div>
            <Button icon={<FolderOpenOutlined />} disabled={!isElectron} onClick={() => void changeLibraryDir()}>
              更换附件目录…
            </Button>
          </Card>

          <Card size="small" title="提示" style={{ marginTop: 14 }}>
            <ul className="arch-list">
              <li>「备份到文件…」会弹出保存对话框，可存到任意位置（U 盘、网盘同步目录等）。</li>
              <li>恢复备份会完全替换当前数据库，操作前请先做一份当前备份。</li>
              <li>卸载软件默认保留 data 目录里的用户数据；换电脑只需拷贝这一份 .sqlite 文件。</li>
              <li>文件全文索引保存在数据库里，恢复备份后无需重新建立。</li>
            </ul>
          </Card>
        </Col>
      </Row>
    </div>
  );
}
