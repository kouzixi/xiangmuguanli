/// <reference types="vite/client" />
import type { NearbyState } from './types';

export interface PickedFile {
  path: string;
  name: string;
  is_dir: number;
  size: number;
  modified: number | null;
  exists: boolean;
}

export interface AppInfo {
  version: string;
  name: string;
  deviceName?: string;
  /** 冒烟测试模式（主进程 SMOKE_TEST=1） */
  smoke?: boolean;
  electron: string;
  chrome: string;
  node: string;
  platform: string;
  dataDir: string;
  libraryDir?: string;
  documentsDir?: string;
  dbPath: string;
  isDev: boolean;
}

export interface ExtractTextResult {
  ok: boolean;
  status: 'ok' | 'empty' | 'unsupported' | 'error' | 'too_large';
  text: string;
  message: string | null;
}

export interface BackupFileInfo {
  name: string;
  path: string;
  size: number;
  modified: number;
}

export interface UpdateStatus {
  state: 'idle' | 'dev' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'latest' | 'error';
  message: string;
  version?: string;
  percent?: number;
}

export interface ProjectPackageSkippedFile {
  rel: string;
  abs: string;
  size: number;
}

export interface ProjectPackageFileEntry {
  /** 包内相对路径，如 files/refs/<refId>/<filename> */
  rel: string;
  /** 本机绝对路径 */
  abs: string;
  refId?: string;
  itemId?: string;
}

export interface ProjectPackageManifest {
  format: 'xjjtproj';
  version: number;
  appName: string;
  appVersion?: string;
  projectName: string;
  projectCode?: string | null;
  ownerUnit?: string | null;
  exportedAt: string;
  exportedFrom?: string;
  counts: Record<string, number>;
  filesCount: number;
  filesBytes: number;
  missingFiles: Array<{ name: string; path: string }>;
  skippedBigFiles: ProjectPackageSkippedFile[];
}

export interface ProjectExportArgs {
  targetPath: string;
  manifest: ProjectPackageManifest;
  dataJson: string;
  files: ProjectPackageFileEntry[];
}

export interface ProjectExportResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  stats?: { files: number; bytes: number; skipped: ProjectPackageSkippedFile[] };
  error?: string;
}

export interface ProjectPickSaveResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  error?: string;
}

export interface ProjectStashFile {
  rel: string;
  name: string;
  size: number;
  extractTo?: string;
}

export interface ProjectImportReadResult {
  ok: boolean;
  canceled?: boolean;
  path?: string;
  manifest?: ProjectPackageManifest;
  dataJson?: string;
  files?: ProjectStashFile[];
  stashDir?: string;
  error?: string;
}

export interface ProjectImportCleanupResult {
  ok: boolean;
  error?: string;
}

export interface ProjectImportPlaceResult {
  ok: boolean;
  path?: string;
  error?: string;
}

export interface DeskItem {
  id: string;
  name: string;
  relPath: string;
  absPath: string;
  size: number;
  source: string;
  sourceLabel: string;
  note: string;
  createdAt: string;
  updatedAt: string;
  exists: boolean;
}
export interface DeskDetectedDir {
  path: string;
  label: string;
  app: string;
}
export interface DeskPhoneInfo {
  ok: boolean;
  running: boolean;
  port: number;
  token: string;
  urls: string[];
  error?: string;
}
export interface DeskState {
  ok: boolean;
  items: DeskItem[];
  totalSize: number;
  watchDirs: string[];
  autoCollect: boolean;
  deskDir: string;
  added?: number;
  detected?: DeskDetectedDir[];
  error?: string;
}

