import { useState } from 'react';
import { App, Button, Input, Modal, Space, Typography } from 'antd';
import { CloudSyncOutlined, FolderOpenOutlined, ImportOutlined } from '@ant-design/icons';
import { desktop, isElectron } from '../desktop';
import { seedDemoIfNeeded } from '../db/seed';
import {
  cleanupSampleData,
  detectSampleData,
  importProjectPackage,
  readProjectPackage,
  summarizeImportResult,
} from '../db/projectPackage';
import { parseConnectCode, setSyncConfig, syncNow, testSyncConnection } from '../db/syncEngine';

export type WelcomeChoiceKind = 'blank' | 'import' | 'sync';

export interface WelcomeWizardProps {
  open: boolean;
  onClose: () => void;
  onDone: (kind: WelcomeChoiceKind) => void;
}

function ChoiceCard(props: {
  icon: React.ReactNode;
  title: string;
  desc: string;
  onClick: () => void;
  disabled?: boolean;
}) {
  const [hover, setHover] = useState(false);
  return (
    <button
      type="button"
      disabled={props.disabled}
      onClick={props.onClick}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      style={{
        display: 'flex',
        alignItems: 'flex-start',
        gap: 14,
        width: '100%',
        textAlign: 'left',
        padding: '14px 16px',
        borderRadius: 10,
        border: `1px solid ${hover ? '#2563eb' : 'var(--line, #e5e7eb)'}`,
        background: hover ? 'rgba(37, 99, 235, 0.06)' : 'transparent',
        cursor: props.disabled ? 'not-allowed' : 'pointer',
        opacity: props.disabled ? 0.6 : 1,
        transition: 'all 0.15s ease',
      }}
    >
      <span style={{ fontSize: 22, color: '#2563eb', lineHeight: 1.2, marginTop: 2 }}>{props.icon}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: 'block', fontSize: 15, fontWeight: 600, marginBottom: 4 }}>{props.title}</span>
        <span style={{ display: 'block', fontSize: 12.5, color: 'var(--muted, #6b7280)', lineHeight: 1.6 }}>
          {props.desc}
        </span>
      </span>
    </button>
  );
}

export default function WelcomeWizard({ open, onClose, onDone }: WelcomeWizardProps) {
  const { message } = App.useApp();
  const [busyKind, setBusyKind] = useState<WelcomeChoiceKind | null>(null);
  const [syncOpen, setSyncOpen] = useState(false);
  const [syncCode, setSyncCode] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);

  const runBlank = () => {
    if (busyKind) return;
    setBusyKind('blank');
    try {
      seedDemoIfNeeded();
      onDone('blank');
    } catch (e) {
      message.error('创建项目骨架失败：' + (e instanceof Error ? e.message : String(e)));
    } finally {
      setBusyKind(null);
    }
  };

  const runImport = async () => {
    if (busyKind) return;
    if (!isElectron) {
      message.info('浏览器预览模式不支持导入项目包');
      return;
    }
    setBusyKind('import');
    try {
      const r = await readProjectPackage();
      if (!r.ok) {
        if (!r.canceled) message.error(r.error || '读取项目包失败');
        return;
      }
      const out = await importProjectPackage(r, { cleanupSamples: true, conflict: 'copy' });
      message.success(summarizeImportResult(out), 6);
      const dir = r.stashDir;
      if (dir) await desktop.projectImportCleanup(dir);
      onDone('import');
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setBusyKind(null);
    }
  };

  const runSync = async () => {
    if (syncBusy) return;
    const parsed = parseConnectCode(syncCode);
    if (!parsed) {
      message.error('连接码格式不正确');
      return;
    }
    setSyncBusy(true);
    setBusyKind('sync');
    try {
      const url = `http://${parsed.host}:${parsed.port}`;
      setSyncConfig({ serverUrl: url, token: parsed.token, autoSync: true });
      const test = await testSyncConnection(url, parsed.token);
      if (!test.ok) {
        message.error(test.error || '无法连接服务器');
        return;
      }
      const res = await syncNow();
      if (!res.ok) {
        message.error(res.error || '同步失败');
        return;
      }
      try {
        if (detectSampleData().hasAny) cleanupSampleData();
      } catch {
        /* 清理示例数据失败不影响连接 */
      }
      message.success(`已连接并同步 ${res.pulled} 条记录`, 6);
      onDone('sync');
    } catch (e) {
      message.error(e instanceof Error ? e.message : String(e));
    } finally {
      setSyncBusy(false);
      setBusyKind(null);
    }
  };

  const muted: React.CSSProperties = { fontSize: 12, color: 'var(--muted, #6b7280)', lineHeight: 1.6 };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      closable={false}
      maskClosable={false}
      keyboard={false}
      footer={null}
      width={640}
      title="欢迎使用 厦金大桥测控中心项目管理"
    >
      <div style={{ marginTop: 4, marginBottom: 14, fontSize: 13, color: 'var(--muted, #6b7280)' }}>
        第一次使用，请选择如何开始
      </div>

      <Space direction="vertical" size={12} style={{ width: '100%' }}>
        <ChoiceCard
          icon={<FolderOpenOutlined />}
          title="从空白项目开始"
          desc="创建「厦金大桥测控中心」项目骨架（已预置测控常用主题），之后自行添加资料"
          onClick={runBlank}
          disabled={!!busyKind}
        />

        <div>
          <ChoiceCard
            icon={<ImportOutlined />}
            title="导入同事发来的项目包"
            desc="选择 .xjjtproj 文件，导入后可选择清理示例数据"
            onClick={() => void runImport()}
            disabled={!!busyKind}
          />
          <div style={{ ...muted, marginTop: 6, paddingLeft: 4 }}>
            还没有项目包？请整理好项目的同事在项目上右键 →「导出项目包…」发给你
          </div>
        </div>

        <div>
          <ChoiceCard
            icon={<CloudSyncOutlined />}
            title="连接团队服务器"
            desc="粘贴服务器电脑上的连接码，同步整个团队的数据"
            onClick={() => setSyncOpen((v) => !v)}
            disabled={!!busyKind}
          />
          {syncOpen && (
            <div style={{ marginTop: 8, paddingLeft: 4 }}>
              <Space.Compact style={{ width: '100%' }}>
                <Input
                  value={syncCode}
                  onChange={(e) => setSyncCode(e.target.value)}
                  onPressEnter={() => void runSync()}
                  placeholder="粘贴连接码，例如 xjjt://sync?host=…"
                  allowClear
                />
                <Button type="primary" loading={syncBusy} disabled={!!busyKind && !syncBusy} onClick={() => void runSync()}>
                  连接
                </Button>
              </Space.Compact>
              <div style={{ ...muted, marginTop: 6 }}>
                服务器电脑：设置 → 同步队列 → 开启「本机作为同步服务端」→ 显示连接二维码
              </div>
            </div>
          )}
        </div>
      </Space>

      <div style={{ ...muted, marginTop: 16, textAlign: 'center' }}>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          这些选择之后都可以在「设置」和「同步队列」页面更改。
        </Typography.Text>
      </div>
    </Modal>
  );
}
