import { useEffect, useMemo, useState } from 'react';
import { App, Button, Card, Col, Descriptions, Row, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { CloudUploadOutlined, DownloadOutlined, ReloadOutlined, UploadOutlined, CloudDownloadOutlined, CheckCircleOutlined } from '@ant-design/icons';
import { desktop } from '../desktop';
import type { UpdateStatus } from '../env';
import { useApp } from '../app-context';
import {
  clearOutbox,
  listLocalState,
  listOutbox,
  outboxTableStats,
  outboxTotal,
} from '../db/repo';
import { exportBackup, importBackup, schemaVersion } from '../db/database';
import type { OutboxRow } from '../types';
import { formatDateTime } from '../utils';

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

export default function SyncPage() {
  const { rev, bump, info, isElectron } = useApp();
  const { message, modal } = App.useApp();
  const [exporting, setExporting] = useState(false);
  const [schemaVer, setSchemaVer] = useState(0);
  const [update, setUpdate] = useState<UpdateStatus>({ state: 'idle', message: '' });
  const [checking, setChecking] = useState(false);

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

  const checkUpdate = async () => {
    setChecking(true);
    try {
      const r = await desktop.checkForUpdates();
      setUpdate(r);
      if (r.state === 'latest') message.success('当前已是最新版本');
      else if (r.state === 'error' || r.state === 'dev') message.info(r.message);
      else message.info(r.message || '已开始检查更新');
    } finally {
      setChecking(false);
    }
  };

  const total = useMemo(() => outboxTotal(), [rev]);
  const stats = useMemo(() => outboxTableStats(), [rev]);
  const rows = useMemo(() => listOutbox(80), [rev]);
  const local = useMemo(() => listLocalState(), [rev]);

  useEffect(() => {
    try {
      setSchemaVer(schemaVersion());
    } catch {
      setSchemaVer(0);
    }
  }, [rev]);

  const simulateUpload = () => {
    modal.confirm({
      title: '模拟上传并清空待上传队列？',
      content:
        '真实云同步中，这一步会把 outbox 里的记录上传到云端、成功后从队列删除。当前为本地原型，只清空队列。',
      okText: '模拟上传',
      cancelText: '取消',
      onOk: () => {
        clearOutbox();
        bump();
        message.success('已模拟上传，待上传队列已清空');
      },
    });
  };

  const doExport = async () => {
    setExporting(true);
    try {
      const r = await exportBackup();
      if (r.ok) {
        message.success('备份已导出：' + (r.path ?? ''));
      } else if (!r.canceled) {
        message.error('导出失败');
      }
    } catch (e) {
      message.error('导出失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setExporting(false);
    }
  };

  const doImport = () => {
    modal.confirm({
      title: '导入数据库备份？',
      content:
        '导入会用备份文件完全替换当前所有数据，且不可撤销。建议先导出一份当前备份。是否继续？',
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

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h2 className="page-title">同步队列（预留）</h2>
          <div className="page-sub">
            软删除 + 触发器登记的原则在这里可见：本地每次改动都会自动进入 sync_outbox，二期接入云端账号后即可上传
          </div>
        </div>
        <Space>
          <Button icon={<ReloadOutlined />} onClick={bump}>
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
              <Descriptions.Item label="当前版本">v{info?.version ?? '2.0.1'}</Descriptions.Item>
              <Descriptions.Item label="更新状态">{update.message || '尚未检查'}</Descriptions.Item>
            </Descriptions>
            <div className="cv-muted" style={{ fontSize: 12 }}>
              安装版启动时自动检查 GitHub Releases 上的新版本；新版本会自动下载，下载完成后点「重启安装」完成升级。
            </div>
          </Card>
        </Col>

        <Col xs={24}>
          <Card size="small" title="本地数据库">
            <Descriptions column={{ xs: 1, md: 2 }} size="small" colon={false} labelStyle={{ width: 110 }}>
              <Descriptions.Item label="运行模式">
                {isElectron ? `桌面版（Electron ${info?.electron ?? ''}）` : '浏览器预览（localStorage 持久化）'}
              </Descriptions.Item>
              <Descriptions.Item label="应用版本">v{info?.version ?? '0.1.0'}</Descriptions.Item>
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
                <Button size="small" type="primary" icon={<CloudUploadOutlined />} disabled={total === 0} onClick={simulateUpload}>
                  模拟上传并清空队列
                </Button>
              </Space>
            }
          >
            <div className="outbox-stats">
              {stats.length === 0 ? (
                <span className="cv-muted">队列为空（所有改动都已「上传」）</span>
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

        <Col xs={24} lg={12}>
          <Card size="small" title="架构说明：数据模型 + 软删除 + 触发器同步">
            <ol className="arch-list">
              <li>
                <b>统一字段</b>：所有业务表都带 <code>id / created_at / updated_at / deleted_at</code>；
                删除一律是软删除（写 <code>deleted_at</code>），不物理删除数据。
              </li>
              <li>
                <b>自动登记</b>：每张可同步表上都挂了 <code>AFTER INSERT / AFTER UPDATE</code> 触发器，
                任何改动自动写入 <code>sync_outbox</code>，业务代码不需要关心上传。
              </li>
              <li>
                <b>防回环</b>：云端记录写入前先在 <code>sync_incoming</code> 登记同 <code>row_id + updated_at</code>，
                触发器看到就不再登记为待上传。
              </li>
              <li>
                <b>本机状态</b>：<code>local_state</code> 只存设备号、同步游标、数据密钥等，不参与同步。
              </li>
              <li>
                <b>文件身份</b>：画布里的文件引用记录 <code>path + fingerprint</code>（名称+大小+修改时间的指纹），
                文件被移动/改名后可据此重新定位；文件本身从不复制、不移动。
              </li>
            </ol>
          </Card>
        </Col>

        <Col xs={24} lg={12}>
          <Card size="small" title="本机状态 local_state">
            <Table<{ key: string; value: string }>
              rowKey="key"
              size="small"
              pagination={false}
              dataSource={local}
              locale={{ emptyText: '暂无本机状态记录（设备号、同步游标等在接入云端账号后写入）' }}
              columns={[
                { title: '键', dataIndex: 'key', width: 180, render: (v: string) => <Typography.Text code>{v}</Typography.Text> },
                { title: '值', dataIndex: 'value', render: (v: string) => <Typography.Text ellipsis={{ tooltip: v }}>{v}</Typography.Text> },
              ]}
            />
          </Card>
        </Col>
      </Row>
    </div>
  );
}