export interface DesktopBridge {
  isElectron: boolean;
  appInfo(): Promise<AppInfo>;
  getSqlWasm(): Promise<Uint8Array | null>;
  dbRead(): Promise<Uint8Array | null>;
  dbWrite(bytes: Uint8Array): Promise<{ ok: boolean; path: string; error?: string }>;
  dbExport(bytes: Uint8Array): Promise<{ ok: boolean; canceled?: boolean; path?: string }>;
  dbImport(): Promise<{ ok: boolean; canceled?: boolean; path?: string; bytes?: Uint8Array; error?: string }>;
  updateStatus(): Promise<UpdateStatus>;
  checkForUpdates(opts?: { lanUrl?: string }): Promise<UpdateStatus>;
  installUpdate(): Promise<{ ok: boolean; error?: string }>;
  onUpdateStatus(cb: (status: UpdateStatus) => void): () => void;
  pickFiles(): Promise<PickedFile[]>;
  pickFolders(): Promise<PickedFile[]>;
  pickDirectory(): Promise<string | null>;
  statPaths(paths: string[]): Promise<PickedFile[]>;
  readFile(p: string): Promise<{ ok: boolean; bytes?: Uint8Array; size?: number; error?: string }>;
  openPath(p: string): Promise<{ ok: boolean; error: string | null }>;
  openExternal(url: string): Promise<{ ok: boolean; error: string | null }>;
  showItemInFolder(p: string): Promise<boolean>;
  /** 选择文件并复制到资料库文件夹；取消返回 null */
  importLibraryFile(): Promise<{ file_path: string; file_name: string; file_size: number; modified: number } | null>;
  openLibraryFile(relPath: string): Promise<{ ok: boolean; error: string | null }>;
  showLibraryFile(relPath: string): Promise<boolean>;
  /** 提取文件正文（全文检索索引） */
  extractText(p: string): Promise<ExtractTextResult>;
  /** 数据备份：写到指定文件夹 / 列出备份文件 / 读取备份文件 */
  backupWrite(dir: string, bytes: Uint8Array): Promise<{ ok: boolean; path?: string; error?: string }>;
  backupList(dir: string): Promise<BackupFileInfo[]>;
  backupRead(path: string): Promise<{ ok: boolean; bytes?: Uint8Array; error?: string }>;
  libraryDir(): Promise<string>;
  chooseLibraryDir(): Promise<{ ok: boolean; canceled?: boolean; dir?: string; copied?: number; error?: string }>;
  /** Electron 下从拖拽的 File 对象取真实路径 */
  getPathForFile(file: File): string;
  // ---- 附近同事 ----
  nearbyState(): Promise<NearbyState>;
  nearbyUpdateSettings(patch: Record<string, unknown>): Promise<NearbyState>;
  nearbyPickReceiveDir(): Promise<{ ok: boolean; canceled?: boolean; path?: string }>;
  nearbyOpenReceiveDir(): Promise<{ ok: boolean; error?: string | null }>;
  nearbySend(
    target: { deviceId: string } | { ip: string; port: number } | string,
    paths: string[],
  ): Promise<{ ok: boolean; transferId?: string; canceled?: boolean; error?: string }>;
  nearbyCancel(id: string): Promise<{ ok: boolean; error?: string }>;
  nearbyShare(paths: string[]): Promise<{ ok: boolean; error?: string }>;
  nearbyShareAdd(paths: string[]): Promise<{ ok: boolean; error?: string }>;
  nearbyShareRemove(index: number): Promise<{ ok: boolean; error?: string }>;
  nearbyStopShare(): Promise<{ ok: boolean }>;
  nearbyManualAdd(ip: string, port: number | string): Promise<{ ok: boolean; deviceId?: string; name?: string; error?: string }>;
  nearbyRefresh(): Promise<NearbyState>;
  nearbyCopyText(text: string): Promise<{ ok: boolean; error?: string }>;
  onNearbyState(cb: (state: NearbyState) => void): () => void;
  onNearbyEvent(cb: (event: NearbyEvent) => void): () => void;
  // ---- 同步服务端 / 请求代理 ----
  syncServerState(): Promise<SyncServerState>;
  syncServerUpdate(patch: Partial<{ enabled: boolean; port: number; token: string; dataDir: string; storageRoot: string }>): Promise<SyncServerState>;
  syncPickDataDir(): Promise<{ ok: boolean; canceled?: boolean; path?: string; state?: SyncServerState }>;
  syncPickStorageRoot(): Promise<{ ok: boolean; canceled?: boolean; path?: string; state?: SyncServerState }>;
  syncGenerateToken(): Promise<SyncServerState>;
  syncRequest(opts: {
    url: string;
    method?: string;
    path?: string;
    token?: string;
    body?: unknown;
    headers?: Record<string, string>;
    timeoutMs?: number;
  }): Promise<{ ok: boolean; status?: number; data?: unknown; error?: string }>;
  syncUploadFile(task: {
    taskId: string;
    serverUrl: string;
    token: string;
    kind: 'materials' | 'library';
    sourcePath?: string;
    libraryRel?: string;
    name: string;
    relDir?: string;
  }): Promise<{ ok: boolean; storageRel?: string; sha256?: string; size?: number; existed?: boolean; error?: string }>;
  syncDownloadFile(task: {
    taskId: string;
    serverUrl: string;
    token: string;
    storageRel: string;
    sha256?: string | null;
    name: string;
  }): Promise<{ ok: boolean; path?: string; cached?: boolean; error?: string }>;
  onSyncFileEvent(cb: (ev: SyncFileEvent) => void): () => void;
  // ---- 项目包（导出 / 导入） ----
  projectExport(args: ProjectExportArgs): Promise<ProjectExportResult>;
  projectPickSavePath(defaultName: string): Promise<ProjectPickSaveResult>;
  projectImportRead(): Promise<ProjectImportReadResult>;
  projectImportCleanup(dir: string): Promise<ProjectImportCleanupResult>;
  projectImportPlaceFile(srcAbs: string, destDir: string, newName: string): Promise<ProjectImportPlaceResult>;
  // ---- 案头 ----
  deskList(): Promise<DeskState>;
  deskAddFiles(): Promise<DeskState>;
  deskAddPaths(paths: string[]): Promise<DeskState>;
  deskAutoDetectWatchDirs(force?: boolean): Promise<DeskState>;
  deskPhoneInfo(): Promise<DeskPhoneInfo>;
  deskRemove(id: string): Promise<DeskState>;
  deskClear(): Promise<DeskState>;
  deskSetNote(id: string, note: string): Promise<DeskState>;
  deskPickWatchDirs(): Promise<DeskState>;
  deskRemoveWatchDir(dir: string): Promise<DeskState>;
  deskSetAutoCollect(enabled: boolean): Promise<DeskState>;
  deskPlaceToProject(args: { id: string; projectName: string }): Promise<{ ok: boolean; path?: string; name?: string; error?: string }>;
  deskOpenItem(id: string): Promise<{ ok: boolean; error?: string }>;
  deskShowItem(id: string): Promise<{ ok: boolean }>;
  onDeskChanged(cb: () => void): () => void;
}

export interface SyncFileEvent {
  taskId: string;
  kind: 'materials' | 'library' | 'download';
  name: string;
  direction: 'upload' | 'download';
  phase: 'hashing' | 'uploading' | 'downloading' | 'exists' | 'done' | 'failed';
  loaded?: number;
  total?: number;
  speed?: number;
  error?: string;
  storageRel?: string;
}

export interface SyncServerState {
  enabled: boolean;
  running: boolean;
  port: number;
  configuredPort: number;
  token: string;
  connectCode: string;
  dataDir: string;
  dataFile: string;
  changeCount: number;
  seq: number;
  error: string | null;
  urls: string[];
  storageRoot: string;
  storageReady: boolean;
  updatesDir: string;
}

export interface NearbyEvent {
  type: string;
  item?: Record<string, unknown>;
  id?: string;
  status?: string;
  error?: string;
  save_path?: string;
  finished_at?: string;
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}
