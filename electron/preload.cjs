// 预加载脚本：只暴露受控的桌面能力给渲染进程。
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktop', {
  isElectron: true,
  appInfo: () => ipcRenderer.invoke('app:info'),
  getSqlWasm: () => ipcRenderer.invoke('app:wasm'),
  dbRead: () => ipcRenderer.invoke('db:read'),
  dbWrite: (bytes) => ipcRenderer.invoke('db:write', bytes),
  dbExport: (bytes) => ipcRenderer.invoke('db:export', bytes),
  dbImport: () => ipcRenderer.invoke('db:import'),
  updateStatus: () => ipcRenderer.invoke('app:update-status'),
  checkForUpdates: () => ipcRenderer.invoke('app:update-check'),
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
});
