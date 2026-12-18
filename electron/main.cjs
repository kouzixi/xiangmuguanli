// Electron 主进程：窗口 + 本地文件能力（数据库读写、选择文件、打开/定位文件）。
// 渲染进程（React）通过 preload 暴露的 window.desktop 调用这些能力。
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const crypto = require('node:crypto');

let mainWindow = null;
let updateState = { state: 'idle', message: '' };

function sendUpdate(payload) {
  updateState = payload;
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('update:status', payload);
  } catch {
    /* ignore */
  }
}

function setupUpdater() {
  if (!app.isPackaged) return;
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('checking-for-update', () => sendUpdate({ state: 'checking', message: '正在检查更新…' }));
  autoUpdater.on('update-available', (info) =>
    sendUpdate({ state: 'available', version: info.version, message: `发现新版本 v${info.version}，正在下载…` }),
  );
  autoUpdater.on('download-progress', (p) =>
    sendUpdate({ state: 'downloading', percent: p.percent, message: `正在下载更新 ${Math.round(p.percent)}%` }),
  );
  autoUpdater.on('update-not-available', () => sendUpdate({ state: 'latest', message: '当前已是最新版本' }));
  autoUpdater.on('update-downloaded', (info) =>
    sendUpdate({ state: 'downloaded', version: info.version, message: `新版本 v${info.version} 已下载，点击「重启安装」完成更新` }),
  );
  autoUpdater.on('error', (err) =>
    sendUpdate({ state: 'error', message: '检查更新失败：' + (err && err.message ? err.message : String(err)) }),
  );
}

const isDev = !!process.env.VITE_DEV_SERVER_URL;

function dataDir() {
  return path.join(app.getPath('userData'), 'data');
}

function dbPath() {
  return path.join(dataDir(), 'projectkeeper.sqlite');
}

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function libraryDir() {
  return path.join(app.getPath('userData'), 'library');
}

function statOne(p) {
  try {
    const st = fs.statSync(p);
    return {
      path: p,
      name: path.basename(p),
      is_dir: st.isDirectory() ? 1 : 0,
      size: st.isDirectory() ? 0 : st.size,
      modified: Math.round(st.mtimeMs),
      exists: true,
    };
  } catch {
    return {
      path: p,
      name: path.basename(p),
      is_dir: 0,
      size: 0,
      modified: null,
      exists: false,
    };
  }
}

function findWasm() {
  const candidates = [
    path.join(app.getAppPath(), 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
    path.join(__dirname, '..', 'node_modules', 'sql.js', 'dist', 'sql-wasm.wasm'),
  ];
  const assetsDir = path.join(app.getAppPath(), 'dist', 'assets');
  try {
    const files = fs.readdirSync(assetsDir);
    const f = files.find((x) => /^sql-wasm.*\.wasm$/.test(x));
    if (f) candidates.unshift(path.join(assetsDir, f));
  } catch {
    /* ignore */
  }
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {
      /* ignore */
    }
  }
  return null;
}

