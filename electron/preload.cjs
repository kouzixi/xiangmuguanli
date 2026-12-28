// 预加载脚本：只暴露受控的桌面能力给渲染进程。
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isElectron: true,
  appInfo: () => ipcRenderer.invoke('app:info'),
  getSqlWasm: () => ipcRenderer.invoke('app:wasm'),
  dbRead: () => ipcRenderer.invoke('db:read'),
  dbWrite: (bytes) => ipcRenderer.invoke('db:write', bytes),
  dbExport: (bytes) => ipcRenderer.invoke('db:export', bytes),
  dbImport: () => ipcRenderer.invoke('db:import'),
  updateStatus: () => ipcRenderer.invoke('app:update-status'),
  checkForUpdates: (opts) => ipcRenderer.invoke('app:update-check', opts),
  installUpdate: () => ipcRenderer.invoke('app:update-install'),
  onUpdateStatus: (cb) => {
    const listener = (_e, status) => cb(status);
    ipcRenderer.on('update:status', listener);
    return () => ipcRenderer.removeListener('update:status', listener);
  },
  pickFiles: () => ipcRenderer.invoke('dialog:pickFiles'),
  pickFolders: () => ipcRenderer.invoke('dialog:pickFolders'),
  pickDirectory: () => ipcRenderer.invoke('dialog:pickDirectory'),
  statPaths: (paths) => ipcRenderer.invoke('fs:stat', paths),
  readFile: (p) => ipcRenderer.invoke('fs:read', p),
  openPath: (p) => ipcRenderer.invoke('shell:openPath', p),
  showItemInFolder: (p) => ipcRenderer.invoke('shell:showItemInFolder', p),
  openExternal: (url) => ipcRenderer.invoke('shell:openExternal', url),
  importLibraryFile: () => ipcRenderer.invoke('library:importFile'),
  openLibraryFile: (relPath) => ipcRenderer.invoke('library:openFile', relPath),
  showLibraryFile: (relPath) => ipcRenderer.invoke('library:showFile', relPath),
  extractText: (p) => ipcRenderer.invoke('fs:extractText', p),
  backupWrite: (dir, bytes) => ipcRenderer.invoke('backup:write', dir, bytes),
  backupList: (dir) => ipcRenderer.invoke('backup:list', dir),
  backupRead: (p) => ipcRenderer.invoke('backup:read', p),
  libraryDir: () => ipcRenderer.invoke('library:getDir'),
  chooseLibraryDir: () => ipcRenderer.invoke('library:chooseDir'),
  // ---- 附近同事 ----
  getPathForFile: (file) => {
    try {
      return webUtils.getPathForFile(file);
    } catch {
      return '';
    }
  },
  nearbyState: () => ipcRenderer.invoke('nearby:state'),
  nearbyUpdateSettings: (patch) => ipcRenderer.invoke('nearby:update-settings', patch),
  nearbyPickReceiveDir: () => ipcRenderer.invoke('nearby:pick-receive-dir'),
  nearbyOpenReceiveDir: () => ipcRenderer.invoke('nearby:open-receive-dir'),
  nearbySend: (target, paths) => ipcRenderer.invoke('nearby:send', target, paths),
  nearbyCancel: (id) => ipcRenderer.invoke('nearby:cancel', id),
  nearbyShare: (paths) => ipcRenderer.invoke('nearby:share', paths),
  nearbyShareAdd: (paths) => ipcRenderer.invoke('nearby:share-add', paths),
  nearbyShareRemove: (index) => ipcRenderer.invoke('nearby:share-remove', index),
  nearbyStopShare: () => ipcRenderer.invoke('nearby:stop-share'),
  nearbyManualAdd: (ip, port) => ipcRenderer.invoke('nearby:manual-add', ip, port),
  nearbyRefresh: () => ipcRenderer.invoke('nearby:refresh'),
  nearbyCopyText: (text) => ipcRenderer.invoke('nearby:copy-text', text),
  onNearbyState: (cb) => {
    const listener = (_e, state) => cb(state);
    ipcRenderer.on('nearby:state', listener);
    return () => ipcRenderer.removeListener('nearby:state', listener);
  },
  onNearbyEvent: (cb) => {
    const listener = (_e, event) => cb(event);
    ipcRenderer.on('nearby:event', listener);
    return () => ipcRenderer.removeListener('nearby:event', listener);
  },
  // ---- 项目包（导出 / 导入） ----
  projectExport: (args) => ipcRenderer.invoke('project:export', args),
  projectPickSavePath: (defaultName) => ipcRenderer.invoke('project:pick-save-path', defaultName),
  projectImportRead: () => ipcRenderer.invoke('project:import-read'),
  projectImportCleanup: (dir) => ipcRenderer.invoke('project:import-cleanup', dir),
  projectImportPlaceFile: (srcAbs, destDir, newName) =>
    ipcRenderer.invoke('project:import-place-file', srcAbs, destDir, newName),
  // ---- 案头 ----
  deskList: () => ipcRenderer.invoke('desk:list'),
  deskAddFiles: () => ipcRenderer.invoke('desk:addFiles'),
  deskAddPaths: (paths) => ipcRenderer.invoke('desk:addPaths', paths),
  deskAutoDetectWatchDirs: (force) => ipcRenderer.invoke('desk:autoDetectWatchDirs', force),
  deskPhoneInfo: () => ipcRenderer.invoke('desk:phoneInfo'),
  deskRemove: (id) => ipcRenderer.invoke('desk:remove', id),
  deskClear: () => ipcRenderer.invoke('desk:clear'),
  deskSetNote: (id, note) => ipcRenderer.invoke('desk:setNote', id, note),
  deskPickWatchDirs: () => ipcRenderer.invoke('desk:pickWatchDirs'),
  deskRemoveWatchDir: (dir) => ipcRenderer.invoke('desk:removeWatchDir', dir),
  deskSetAutoCollect: (enabled) => ipcRenderer.invoke('desk:setAutoCollect', enabled),
  deskPlaceToProject: (args) => ipcRenderer.invoke('desk:placeToProject', args),
  deskOpenItem: (id) => ipcRenderer.invoke('desk:openItem', id),
  deskShowItem: (id) => ipcRenderer.invoke('desk:showItem', id),
  onDeskChanged: (cb) => {
    const listener = () => cb();
    ipcRenderer.on('desk:changed', listener);
    return () => ipcRenderer.removeListener('desk:changed', listener);
  },
  // ---- 同步服务端 / 请求代理 ----
  syncServerState: () => ipcRenderer.invoke('sync:server-state'),
  syncServerUpdate: (patch) => ipcRenderer.invoke('sync:server-update', patch),
  syncPickDataDir: () => ipcRenderer.invoke('sync:pick-data-dir'),
  syncPickStorageRoot: () => ipcRenderer.invoke('sync:pick-storage-root'),
  syncGenerateToken: () => ipcRenderer.invoke('sync:server-generate-token'),
  syncRequest: (opts) => ipcRenderer.invoke('sync:request', opts),
  syncUploadFile: (task) => ipcRenderer.invoke('sync:upload-file', task),
  syncDownloadFile: (task) => ipcRenderer.invoke('sync:download-file', task),
  onSyncFileEvent: (cb) => {
    const listener = (_e, ev) => cb(ev);
    ipcRenderer.on('sync:file-event', listener);
    return () => ipcRenderer.removeListener('sync:file-event', listener);
  },
});
