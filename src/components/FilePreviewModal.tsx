import { useEffect, useMemo, useState } from 'react';
import { App, Button, Modal, Space, Spin, Tag } from 'antd';
import { ExportOutlined, FolderOpenOutlined, ReloadOutlined } from '@ant-design/icons';
import { desktop } from '../desktop';
import { formatBytes } from '../utils';
import DxfViewer from './DxfViewer';

export type PreviewKind = 'image' | 'pdf' | 'dxf' | 'text' | 'unsupported';

const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg', 'ico', 'avif']);
const TEXT_EXT = new Set([
  'txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'xml', 'yaml', 'yml', 'log', 'ini', 'conf',
  'js', 'mjs', 'cjs', 'ts', 'tsx', 'jsx', 'py', 'java', 'c', 'cpp', 'h', 'hpp', 'cs', 'go', 'rs', 'sql',
  'html', 'htm', 'css', 'scss', 'less', 'sh', 'bat', 'ps1',
]);

export function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i >= 0 ? name.slice(i + 1).toLowerCase() : '';
}

export function previewKindOf(name: string): PreviewKind {
  const ext = extOf(name);
  if (IMAGE_EXT.has(ext)) return 'image';
  if (ext === 'pdf') return 'pdf';
  if (ext === 'dxf') return 'dxf';
  if (TEXT_EXT.has(ext)) return 'text';
  return 'unsupported';
}

function decodeText(bytes: Uint8Array): string {
  try {
    const utf8 = new TextDecoder('utf-8').decode(bytes);
    if (!utf8.includes('\uFFFD')) return utf8;
    // 中文 DXF / 文本常见 GBK 编码
    try {
      return new TextDecoder('gbk').decode(bytes);
    } catch {
      return utf8;
    }
  } catch {
    return '';
  }
}

interface Props {
  open: boolean;
  path: string;
  name: string;
  onClose: () => void;
}

export default function FilePreviewModal({ open, path, name, onClose }: Props) {
  const { message } = App.useApp();
  const kind = useMemo(() => previewKindOf(name), [name]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [size, setSize] = useState<number | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    let objectUrl: string | null = null;
    setLoading(true);
    setError(null);
    setText('');
    setSize(null);
    setUrl(null);

    (async () => {
      try {
        if (!desktop.isElectron) {
          throw new Error('浏览器预览模式不支持读取本机文件，请使用桌面版');
        }
        if (kind === 'unsupported') {
          const res = await desktop.statPaths([path]);
          if (alive) setSize(res[0]?.size ?? null);
          return;
        }
        const res = await desktop.readFile(path);
        if (!alive) return;
        if (!res.ok || !res.bytes) throw new Error(res.error || '读取文件失败');
        setSize(res.size ?? res.bytes.byteLength);
        if (kind === 'image') {
          const ext = extOf(name);
          const mime =
            ext === 'svg' ? 'image/svg+xml'
              : ext === 'ico' ? 'image/x-icon'
                : ext === 'avif' ? 'image/avif'
                  : `image/${ext === 'jpg' ? 'jpeg' : ext}`;
          objectUrl = URL.createObjectURL(new Blob([new Uint8Array(res.bytes)], { type: mime }));
          setUrl(objectUrl);
        } else if (kind === 'pdf') {
          objectUrl = URL.createObjectURL(new Blob([new Uint8Array(res.bytes)], { type: 'application/pdf' }));
          setUrl(objectUrl);
        } else {
          setText(decodeText(res.bytes));
        }
      } catch (e) {
        if (alive) setError(e instanceof Error ? e.message : String(e));
      } finally {
        if (alive) setLoading(false);
      }
    })();

    return () => {
      alive = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [open, path, name, kind, tick]);

  const openExternal = async () => {
    const r = await desktop.openPath(path);
    if (!r.ok) message.warning('无法打开：' + (r.error ?? '路径不存在'));
  };

  const unsupportedExt = extOf(name);

  return (
    <Modal
      open={open}
      onCancel={onClose}
      width={1040}
      centered
      destroyOnClose
      footer={null}
      title={
        <div className="preview-title">
          <span className="preview-title-name" title={path}>
            {name}
          </span>
          {kind === 'dxf' ? <Tag color="cyan">CAD · DXF</Tag> : null}
          {kind === 'pdf' ? <Tag color="red">PDF</Tag> : null}
          {kind === 'image' ? <Tag color="green">图片</Tag> : null}
          {kind === 'text' ? <Tag>文本</Tag> : null}
          {size != null ? <span className="cv-muted">{formatBytes(size)}</span> : null}
        </div>
      }
    >
      <div className="preview-body">
        {loading ? (
          <div className="preview-center">
            <Spin />
            <div className="cv-muted" style={{ marginTop: 10 }}>正在读取文件…</div>
          </div>
        ) : error ? (
          <div className="preview-empty">
            <b>预览失败</b>
            <p>{error}</p>
          </div>
        ) : kind === 'image' && url ? (
          <div className="preview-image-wrap">
            <img src={url} alt={name} className="preview-image" />
          </div>
        ) : kind === 'pdf' && url ? (
          <iframe className="preview-pdf" src={url} title={name} />
        ) : kind === 'dxf' ? (
          <DxfViewer text={text} fileName={name} />
        ) : kind === 'text' ? (
          <pre className="preview-text">{text}</pre>
        ) : (
          <div className="preview-empty">
            <b>暂不支持内置预览的格式{unsupportedExt ? `（.${unsupportedExt}）` : ''}</b>
            <p>可预览：图片（png/jpg/webp/gif/bmp/svg）、PDF、DXF（CAD 图纸）、常见文本/代码/CSV/JSON/Markdown。</p>
            <p className="cv-muted">DWG、Office 文档等二进制格式请点击下方按钮用系统默认程序打开。</p>
          </div>
        )}
      </div>

      <div className="preview-foot">
        <Space>
          <Button icon={<ReloadOutlined />} onClick={() => setTick((t) => t + 1)}>
            重新读取
          </Button>
          <Button icon={<FolderOpenOutlined />} onClick={() => void openExternal()}>
            用系统程序打开
          </Button>
          <Button icon={<ExportOutlined />} onClick={() => void desktop.showItemInFolder(path)}>
            在文件夹中显示
          </Button>
        </Space>
        <span className="cv-muted preview-path" title={path}>
          {path}
        </span>
      </div>
    </Modal>
  );
}
