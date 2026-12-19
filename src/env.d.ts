/// <reference types="vite/client" />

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

export interface DesktopBridge {
  isElectron: boolean;
  appInfo(): Promise<AppInfo>;
  getSqlWasm(): Promise<Uint8Array | null>;
  dbRead(): Promise<Uint8Array | null>;
  dbWrite(bytes: Uint8Array): Promise<{ ok: boolean; path: string; error?: string }>;
  dbExport(bytes: Uint8Array): Promise<{ ok: boolean; canceled?: boolean; path?: string }>;
  dbImport(): Promise<{ ok: boolean; canceled?: boolean; path?: string; bytes?: Uint8Array; error?: string }>;
  updateStatus(): Promise<UpdateStatus>;
  checkForUpdates(): Promise<UpdateStatus>;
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
}

declare global {
  interface Window {
    desktop?: DesktopBridge;
  }
}
