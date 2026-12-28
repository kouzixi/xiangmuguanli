// 桌面能力适配层：Electron 里用 preload 暴露的 window.desktop；
// 纯浏览器（vite dev:web）下退化为 localStorage 持久化，方便快速预览界面。
import type { AppInfo, DesktopBridge, PickedFile, SyncServerState } from './env';
import type { NearbyState } from './types';

function emptySyncServerState(): SyncServerState {
  return {
    enabled: false,
    running: false,
    port: 0,
    configuredPort: 0,
    token: '',
    connectCode: '',
    dataDir: '',
    dataFile: '',
    changeCount: 0,
    seq: 0,
    error: '浏览器预览模式不支持同步服务端',
    urls: [],
    storageRoot: '',
    storageReady: false,
    updatesDir: '',
  };
}

const EMPTY_NEARBY_STATE: NearbyState = {
  device: { deviceId: '', name: '', ip: '127.0.0.1', ips: [], nics: [], port: 0, udpPort: 0, visible: false, enabled: false },
  settings: { name: '', visible: false, enabled: false, receiveDir: '', concurrency: 1, udpPort: 0, httpPort: 0, downloadUrl: '', manualPeers: [] },
  peers: [],
  activeTransfers: [],
  share: null,
};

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
      version: '2.9.0',
      name: '厦金大桥测控中心项目管理',
      deviceName: '',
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
  getPathForFile() {
    return '';
  },
  async nearbyState() {
    return EMPTY_NEARBY_STATE;
  },
  async nearbyUpdateSettings() {
    return EMPTY_NEARBY_STATE;
  },
  async nearbyPickReceiveDir() {
    return { ok: false, canceled: true };
  },
  async nearbyOpenReceiveDir() {
    return { ok: false, error: '浏览器预览模式不支持' };
  },
  async nearbySend() {
    return { ok: false, error: '浏览器预览模式不支持局域网传输，请使用桌面版' };
  },
  async nearbyCancel() {
    return { ok: false, error: '浏览器预览模式不支持' };
  },
  async nearbyShare() {
    return { ok: false, error: '浏览器预览模式不支持共享下载，请使用桌面版' };
  },
  async nearbyShareAdd() {
    return { ok: false, error: '浏览器预览模式不支持共享下载，请使用桌面版' };
  },
  async nearbyShareRemove() {
    return { ok: false, error: '浏览器预览模式不支持共享下载，请使用桌面版' };
  },
  async nearbyStopShare() {
    return { ok: false };
  },
  async nearbyManualAdd() {
    return { ok: false, error: '浏览器预览模式不支持' };
  },
  async nearbyRefresh() {
    return EMPTY_NEARBY_STATE;
  },
  async nearbyCopyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  },
  onNearbyState() {
    return () => {};
  },
  onNearbyEvent() {
    return () => {};
  },
  async syncServerState() {
    return emptySyncServerState();
  },
  async syncServerUpdate() {
    return emptySyncServerState();
  },
  async syncPickDataDir() {
    return { ok: false, canceled: true };
  },
  async syncPickStorageRoot() {
    return { ok: false, canceled: true };
  },
  async syncGenerateToken() {
    return emptySyncServerState();
  },
  async syncRequest() {
    return { ok: false, error: '浏览器预览模式不支持同步' };
  },
  async syncUploadFile() {
    return { ok: false, error: '浏览器预览模式不支持文件同步，请使用桌面版' };
  },
  async syncDownloadFile() {
    return { ok: false, error: '浏览器预览模式不支持文件同步，请使用桌面版' };
  },
  onSyncFileEvent() {
    return () => {};
  },
  async projectExport() {
    return { ok: false, error: '仅桌面版支持' };
  },
  async projectPickSavePath() {
    return { ok: false, error: '仅桌面版支持' };
  },
  async projectImportRead() {
    return { ok: false, error: '仅桌面版支持' };
  },
  async projectImportCleanup() {
    return { ok: false, error: '仅桌面版支持' };
  },
  async projectImportPlaceFile() {
    return { ok: false, error: '仅桌面版支持' };
  },
  async deskList() {
    return { ok: true, items: [], totalSize: 0, watchDirs: [], autoCollect: false, deskDir: '' };
  },
  async deskAddFiles() {
    return { ok: false, canceled: true } as never;
  },
  async deskAddPaths() {
    return { ok: false, canceled: true } as never;
  },
  async deskAutoDetectWatchDirs() {
    return { ok: true, items: [], totalSize: 0, watchDirs: [], autoCollect: false, deskDir: '', detected: [] };
  },
  async deskPhoneInfo() {
    return { ok: false, running: false, port: 0, token: '', urls: [] };
  },
  async deskRemove() {
    return { ok: true, items: [], totalSize: 0, watchDirs: [], autoCollect: false, deskDir: '' };
  },
  async deskClear() {
    return { ok: true, items: [], totalSize: 0, watchDirs: [], autoCollect: false, deskDir: '' };
  },
  async deskSetNote() {
    return { ok: true, items: [], totalSize: 0, watchDirs: [], autoCollect: false, deskDir: '' };
  },
  async deskPickWatchDirs() {
    return { ok: false, canceled: true, items: [], totalSize: 0, watchDirs: [], autoCollect: false, deskDir: '' } as never;
  },
  async deskRemoveWatchDir() {
    return { ok: true, items: [], totalSize: 0, watchDirs: [], autoCollect: false, deskDir: '' };
  },
  async deskSetAutoCollect() {
    return { ok: true, items: [], totalSize: 0, watchDirs: [], autoCollect: false, deskDir: '' };
  },
  async deskPlaceToProject() {
    return { ok: false, error: '仅桌面版支持' };
  },
  async deskOpenItem() {
    return { ok: false, error: '仅桌面版支持' };
  },
  async deskShowItem() {
    return { ok: false };
  },
  onDeskChanged() {
    return () => {};
  },
};

export const desktop: DesktopBridge =
  (typeof window !== 'undefined' && window.desktop) || webFallback;

export const isElectron = desktop.isElectron;
export type { AppInfo, PickedFile };
