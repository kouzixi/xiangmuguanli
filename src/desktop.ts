// 桌面能力适配层：Electron 里用 preload 暴露的 window.desktop；
// 纯浏览器（vite dev:web）下退化为 localStorage 持久化，方便快速预览界面。
import type { AppInfo, DesktopBridge, PickedFile } from './env';

const DB_KEY = 'projectkeeper_web_db_b64';

function bytesToB64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const webFallback: DesktopBridge = {
  isElectron: false,
  async appInfo(): Promise<AppInfo> {
    return {
      version: '2.2.0',
      name: '厦金大桥测控中心项目管理',
      electron: '',
      chrome: navigator.userAgent,
      node: '',
      platform: 'web',
      dataDir: 'localStorage',
      dbPath: `localStorage://${DB_KEY}`,
      isDev: true,
    };
  },
  async getSqlWasm() {
    return null;
  },
  async dbRead() {
    const b64 = localStorage.getItem(DB_KEY);
    return b64 ? b64ToBytes(b64) : null;
  },
  async dbWrite(bytes: Uint8Array) {
    try {
      localStorage.setItem(DB_KEY, bytesToB64(bytes));
      return { ok: true, path: `localStorage://${DB_KEY}` };
    } catch (e) {
      return { ok: false, path: `localStorage://${DB_KEY}`, error: String(e) };
    }
  },
  async dbExport() {
    return { ok: false, canceled: true };
  },
  async dbImport() {
    return { ok: false, canceled: true };
  },
  async updateStatus() {
    return { state: 'dev', message: '浏览器预览模式不支持自动更新' };
  },
  async checkForUpdates() {
    return { state: 'dev', message: '浏览器预览模式不支持自动更新' };
  },
  async installUpdate() {
    return { ok: false, error: '浏览器预览模式不支持自动更新' };
  },
  onUpdateStatus() {
    return () => {};
  },
  async pickFiles(): Promise<PickedFile[]> {
    return [];
  },
  async pickFolders(): Promise<PickedFile[]> {
    return [];
  },
  async pickDirectory() {
    return null;
  },
  async statPaths() {
    return [];
  },
  async readFile() {
    return { ok: false, error: '浏览器预览模式不支持读取本机文件' };
  },
  async openPath() {
    return { ok: false, error: '浏览器模式不支持打开本地文件' };
  },
  async showItemInFolder() {
    return false;
  },
  async openExternal(url: string) {
    window.open(url, '_blank', 'noopener');
    return { ok: true, error: null };
  },
  async importLibraryFile() {
    return null;
  },
  async openLibraryFile() {
    return { ok: false, error: '浏览器模式不支持打开资料库文件' };
  },
  async showLibraryFile() {
    return false;
  },
  async extractText() {
    return { ok: false, status: 'unsupported', text: '', message: '浏览器预览模式不支持建立文件全文索引' };
  },
  async backupWrite() {
    return { ok: false, error: '浏览器预览模式不支持写入备份文件夹' };
  },
  async backupList() {
    return [];
  },
  async backupRead() {
    return { ok: false, error: '浏览器预览模式不支持读取备份文件' };
  },
  async libraryDir() {
    return '';
  },
  async chooseLibraryDir() {
    return { ok: false, canceled: true };
  },
};

export const desktop: DesktopBridge =
  (typeof window !== 'undefined' && window.desktop) || webFallback;

export const isElectron = desktop.isElectron;
export type { AppInfo, PickedFile };