function registerIpc() {
  ipcMain.handle('app:update-status', () => updateState);
  ipcMain.handle('app:update-check', async () => {
    if (!app.isPackaged) {
      updateState = { state: 'dev', message: '开发模式不检查更新（打包安装后生效）' };
      return updateState;
    }
    try {
      await autoUpdater.checkForUpdates();
      return updateState;
    } catch (e) {
      updateState = { state: 'error', message: '检查更新失败：' + (e && e.message ? e.message : String(e)) };
      return updateState;
    }
  });
  ipcMain.handle('app:update-install', () => {
    if (app.isPackaged) {
      try {
        autoUpdater.quitAndInstall();
        return { ok: true };
      } catch (e) {
        return { ok: false, error: String(e) };
      }
    }
    return { ok: false, error: '开发模式不支持安装更新' };
  });

  ipcMain.handle('app:info', () => ({
    version: app.getVersion(),
    name: app.getName(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    dataDir: dataDir(),
    libraryDir: libraryDir(),
    dbPath: dbPath(),
    isDev,
  }));

  ipcMain.handle('app:wasm', () => {
    const p = findWasm();
    if (!p) return null;
    return new Uint8Array(fs.readFileSync(p));
  });

  ipcMain.handle('db:read', () => {
    try {
      if (fs.existsSync(dbPath())) return new Uint8Array(fs.readFileSync(dbPath()));
    } catch (e) {
      console.error('[main] db:read failed', e);
    }
    return null;
  });

  ipcMain.handle('db:write', (_e, bytes) => {
    try {
      ensureDir(dataDir());
      const tmp = dbPath() + '.tmp';
      fs.writeFileSync(tmp, Buffer.from(bytes));
      fs.renameSync(tmp, dbPath());
      return { ok: true, path: dbPath() };
    } catch (e) {
      console.error('[main] db:write failed', e);
      return { ok: false, path: dbPath(), error: String(e) };
    }
  });

  ipcMain.handle('db:export', async (_e, bytes) => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const r = await dialog.showSaveDialog(win, {
      title: '导出数据库备份',
      defaultPath: path.join(app.getPath('documents'), `projectkeeper-backup-${stamp}.sqlite`),
      filters: [{ name: 'SQLite 数据库', extensions: ['sqlite'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    fs.writeFileSync(r.filePath, Buffer.from(bytes));
    return { ok: true, path: r.filePath };
  });

  ipcMain.handle('db:import', async () => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const r = await dialog.showOpenDialog(win, {
      title: '导入数据库备份',
      properties: ['openFile'],
      filters: [{ name: 'SQLite 数据库', extensions: ['sqlite', 'db'] }],
    });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const p = r.filePaths[0];
    try {
      const bytes = fs.readFileSync(p);
      return { ok: true, path: p, bytes: new Uint8Array(bytes) };
    } catch (e) {
      return { ok: false, path: p, error: String(e) };
    }
  });

  ipcMain.handle('dialog:pickFiles', async () => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const r = await dialog.showOpenDialog(win, {
      title: '选择要引用的文件',
      properties: ['openFile', 'multiSelections'],
    });
    if (r.canceled) return [];
    return r.filePaths.map(statOne);
  });

  ipcMain.handle('dialog:pickFolders', async () => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const r = await dialog.showOpenDialog(win, {
      title: '选择要引用的文件夹',
      properties: ['openDirectory', 'multiSelections'],
    });
    if (r.canceled) return [];
    return r.filePaths.map(statOne);
  });

  ipcMain.handle('fs:read', (_e, p) => {
    try {
      const st = fs.statSync(p);
      if (!st.isFile()) return { ok: false, error: '不是文件' };
      const MAX = 80 * 1024 * 1024;
      if (st.size > MAX) return { ok: false, error: `文件过大（${Math.round(st.size / 1024 / 1024)} MB），超过 80 MB 预览限制` };
      const bytes = fs.readFileSync(p);
      return { ok: true, bytes: new Uint8Array(bytes), size: st.size };
    } catch (e) {
      return { ok: false, error: '读取失败：' + (e && e.message ? e.message : String(e)) };
    }
  });

  ipcMain.handle('fs:stat', (_e, paths) => {
    return (paths || []).map(statOne);
  });

  ipcMain.handle('shell:openPath', async (_e, p) => {
    const err = await shell.openPath(p);
    return { ok: !err, error: err || null };
  });

  ipcMain.handle('shell:openExternal', async (_e, url) => {
    try {
      const u = new URL(String(url));
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, error: '只支持 http / https 链接' };
      await shell.openExternal(u.toString());
      return { ok: true, error: null };
    } catch (e) {
      return { ok: false, error: '链接格式不正确' };
    }
  });

  ipcMain.handle('shell:showItemInFolder', (_e, p) => {
    shell.showItemInFolder(p);
    return true;
  });

  // ---------- 资料库文件（复制到应用数据目录 library/ 下） ----------
  ipcMain.handle('library:importFile', async () => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const r = await dialog.showOpenDialog(win, {
      title: '选择要导入资料库的文件',
      properties: ['openFile'],
    });
    if (r.canceled || !r.filePaths.length) return null;
    const src = r.filePaths[0];
    const st = fs.statSync(src);
    const orig = path.basename(src);
    const safe = orig.replace(/[\\/:*?"<>|]/g, '_');
    const stored = `${crypto.randomUUID()}-${safe}`;
    ensureDir(libraryDir());
    fs.copyFileSync(src, path.join(libraryDir(), stored));
    return {
      file_path: stored,
      file_name: orig,
      file_size: st.size,
      modified: Math.round(st.mtimeMs),
    };
  });

  ipcMain.handle('library:openFile', async (_e, relPath) => {
    const p = path.join(libraryDir(), relPath);
    if (!fs.existsSync(p)) return { ok: false, error: '资料库文件不存在（可能已被移动或删除）' };
    const err = await shell.openPath(p);
    return { ok: !err, error: err || null };
  });

  ipcMain.handle('library:showFile', (_e, relPath) => {
    const p = path.join(libraryDir(), relPath);
    shell.showItemInFolder(p);
    return true;
  });

  ipcMain.handle('dialog:pickDirectory', async () => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const r = await dialog.showOpenDialog(win, {
      title: '选择文件夹',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled) return null;
    return r.filePaths[0];
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    title: '厦金大桥项目管理',
    icon: (() => {
      const p = path.join(__dirname, '..', 'build', 'icon.ico');
      return fs.existsSync(p) ? p : undefined;
    })(),
    backgroundColor: '#f5f7fb',
    show: false,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  });

  mainWindow.once('ready-to-show', () => mainWindow.show());

  // 开发期把渲染进程的错误转发到终端，便于排查
  mainWindow.webContents.on('console-message', (...args) => {
    const [, level, message, line, sourceId] = args;
    if (typeof message === 'string') {
      if (String(level) === 'error' || String(level) === 'warning' || String(level) === '3' || String(level) === '2') {
        console.log(`[renderer:${level}] ${message} (${sourceId || ''}:${line || ''})`);
      }
    } else if (level && typeof level === 'object') {
      console.log(`[renderer:${level.level}] ${level.message} (${level.sourceId || ''}:${level.lineNumber || ''})`);
    }
  });

  mainWindow.webContents.on('did-finish-load', () => {
    if (!app.isPackaged && process.env.SMOKE_TEST !== '1') {
      // 开发模式早检查也只会返回开发模式提示，不主动弹窗
    }
    if (app.isPackaged && process.env.SMOKE_TEST !== '1') {
      setTimeout(() => {
        autoUpdater.checkForUpdates().catch((e) => sendUpdate({ state: 'error', message: String(e) }));
      }, 5000);
    }
    if (process.env.SMOKE_TEST === '1') {
      const out = (...a) => {
        const line = a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ');
        console.log(line);
        if (process.env.SMOKE_OUT) {
          try {
            fs.appendFileSync(process.env.SMOKE_OUT, line + '\n');
          } catch {
            /* ignore */
          }
        }
      };
      const wait = (ms) => new Promise((r) => setTimeout(r, ms));
      const snap = async (label) => {
        try {
          const result = await mainWindow.webContents.executeJavaScript(
            `JSON.stringify({ text: document.body.innerText.slice(0, 400), errors: window.__errors || [], nodes: document.querySelectorAll('.cv-node').length, rows: document.querySelectorAll('.ant-table-row').length })`,
          );
          out(`[smoke:${label}]`, result);
        } catch (e) {
          out(`[smoke:${label}:error]`, String(e));
        }
      };
      setTimeout(async () => {
        await snap('start');
        const hashes = (process.env.SMOKE_HASHES || '').split(',').filter(Boolean);
        for (const h of hashes) {
          await mainWindow.webContents.executeJavaScript(`location.hash = ${JSON.stringify(h)}`);
          await wait(Number(process.env.SMOKE_STEP || 1600));
          await snap(h);
        }
        const stepsFile = process.env.SMOKE_STEPS;
        if (stepsFile) {
          const steps = require(path.resolve(stepsFile));
          for (const s of steps) {
            try {
              const r = await mainWindow.webContents.executeJavaScript(s.code);
              out(`[smoke:${s.label}]`, typeof r === 'string' ? r : JSON.stringify(r));
            } catch (e) {
              out(`[smoke:${s.label}:error]`, String(e));
            }
            await wait(s.wait || 700);
          }
        }
        app.quit();
      }, Number(process.env.SMOKE_DELAY || 4000));
    }
  });

  if (isDev) {
    mainWindow.loadURL(process.env.VITE_DEV_SERVER_URL);
    if (process.env.OPEN_DEVTOOLS === '1') {
      mainWindow.webContents.openDevTools({ mode: 'detach' });
    }
  } else {
    mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// 单实例锁
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  // 兼容旧版数据目录：从「项目管家」迁移到新品牌目录（仅首次）
  try {
    const legacy = path.join(app.getPath('appData'), '项目管家');
    const current = app.getPath('userData');
    if (legacy !== current && fs.existsSync(legacy) && !fs.existsSync(current)) {
      fs.cpSync(legacy, current, { recursive: true });
    }
  } catch (e) {
    console.error('[main] userData migrate failed', e);
  }

  app.setAppUserModelId('com.xjjt.projectmanager');

  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    registerIpc();
    setupUpdater();
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
