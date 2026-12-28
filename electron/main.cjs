// Electron 主进程：窗口 + 本地文件能力（数据库读写、选择文件、打开/定位文件）。
// 渲染进程（React）通过 preload 暴露的 window.desktop 调用这些能力。
const { app, BrowserWindow, ipcMain, dialog, shell, Menu } = require('electron');
const { autoUpdater } = require('electron-updater');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const fflate = require('fflate');
const nearby = require('./nearby.cjs');
const sync = require('./sync.cjs');

let mainWindow = null;
let updateState = { state: 'idle', message: '' };

// 冒烟测试可用单独的 userData 目录，避免污染真实用户数据
if (process.env.SMOKE_TEST === '1') {
  try {
    // 强制隔离：即使没有指定 SMOKE_USERDATA，也绝不允许跑在真实用户数据上
    const dir =
      process.env.SMOKE_USERDATA ||
      path.join(os.tmpdir(), 'xjjt-smoke-' + process.pid + '-' + Date.now());
    fs.mkdirSync(dir, { recursive: true });
    app.setPath('userData', dir);
  } catch (e) {
    console.error('[main] set smoke userData failed', e);
  }
}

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
  const cfg = readUserSettings();
  if (cfg && typeof cfg.libraryDir === 'string' && cfg.libraryDir.trim()) return cfg.libraryDir;
  return path.join(app.getPath('userData'), 'library');
}

function userSettingsFile() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function readUserSettings() {
  try {
    return JSON.parse(fs.readFileSync(userSettingsFile(), 'utf8')) || {};
  } catch {
    return {};
  }
}

function writeUserSettings(obj) {
  try {
    ensureDir(app.getPath('userData'));
    fs.writeFileSync(userSettingsFile(), JSON.stringify(obj, null, 2), 'utf8');
  } catch (e) {
    console.error('[main] write settings failed', e);
  }
}

// ------------------------------------------------------------------
// 文件正文提取（全文检索索引）：纯 Node 内置模块实现（zlib / fs），不增加外部依赖
// 支持：文本类 / DXF / PDF / DOCX / XLSX / PPTX
// ------------------------------------------------------------------

const TEXT_EXTS = new Set([
  '.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.xml', '.yaml', '.yml', '.log', '.ini', '.cfg',
  '.conf', '.sql', '.html', '.htm', '.css', '.js', '.jsx', '.ts', '.tsx', '.mjs', '.cjs', '.py', '.java',
  '.c', '.cpp', '.h', '.hpp', '.cs', '.go', '.rs', '.rb', '.php', '.sh', '.bat', '.ps1', '.vue', '.svelte',
]);
const MAX_INDEX_FILE_BYTES = 40 * 1024 * 1024;
const MAX_TEXT_CHARS = 150000;

function decodeTextBuffer(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.slice(3).toString('utf8');
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.slice(2).toString('utf16le');
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    /* 不是合法 UTF-8，按 GB18030 尝试 */
  }
  try {
    return new TextDecoder('gb18030').decode(buf);
  } catch {
    return buf.toString('utf8');
  }
}

function decodeEntities(s) {
  return s
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_m, d) => String.fromCharCode(parseInt(d, 10)))
    .replace(/&amp;/g, '&');
}

function stripWordXml(xml) {
  return decodeEntities(
    xml
      .replace(/<w:tab\b[^>]*\/>/g, '\t')
      .replace(/<w:br\b[^>]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, ''),
  )
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n');
}

function parseZip(buf) {
  if (buf.length < 22) return null;
  let eocd = -1;
  const scanStart = Math.max(0, buf.length - 66000);
  for (let i = buf.length - 22; i >= scanStart; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) return null;
  const count = buf.readUInt16LE(eocd + 10);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const entries = [];
  let p = cdOffset;
  for (let i = 0; i < count && p + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const cmtLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.slice(p + 46, p + 46 + nameLen).toString('utf8');
    entries.push({ name, method, compSize, localOffset });
    p += 46 + nameLen + extraLen + cmtLen;
  }
  return entries;
}

function readZipEntry(buf, entries, name) {
  const e = entries.find((x) => x.name === name);
  if (!e) return null;
  const lo = e.localOffset;
  if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) return null;
  const nameLen = buf.readUInt16LE(lo + 26);
  const extraLen = buf.readUInt16LE(lo + 28);
  const start = lo + 30 + nameLen + extraLen;
  const data = buf.slice(start, Math.min(buf.length, start + e.compSize));
  if (e.method === 0) return data;
  if (e.method === 8) {
    try {
      return zlib.inflateRawSync(data);
    } catch {
      return null;
    }
  }
  return null;
}

function extractDocxText(buf) {
  const entries = parseZip(buf);
  if (!entries) return '';
  const parts = [];
  for (const e of entries) {
    if (/^word\/(document|footnotes|endnotes|header\d*|footer\d*)\.xml$/.test(e.name)) {
      const b = readZipEntry(buf, entries, e.name);
      if (b) parts.push(stripWordXml(b.toString('utf8')));
    }
  }
  return parts.join('\n');
}

function extractXlsxText(buf) {
  const entries = parseZip(buf);
  if (!entries) return '';
  const shared = [];
  const ss = readZipEntry(buf, entries, 'xl/sharedStrings.xml');
  if (ss) {
    const xml = ss.toString('utf8');
    const siRe = /<si[^>]*>([\s\S]*?)<\/si>/g;
    let m;
    while ((m = siRe.exec(xml))) {
      const texts = [];
      const tRe = /<t[^>]*>([\s\S]*?)<\/t>/g;
      let tm;
      while ((tm = tRe.exec(m[1]))) texts.push(decodeEntities(tm[1]));
      shared.push(texts.join(''));
    }
  }
  const sheetNames = entries
    .map((e) => e.name)
    .filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n))
    .sort();
  const rowsOut = [];
  for (const sn of sheetNames) {
    const b = readZipEntry(buf, entries, sn);
    if (!b) continue;
    const xml = b.toString('utf8');
    const rowRe = /<row[^>]*>([\s\S]*?)<\/row>/g;
    let rm;
    while ((rm = rowRe.exec(xml))) {
      const cells = [];
      const cRe = /<c([^>]*)>([\s\S]*?)<\/c>/g;
      let cm;
      while ((cm = cRe.exec(rm[1]))) {
        const attrs = cm[1];
        const inner = cm[2];
        const tMatch = /t="([^"]*)"/.exec(attrs);
        const t = tMatch ? tMatch[1] : '';
        let val = '';
        if (t === 'inlineStr') {
          const tm = /<t[^>]*>([\s\S]*?)<\/t>/.exec(inner);
          val = tm ? decodeEntities(tm[1]) : '';
        } else {
          const vm = /<v[^>]*>([\s\S]*?)<\/v>/.exec(inner);
          if (vm) {
            if (t === 's') {
              const idx = parseInt(vm[1], 10);
              val = shared[idx] ?? '';
            } else {
              val = decodeEntities(vm[1]);
            }
          } else {
            const tm = /<t[^>]*>([\s\S]*?)<\/t>/.exec(inner);
            if (tm) val = decodeEntities(tm[1]);
          }
        }
        cells.push(val);
      }
      rowsOut.push(cells.join('\t'));
    }
  }
  return rowsOut.join('\n');
}

function extractPptxText(buf) {
  const entries = parseZip(buf);
  if (!entries) return '';
  const names = entries
    .map((e) => e.name)
    .filter((n) => /^ppt\/(slides|notesSlides)\/.*\.xml$/.test(n))
    .sort();
  const out = [];
  for (const n of names) {
    const b = readZipEntry(buf, entries, n);
    if (!b) continue;
    const xml = b.toString('utf8');
    const texts = [];
    const re = /<a:t[^>]*>([\s\S]*?)<\/a:t>/g;
    let m;
    while ((m = re.exec(xml))) texts.push(decodeEntities(m[1]));
    out.push(texts.join(' '));
  }
  return out.join('\n');
}

function hexToUnicode(hex) {
  let h = String(hex || '').replace(/[^0-9A-Fa-f]/g, '');
  if (h.length % 2) h += '0';
  if (!h) return '';
  const b = Buffer.from(h, 'hex');
  let out = '';
  for (let i = 0; i + 1 < b.length; i += 2) out += String.fromCharCode(b.readUInt16BE(i));
  if (!out && b.length === 1) out = String.fromCharCode(b[0]);
  return out;
}

function hexToCode(hex) {
  const h = String(hex || '').replace(/[^0-9A-Fa-f]/g, '');
  return h ? parseInt(h, 16) : 0;
}

function decodePdfStringBytes(bin, cmap, flags) {
  const b = Buffer.from(bin, 'latin1');
  if (flags.hasTwo && b.length % 2 === 0) {
    let ok = true;
    let tmp = '';
    for (let i = 0; i + 1 < b.length; i += 2) {
      const code = (b[i] << 8) | b[i + 1];
      const ch = cmap.get('2:' + code);
      if (ch === undefined) {
        ok = false;
        break;
      }
      tmp += ch;
    }
    if (ok) return tmp;
  }
  if (flags.hasOne) {
    let out = '';
    for (let i = 0; i < b.length; i++) {
      const ch = cmap.get('1:' + b[i]);
      out += ch !== undefined ? ch : b[i] < 0x80 ? String.fromCharCode(b[i]) : '';
    }
    return out;
  }
  const hasHigh = b.some((x) => x >= 0x80);
  // 无 CMap 时的回退：BOM 开头或 ASCII 的 UTF-16BE → 按 UTF-16BE；否则先试 UTF-8，再退回 latin1
  if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
    let out = '';
    for (let i = 2; i + 1 < b.length; i += 2) out += String.fromCharCode((b[i] << 8) | b[i + 1]);
    return out;
  }
  if (!hasHigh && b.length % 2 === 0) {
    let evenZero = true;
    for (let i = 1; i < b.length; i += 2) {
      if (b[i] !== 0) {
        evenZero = false;
        break;
      }
    }
    if (evenZero && b.length > 0) {
      let out = '';
      for (let i = 0; i + 1 < b.length; i += 2) out += String.fromCharCode((b[i] << 8) | b[i + 1]);
      return out;
    }
  }
  if (hasHigh) {
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(b);
    } catch {
      /* 不是合法 UTF-8，退回 latin1 */
    }
  }
  return b.toString('latin1');
}

function extractPdfContentText(content, cmap, flags) {
  let out = '';
  const stack = [];
  let i = 0;
  const n = content.length;
  const append = (s) => {
    if (s) out += s;
  };
  const newline = () => {
    if (out && !/\n$/.test(out)) out += '\n';
  };
  const readLiteral = () => {
    i++;
    let depth = 1;
    let bytes = '';
    while (i < n && depth > 0) {
      const c = content[i];
      if (c === '\\') {
        i++;
        const e = content[i];
        if (e === 'n') { bytes += '\n'; i++; }
        else if (e === 'r') { bytes += '\r'; i++; }
        else if (e === 't') { bytes += '\t'; i++; }
        else if (e === 'b') { bytes += '\b'; i++; }
        else if (e === 'f') { bytes += '\f'; i++; }
        else if (e === '\r') { i++; if (content[i] === '\n') i++; }
        else if (e === '\n') { i++; }
        else if (e >= '0' && e <= '7') {
          let oct = '';
          for (let k = 0; k < 3 && content[i] >= '0' && content[i] <= '7'; k++) {
            oct += content[i];
            i++;
          }
          bytes += String.fromCharCode(parseInt(oct, 8) & 0xff);
        } else {
          bytes += e ?? '';
          i++;
        }
      } else if (c === '(') { depth++; bytes += c; i++; }
      else if (c === ')') {
        depth--;
        if (depth > 0) bytes += c;
        i++;
      } else {
        bytes += c;
        i++;
      }
    }
    return bytes;
  };
  const isDelim = (c) => /[\s/\[\]<>()%{}]/.test(c);
  while (i < n) {
    const ch = content[i];
    if (ch === '%') {
      while (i < n && content[i] !== '\n') i++;
      continue;
    }
    if (ch === ' ' || ch === '\n' || ch === '\r' || ch === '\t' || ch === '\f' || ch === '\0') { i++; continue; }
    if (ch === '(') { stack.push({ t: 'str', v: readLiteral() }); continue; }
    if (ch === '<') {
      if (content[i + 1] === '<') { stack.push({ t: 'op', v: '<<' }); i += 2; continue; }
      i++;
      let hex = '';
      while (i < n && content[i] !== '>') { hex += content[i]; i++; }
      i++;
      hex = hex.replace(/[^0-9A-Fa-f]/g, '');
      if (hex.length % 2) hex += '0';
      stack.push({ t: 'str', v: Buffer.from(hex, 'hex').toString('latin1') });
      continue;
    }
    if (ch === '>') { i += content[i + 1] === '>' ? 2 : 1; continue; }
    if (ch === '[') { stack.push({ t: 'arr', v: [] }); i++; continue; }
    if (ch === ']') {
      const items = [];
      while (stack.length && stack[stack.length - 1].t !== 'arr') items.unshift(stack.pop());
      if (stack.length) stack.pop();
      stack.push({ t: 'arrv', v: items });
      i++;
      continue;
    }
    if (ch === '/') {
      let j = i + 1;
      while (j < n && !isDelim(content[j])) j++;
      stack.push({ t: 'name', v: content.slice(i, j) });
      i = j;
      continue;
    }
    let j = i;
    while (j < n && !isDelim(content[j])) j++;
    if (j === i) { i++; continue; }
    const word = content.slice(i, j);
    i = j;
    if (/^[+-]?(\d+\.?\d*|\.\d+)$/.test(word)) {
      stack.push({ t: 'num', v: Number(word) });
      continue;
    }
    if (word === 'Tj' || word === "'" || word === '"') {
      let s = null;
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].t === 'str') { s = stack[k].v; break; }
        if (stack[k].t === 'op') break;
      }
      if (s != null) append(decodePdfStringBytes(s, cmap, flags));
      stack.length = 0;
    } else if (word === 'TJ') {
      let arr = null;
      for (let k = stack.length - 1; k >= 0; k--) {
        if (stack[k].t === 'arrv') { arr = stack[k].v; break; }
      }
      if (arr) {
        let s = '';
        for (const it of arr) {
          if (it.t === 'str') s += decodePdfStringBytes(it.v, cmap, flags);
          else if (it.t === 'num' && it.v < -180) s += ' ';
        }
        append(s);
      }
      stack.length = 0;
    } else if (word === 'Td' || word === 'TD' || word === 'T*' || word === 'ET') {
      newline();
      stack.length = 0;
    } else if (word === 'Tf' || word === 'Tm' || word === 'Tc' || word === 'Tw' || word === 'Tz' || word === 'TL' || word === 'Tr' || word === 'Ts' || word === 'BT') {
      stack.length = 0;
    } else if (word === 'cm' || word === 'rg' || word === 'RG' || word === 're' || word === 'm' || word === 'l' || word === 'f' || word === 'S' || word === 'w' || word === 'q' || word === 'Q' || word === 'gs' || word === 'Do' || word === 'BI' || word === 'ID' || word === 'EI') {
      stack.length = 0;
    } else {
      if (stack.length > 300) stack.length = 0;
    }
  }
  return out;
}

function extractPdfText(buf) {
  const latin = buf.toString('latin1');
  const streams = [];
  const re = /stream\r?\n/g;
  let m;
  while ((m = re.exec(latin))) {
    const start = m.index + m[0].length;
    const end = latin.indexOf('endstream', start);
    if (end < 0) break;
    let rawEnd = end;
    while (rawEnd > start && (buf[rawEnd - 1] === 10 || buf[rawEnd - 1] === 13)) rawEnd--;
    const objStart = latin.lastIndexOf('obj', m.index);
    const dictText = objStart >= 0 ? latin.slice(objStart, m.index) : latin.slice(Math.max(0, m.index - 300), m.index);
    const raw = buf.slice(start, rawEnd);
    let data = raw;
    if (/\/FlateDecode/.test(dictText)) {
      try {
        data = zlib.inflateSync(raw);
      } catch {
        try {
          data = zlib.inflateRawSync(raw);
        } catch {
          continue;
        }
      }
    }
    streams.push({ dict: dictText, data, isImage: /\/Subtype\s*\/Image/.test(dictText) });
    re.lastIndex = end;
  }

  // 1) 收集 ToUnicode CMap
  const cmap = new Map();
  for (const s of streams) {
    if (s.isImage) continue;
    const txt = s.data.toString('latin1');
    if (!txt.includes('beginbfchar') && !txt.includes('beginbfrange')) continue;
    const bfcharRe = /beginbfchar([\s\S]*?)endbfchar/g;
    let bm;
    while ((bm = bfcharRe.exec(txt))) {
      const pairRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let pm;
      while ((pm = pairRe.exec(bm[1]))) {
        const byteLen = Math.max(1, Math.ceil(pm[1].length / 2));
        cmap.set(`${byteLen}:${hexToCode(pm[1])}`, hexToUnicode(pm[2]));
      }
    }
    const bfrangeRe = /beginbfrange([\s\S]*?)endbfrange/g;
    while ((bm = bfrangeRe.exec(txt))) {
      const arrRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*\[([^\]]*)\]/g;
      let am;
      while ((am = arrRe.exec(bm[1]))) {
        const byteLen = Math.max(1, Math.ceil(am[1].length / 2));
        const start = hexToCode(am[1]);
        const targets = [...am[3].matchAll(/<([0-9A-Fa-f]+)>/g)].map((x) => x[1]);
        targets.forEach((t, idx) => cmap.set(`${byteLen}:${start + idx}`, hexToUnicode(t)));
      }
      const rangeRe = /<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>\s*<([0-9A-Fa-f]+)>/g;
      let rm;
      while ((rm = rangeRe.exec(bm[1]))) {
        const byteLen = Math.max(1, Math.ceil(rm[1].length / 2));
        const start = hexToCode(rm[1]);
        const endCode = hexToCode(rm[2]);
        const dstHex = rm[3];
        const dstStart = parseInt(dstHex.slice(-4), 16);
        const count = Math.min(endCode - start + 1, 65535);
        for (let k = 0; k < count; k++) {
          cmap.set(`${byteLen}:${start + k}`, String.fromCharCode(dstStart + k));
        }
      }
    }
  }
  const flags = {
    hasOne: [...cmap.keys()].some((k) => k.startsWith('1:')),
    hasTwo: [...cmap.keys()].some((k) => k.startsWith('2:')),
  };

  // 2) 解码内容流中的文字
  const parts = [];
  for (const s of streams) {
    if (s.isImage) continue;
    const txt = s.data.toString('latin1');
    if (txt.includes('beginbfchar') || txt.includes('beginbfrange')) continue;
    if (/\/Length1/.test(s.dict)) continue;
    if (!/(^|[\s\]])T[Jjdmf*]|BT\b/.test(txt)) continue;
    const t = extractPdfContentText(txt, cmap, flags);
    if (t && t.trim()) parts.push(t);
  }
  return parts.join('\n');
}

function extractDxfText(buf) {
  const s = decodeTextBuffer(buf);
  const lines = s.split(/\r?\n/);
  const out = [];
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = lines[i].trim();
    const val = lines[i + 1];
    if ((code === '1' || code === '3') && val && val.trim()) out.push(val.trim());
  }
  return out.join('\n');
}

function extractTextFromFile(p) {
  let st;
  try {
    st = fs.statSync(p);
  } catch {
    return { status: 'error', text: '', message: '文件不存在或无法读取' };
  }
  if (!st.isFile()) return { status: 'unsupported', text: '', message: '不是文件' };
  if (st.size > MAX_INDEX_FILE_BYTES) {
    return { status: 'too_large', text: '', message: `文件超过 ${Math.round(MAX_INDEX_FILE_BYTES / 1024 / 1024)} MB，未建立索引` };
  }
  const ext = path.extname(p).toLowerCase();
  if (ext === '.doc' || ext === '.xls' || ext === '.ppt') {
    return { status: 'unsupported', text: '', message: '旧版 Office 格式暂不支持建立全文索引，建议另存为 docx / xlsx / pptx' };
  }
  if (!TEXT_EXTS.has(ext) && !['.dxf', '.pdf', '.docx', '.xlsx', '.pptx'].includes(ext)) {
    return { status: 'unsupported', text: '', message: `不支持建立全文索引的格式（${ext || '无扩展名'}）` };
  }
  let buf;
  try {
    buf = fs.readFileSync(p);
  } catch (e) {
    return { status: 'error', text: '', message: '读取失败：' + (e && e.message ? e.message : String(e)) };
  }
  let text = '';
  try {
    if (TEXT_EXTS.has(ext)) text = decodeTextBuffer(buf);
    else if (ext === '.dxf') text = extractDxfText(buf);
    else if (ext === '.pdf') text = extractPdfText(buf);
    else if (ext === '.docx') text = extractDocxText(buf);
    else if (ext === '.xlsx') text = extractXlsxText(buf);
    else if (ext === '.pptx') text = extractPptxText(buf);
  } catch (e) {
    return { status: 'error', text: '', message: '解析失败：' + (e && e.message ? e.message : String(e)) };
  }
  text = text.replace(/\u0000/g, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  if (text.length > MAX_TEXT_CHARS) text = text.slice(0, MAX_TEXT_CHARS);
  if (!text.trim()) {
    return { status: 'empty', text: '', message: '没有提取到文字（可能是扫描件、图片型 PDF 或加密文件）' };
  }
  return { status: 'ok', text, message: null };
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

// 项目包内的相对路径安全校验：拒绝 .. / 盘符 / 以斜杠开头 / 反斜杠等
function safeZipRel(rel) {
  let s = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  if (!s) return '';
  if (/^[A-Za-z]:/.test(s)) return '';
  const parts = s.split('/').filter((p) => p.length > 0);
  if (!parts.length) return '';
  for (const part of parts) {
    if (part === '.' || part === '..') return '';
  }
  return parts.join('/');
}

function isInsideDir(target, dir) {
  try {
    const t = path.resolve(target);
    const d = path.resolve(dir);
    return t === d || t.startsWith(d + path.sep);
  } catch {
    return false;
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


// ============================================================
// 案头：统一收集中转临时文件（手动添加 / 自动收件 / 放进项目）
// ============================================================
let deskPollTimer = null;
const deskWatchSnapshots = new Map();

function deskDir() {
  return path.join(app.getPath('userData'), 'desk');
}
function deskFilesDir() {
  return path.join(deskDir(), 'files');
}
function deskMetaFile() {
  return path.join(deskDir(), 'desk.json');
}
function deskRead() {
  ensureDir(deskFilesDir());
  let raw = null;
  try {
    raw = JSON.parse(fs.readFileSync(deskMetaFile(), 'utf8'));
  } catch {
    raw = null;
  }
  const meta = raw && typeof raw === 'object' ? raw : {};
  meta.items = Array.isArray(meta.items) ? meta.items.filter((x) => x && x.id && x.name && x.relPath) : [];
  meta.watchDirs = Array.isArray(meta.watchDirs) ? meta.watchDirs.filter((x) => typeof x === 'string' && x.trim()) : [];
  meta.autoCollect = !!meta.autoCollect;
  if (!meta.uploadToken) {
    meta.uploadToken = crypto.randomBytes(12).toString('hex');
    try {
      ensureDir(deskDir());
      fs.writeFileSync(deskMetaFile(), JSON.stringify(meta, null, 2), 'utf8');
    } catch {
      /* ignore */
    }
  }
  return meta;
}
function deskSave(meta) {
  try {
    ensureDir(deskDir());
    fs.writeFileSync(deskMetaFile(), JSON.stringify(meta, null, 2), 'utf8');
  } catch (e) {
    console.error('[desk] save failed', e);
  }
}
function deskAbs(meta, item) {
  return path.join(deskDir(), String(item.relPath || '').split('/').join(path.sep));
}
function deskItemSize(abs) {
  try {
    const st = fs.statSync(abs);
    return st.isDirectory() ? 0 : st.size;
  } catch {
    return 0;
  }
}
function deskSafeName(name) {
  let out = String(name || '未命名').replace(/[\\/:*?"<>|]/g, '_').trim();
  out = out.replace(/^\.+$/, '_');
  if (!out) out = '未命名';
  // Windows 保留文件名
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(out)) out = '_' + out;
  return out.slice(0, 160) || '未命名';
}
function deskNotify() {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('desk:changed');
  } catch {
    /* ignore */
  }
}
function deskPublicState(meta) {
  const items = meta.items.map((it) => {
    const abs = deskAbs(meta, it);
    let exists = false;
    try {
      exists = fs.existsSync(abs);
    } catch {
      exists = false;
    }
    return { ...it, absPath: abs, size: exists ? deskItemSize(abs) : Number(it.size) || 0, exists };
  });
  const totalSize = items.reduce((n, it) => n + (it.exists ? it.size : 0), 0);
  return { ok: true, items, totalSize, watchDirs: meta.watchDirs, autoCollect: meta.autoCollect, deskDir: deskDir() };
}
function deskRemoveDirFor(item) {
  try {
    const dir = path.join(deskFilesDir(), String(item.id));
    if (fs.existsSync(dir)) fs.rmSync(dir, { recursive: true, force: true });
  } catch {
    /* ignore */
  }
}
function deskCopyInto(itemName, sourceAbs, source, sourceLabel) {
  const meta = deskRead();
  const id = crypto.randomUUID();
  const name = deskSafeName(itemName);
  const dir = path.join(deskFilesDir(), id);
  ensureDir(dir);
  const dest = path.join(dir, name);
  fs.copyFileSync(sourceAbs, dest);
  const st = fs.statSync(dest);
  const now = new Date().toISOString();
  meta.items.unshift({
    id,
    name,
    relPath: `files/${id}/${name}`,
    size: st.size,
    source,
    sourceLabel: sourceLabel || (source === 'auto' ? '自动收件' : '自己放的'),
    note: '',
    createdAt: now,
    updatedAt: now,
  });
  deskSave(meta);
  return meta.items[0];
}
function deskScanDir(root, depth = 2) {
  const out = new Map();
  const walk = (dir, rel, d) => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const ent of entries) {
      if (out.size >= 300) return;
      const full = path.join(dir, ent.name);
      const r = rel ? `${rel}/${ent.name}` : ent.name;
      if (ent.isDirectory()) {
        if (d > 0 && !ent.name.startsWith('.')) walk(full, r, d - 1);
      } else if (ent.isFile()) {
        const lower = ent.name.toLowerCase();
        if (lower.endsWith('.tmp') || lower.endsWith('.part') || lower.endsWith('.crdownload') || lower.endsWith('.download')) continue;
        try {
          const st = fs.statSync(full);
          out.set(r, { full, size: st.size, mtimeMs: st.mtimeMs });
        } catch {
          /* ignore */
        }
      }
    }
  };
  walk(root, '', depth);
  return out;
}
function deskPollWatch() {
  let meta;
  try {
    meta = deskRead();
  } catch {
    return;
  }
  if (!meta.autoCollect || !meta.watchDirs.length) return;
  for (const dir of meta.watchDirs) {
    if (!fs.existsSync(dir)) continue;
    const map = deskScanDir(dir, 2);
    const prev = deskWatchSnapshots.get(dir);
    if (!prev) {
      // 首次只记录基线，不把老文件全部吸进来
      deskWatchSnapshots.set(dir, map);
      continue;
    }
    let added = 0;
    const now = Date.now();
    for (const [rel, info] of map) {
      if (added >= 12) break;
      const old = prev.get(rel);
      if (old && old.size === info.size && old.mtimeMs === info.mtimeMs) continue;
      // 文件刚出现还在写入时先等一轮
      if (now - info.mtimeMs < 1200) continue;
      try {
        const base = path.basename(info.full);
        const label = `自动收 · ${path.basename(dir)}`;
        deskCopyInto(base, info.full, 'auto', label);
        prev.set(rel, info);
        added++;
      } catch (e) {
        console.error('[desk] auto collect failed', info.full, e);
      }
    }
    deskWatchSnapshots.set(dir, map);
    if (added) deskNotify();
  }
}
function deskStartWatch() {
  if (deskPollTimer) {
    clearInterval(deskPollTimer);
    deskPollTimer = null;
  }
  deskWatchSnapshots.clear();
  const meta = deskRead();
  if (!meta.autoCollect || !meta.watchDirs.length) return;
  for (const dir of meta.watchDirs) {
    try {
      if (fs.existsSync(dir)) deskWatchSnapshots.set(dir, deskScanDir(dir, 2));
    } catch {
      /* ignore */
    }
  }
  deskPollTimer = setInterval(() => {
    try {
      deskPollWatch();
    } catch (e) {
      console.error('[desk] poll failed', e);
    }
  }, 4000);
}


// ---------- 案头：自动识别微信 / QQ 收件文件夹 ----------
function deskDetectWechatQqDirs() {
  const found = [];
  const seen = new Set();
  const add = (p, label, appKind) => {
    try {
      const norm = path.resolve(p);
      if (seen.has(norm.toLowerCase())) return;
      if (!fs.existsSync(norm) || !fs.statSync(norm).isDirectory()) return;
      seen.add(norm.toLowerCase());
      found.push({ path: norm, label, app: appKind });
    } catch {
      /* ignore */
    }
  };
  const listSubdirs = (root) => {
    try {
      return fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => path.join(root, d.name));
    } catch {
      return [];
    }
  };
  const docBases = [];
  const pushBase = (p) => {
    try {
      if (p && fs.existsSync(p) && !docBases.includes(p)) docBases.push(p);
    } catch {
      /* ignore */
    }
  };
  pushBase(app.getPath('documents'));
  pushBase(path.join(os.homedir(), 'Documents'));
  pushBase(path.join(os.homedir(), '文档'));
  pushBase(path.join(os.homedir(), 'OneDrive', 'Documents'));
  pushBase(path.join(os.homedir(), 'OneDrive', '文档'));
  // 微信 3.x / 4.x、QQ 经典版与 NT 版默认目录
  for (const base of docBases) {
    for (const dir of listSubdirs(path.join(base, 'WeChat Files'))) {
      add(path.join(dir, 'FileStorage', 'File'), '微信收件文件夹', 'wechat');
    }
    for (const dir of listSubdirs(path.join(base, 'xwechat_files'))) {
      add(path.join(dir, 'msg', 'file'), '微信收件文件夹', 'wechat');
    }
    for (const dir of listSubdirs(path.join(base, 'Tencent Files'))) {
      add(path.join(dir, 'FileRecv'), 'QQ 收件文件夹', 'qq');
    }
  }
  // 有些微信/QQ 会把存储位置改到其他盘根目录，扫一下常见位置
  for (let i = 68; i <= 90; i++) {
    const drive = String.fromCharCode(i) + ':\\';
    try {
      if (!fs.existsSync(drive)) continue;
    } catch {
      continue;
    }
    for (const folder of ['WeChat Files', 'xwechat_files', 'Tencent Files']) {
      const root = path.join(drive, folder);
      if (!fs.existsSync(root)) continue;
      if (folder === 'Tencent Files') {
        for (const dir of listSubdirs(root)) add(path.join(dir, 'FileRecv'), 'QQ 收件文件夹', 'qq');
      } else if (folder === 'WeChat Files') {
        for (const dir of listSubdirs(root)) add(path.join(dir, 'FileStorage', 'File'), '微信收件文件夹', 'wechat');
      } else {
        for (const dir of listSubdirs(root)) add(path.join(dir, 'msg', 'file'), '微信收件文件夹', 'wechat');
      }
    }
  }
  return found;
}

// ---------- 案头：手机扫码上传（局域网 HTTP，无需装 App） ----------
let deskUploadServer = null;
let deskUploadPort = 0;
const DESK_UPLOAD_PORT = 47822;
const DESK_UPLOAD_MAX = 2 * 1024 * 1024 * 1024;

function deskLanIps() {
  const out = [];
  try {
    const nics = os.networkInterfaces();
    for (const key of Object.keys(nics)) {
      for (const ni of nics[key] || []) {
        if (ni && ni.family === 'IPv4' && !ni.internal) out.push(ni.address);
      }
    }
  } catch {
    /* ignore */
  }
  return out;
}
function deskPhoneInfo(meta) {
  const ips = deskLanIps();
  const token = meta.uploadToken;
  const urls = ips.map((ip) => `http://${ip}:${deskUploadPort || DESK_UPLOAD_PORT}/u/${token}`);
  return { ok: true, running: !!deskUploadServer, port: deskUploadPort || DESK_UPLOAD_PORT, token, urls };
}
function deskUploadHtml(token) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>传到案头</title><style>
body{font-family:-apple-system,'Microsoft YaHei',sans-serif;background:#f5f7fb;margin:0;padding:24px;color:#0f172a}
.card{max-width:520px;margin:0 auto;background:#fff;border-radius:16px;padding:22px;box-shadow:0 10px 30px rgba(15,23,42,.08)}
h1{font-size:20px;margin:0 0 6px}.sub{color:#64748b;font-size:13px;margin-bottom:18px}
.pick{display:block;border:1.5px dashed #93c5fd;border-radius:12px;padding:28px 16px;text-align:center;background:#eff6ff;color:#2563eb;font-weight:600}
input[type=file]{display:none}.file{display:none}.btn{display:block;width:100%;margin-top:14px;padding:12px;border:0;border-radius:10px;background:#2563eb;color:#fff;font-size:15px;font-weight:600}
.btn:disabled{opacity:.5}.item{margin-top:10px;padding:10px 12px;border:1px solid #e2e8f0;border-radius:10px;font-size:13px}
.ok{color:#16a34a}.err{color:#dc2626}.muted{color:#64748b;font-size:12px}
</style></head><body><div class="card">
<h1>传到「${'厦金大桥测控中心'}」案头</h1>
<div class="sub">选照片或文件，直接传到电脑的案头里；手机和电脑要在同一个 WiFi 下。</div>
<label class="pick" for="f">点击选择照片 / 文件</label>
<input id="f" type="file" multiple>
<button class="btn" id="go" disabled>开始上传</button>
<div id="list"></div>
<div class="muted" style="margin-top:14px">上传完成后，文件会出现在电脑软件的「案头」里，可以在那里再放进项目。</div>
</div><script>
var token=${JSON.stringify(token)};
var input=document.getElementById('f'),go=document.getElementById('go'),list=document.getElementById('list');
input.onchange=function(){go.disabled=!input.files.length};
go.onclick=function(){
  var files=Array.prototype.slice.call(input.files); if(!files.length) return;
  go.disabled=true;
  var i=0;
  function next(){
    if(i>=files.length){go.textContent='全部上传完成';return;}
    var f=files[i++];
    var row=document.createElement('div');row.className='item';row.textContent=f.name+' · 上传中…';list.appendChild(row);
    fetch('/u/'+token+'/post?name='+encodeURIComponent(f.name),{method:'POST',body:f}).then(function(r){return r.json()}).then(function(d){
      if(d&&d.ok){row.innerHTML='<span class="ok">✓</span> '+f.name+' <span class="muted">'+((f.size/1048576).toFixed(1))+' MB</span>';}
      else{row.innerHTML='<span class="err">✗</span> '+f.name+'：'+((d&&d.error)||'上传失败')+'<br><span class="muted">若是同名文件可能已存在，可改名后再传</span>';}
      next();
    }).catch(function(e){row.innerHTML='<span class="err">✗</span> '+f.name+'：'+e;next();});
  }
  next();
};
</script></body></html>`;
}
function deskStartUploadServer() {
  if (deskUploadServer) return;
  const http = require('node:http');
  deskUploadServer = http.createServer((req, res) => {
    try {
      const u = new URL(req.url || '/', 'http://localhost');
      const token = deskRead().uploadToken;
      const m = u.pathname.match(/^\/u\/([a-f0-9]+)(\/post)?$/);
      if (!m || m[1] !== token) {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('链接已失效');
        return;
      }
      if (!m[2] && req.method === 'GET') {
        const html = Buffer.from(deskUploadHtml(token), 'utf8');
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': html.length });
        res.end(html);
        return;
      }
      if (m[2] && req.method === 'POST') {
        const name = deskSafeName(u.searchParams.get('name') || '未命名文件');
        const tmpDir = path.join(deskDir(), '.incoming');
        ensureDir(tmpDir);
        const tmpFile = path.join(tmpDir, crypto.randomUUID() + '.part');
        const out = fs.createWriteStream(tmpFile);
        let total = 0;
        let aborted = false;
        req.on('data', (c) => {
          total += c.length;
          if (total > DESK_UPLOAD_MAX) {
            aborted = true;
            req.destroy();
            out.destroy();
            try { fs.rmSync(tmpFile, { force: true }); } catch {}
            if (!res.headersSent) {
              res.writeHead(413, { 'Content-Type': 'application/json; charset=utf-8' });
              res.end(JSON.stringify({ ok: false, error: '文件超过 2GB' }));
            }
          }
        });
        req.pipe(out);
        out.on('finish', () => {
          if (aborted) return;
          try {
            const meta = deskRead();
            const id = crypto.randomUUID();
            const dir = path.join(deskFilesDir(), id);
            ensureDir(dir);
            const dest = path.join(dir, name);
            fs.copyFileSync(tmpFile, dest);
            const st = fs.statSync(dest);
            const now = new Date().toISOString();
            meta.items.unshift({ id, name, relPath: `files/${id}/${name}`, size: st.size, source: 'phone', sourceLabel: '手机传的', note: '', createdAt: now, updatedAt: now });
            deskSave(meta);
            try { fs.rmSync(tmpFile, { force: true }); } catch {}
            deskNotify();
            res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: true, id, name, size: st.size }));
          } catch (e) {
            try { fs.rmSync(tmpFile, { force: true }); } catch {}
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: String(e && e.message ? e.message : e) }));
          }
        });
        out.on('error', () => {
          try { fs.rmSync(tmpFile, { force: true }); } catch {}
          if (!res.headersSent) {
            res.writeHead(500, { 'Content-Type': 'application/json; charset=utf-8' });
            res.end(JSON.stringify({ ok: false, error: '写入失败' }));
          }
        });
        return;
      }
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('不支持');
    } catch (e) {
      try {
        res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('服务器错误');
      } catch {
        /* ignore */
      }
    }
  });
  deskUploadServer.on('error', (e) => {
    console.error('[desk] upload server error', e);
    deskUploadServer = null;
    deskUploadPort = 0;
  });
  deskUploadServer.listen(DESK_UPLOAD_PORT, '0.0.0.0', () => {
    deskUploadPort = DESK_UPLOAD_PORT;
  });
}

function registerIpc() {
  ipcMain.handle('app:update-status', () => updateState);
  ipcMain.handle('app:update-check', async (_e, opts) => {
    if (!app.isPackaged) {
      updateState = { state: 'dev', message: '开发模式不检查更新（打包安装后生效）' };
      return updateState;
    }
    try {
      // opts.lanUrl：从局域网同步服务端检查更新（服务端共享存储目录下 updates/latest.yml）
      if (opts && opts.lanUrl) {
        let base = String(opts.lanUrl).trim().replace(/\/+$/, '');
        if (!base) throw new Error('同步服务器地址为空');
        if (!/^https?:\/\//i.test(base)) base = 'http://' + base;
        autoUpdater.setFeedURL({ provider: 'generic', url: base + '/api/update' });
        updateState = { state: 'checking', message: '正在从局域网服务器检查更新…' };
        sendUpdate(updateState);
      } else {
        updateState = { state: 'checking', message: '正在检查更新…' };
        sendUpdate(updateState);
      }
      await autoUpdater.checkForUpdates();
      return updateState;
    } catch (e) {
      updateState = { state: 'error', message: '检查更新失败：' + (e && e.message ? e.message : String(e)) };
      sendUpdate(updateState);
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
    deviceName: os.hostname(),
    electron: process.versions.electron,
    chrome: process.versions.chrome,
    node: process.versions.node,
    platform: process.platform,
    dataDir: dataDir(),
    libraryDir: libraryDir(),
    documentsDir: app.getPath('documents'),
    dbPath: dbPath(),
    isDev,
    smoke: process.env.SMOKE_TEST === '1' && process.env.SMOKE_WELCOME !== '1',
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

  // ---------- 文件正文提取（全文检索索引） ----------
  ipcMain.handle('fs:extractText', async (_e, p) => {
    try {
      return { ok: true, ...extractTextFromFile(String(p)) };
    } catch (e) {
      return { ok: false, status: 'error', text: '', message: String(e) };
    }
  });

  // ---------- 数据备份（写到指定文件夹） ----------
  ipcMain.handle('backup:write', async (_e, dir, bytes) => {
    try {
      if (!dir) return { ok: false, error: '没有设置备份文件夹' };
      ensureDir(dir);
      const d = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
      let p = path.join(dir, `projectkeeper-backup-${stamp}.sqlite`);
      let n = 1;
      while (fs.existsSync(p)) {
        n++;
        p = path.join(dir, `projectkeeper-backup-${stamp}-${n}.sqlite`);
      }
      fs.writeFileSync(p, Buffer.from(bytes));
      return { ok: true, path: p };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });

  ipcMain.handle('backup:list', async (_e, dir) => {
    try {
      if (!dir || !fs.existsSync(dir)) return [];
      return fs
        .readdirSync(dir)
        .filter((f) => /^projectkeeper-backup-.*\.sqlite$/.test(f))
        .map((f) => {
          const p = path.join(dir, f);
          const st = fs.statSync(p);
          return { name: f, path: p, size: st.size, modified: Math.round(st.mtimeMs) };
        })
        .sort((a, b) => b.name.localeCompare(a.name));
    } catch {
      return [];
    }
  });

  ipcMain.handle('backup:read', async (_e, p) => {
    try {
      return { ok: true, bytes: new Uint8Array(fs.readFileSync(p)) };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });

  // ---------- 附件（资料库文件）存放位置 ----------
  ipcMain.handle('library:getDir', () => libraryDir());

  // ---------- 项目包（.xjjtproj：zip 打包 / 解包） ----------
  ipcMain.handle('project:pick-save-path', async (_e, defaultName) => {
    try {
      // 冒烟测试：用环境变量指定保存路径，跳过对话框
      if (process.env.SMOKE_TEST === '1' && process.env.SMOKE_PKG_SAVE_PATH) {
        return { ok: true, path: process.env.SMOKE_PKG_SAVE_PATH };
      }
      const win = BrowserWindow.getFocusedWindow() || mainWindow;
      const raw = String(defaultName || '').trim() || '项目包.xjjtproj';
      const safe = raw.replace(/[\\/:*?"<>|]/g, '_');
      const r = await dialog.showSaveDialog(win, {
        title: '保存项目包',
        defaultPath: path.join(app.getPath('documents'), safe),
        filters: [{ name: '项目包', extensions: ['xjjtproj'] }],
      });
      if (r.canceled || !r.filePath) return { ok: false, canceled: true };
      const outPath = /\.xjjtproj$/i.test(r.filePath) ? r.filePath : r.filePath + '.xjjtproj';
      return { ok: true, path: outPath };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });

  ipcMain.handle('project:export', async (_e, args) => {
    try {
      const targetPath = String((args && args.targetPath) || '');
      if (!targetPath) return { ok: false, error: '未指定保存路径' };
      const manifest = (args && args.manifest) || {};
      const dataJson = String((args && args.dataJson) || '{}');
      const files = Array.isArray(args && args.files) ? args.files : [];
      const MAX_FILE_BYTES = 200 * 1024 * 1024;
      const skipped = [];
      let filesCount = 0;
      let bytes = 0;
      const zipData = {};
      zipData['manifest.json'] = fflate.strToU8(JSON.stringify(manifest));
      zipData['data.json'] = fflate.strToU8(dataJson);
      for (const f of files) {
        const rel = String((f && f.rel) || '');
        const abs = String((f && f.abs) || '');
        if (!rel || !abs) continue;
        const entry = safeZipRel(rel.startsWith('files/') ? rel : 'files/' + rel);
        if (!entry) continue;
        try {
          const st = fs.statSync(abs);
          if (!st.isFile()) continue;
          if (st.size > MAX_FILE_BYTES) {
            skipped.push({ rel: entry, abs, size: st.size });
            continue;
          }
          const buf = fs.readFileSync(abs);
          zipData[entry] = new Uint8Array(buf);
          filesCount++;
          bytes += st.size;
        } catch (err) {
          skipped.push({ rel: entry, abs, size: 0 });
        }
      }
      const zip = fflate.zipSync(zipData, { level: 1 });
      ensureDir(path.dirname(targetPath));
      const tmp = `${targetPath}.tmp-${process.pid}-${Date.now()}`;
      fs.writeFileSync(tmp, Buffer.from(zip));
      fs.renameSync(tmp, targetPath);
      return { ok: true, path: targetPath, stats: { files: filesCount, bytes, skipped } };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });

  ipcMain.handle('project:import-read', async () => {
    // 冒烟测试：用环境变量指定要读取的项目包，跳过对话框
    if (process.env.SMOKE_TEST === '1' && process.env.SMOKE_PKG_OPEN_PATH) {
      return readProjectPackageFile(process.env.SMOKE_PKG_OPEN_PATH);
    }
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    let r;
    try {
      r = await dialog.showOpenDialog(win, {
        title: '导入项目包',
        properties: ['openFile'],
        filters: [{ name: '项目包', extensions: ['xjjtproj', 'zip'] }],
      });
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
    if (r.canceled || !r.filePaths || !r.filePaths.length) return { ok: false, canceled: true };
    return readProjectPackageFile(r.filePaths[0]);
  });

  function readProjectPackageFile(p) {
    try {
      const buf = fs.readFileSync(p);
      const entries = fflate.unzipSync(new Uint8Array(buf));
      const dec = new TextDecoder('utf-8');
      const manBytes = entries['manifest.json'];
      const dataBytes = entries['data.json'];
      if (!manBytes || !dataBytes) {
        return { ok: false, path: p, error: '项目包格式不正确（缺少 manifest.json 或 data.json）' };
      }
      let manifest;
      try {
        manifest = JSON.parse(dec.decode(manBytes));
      } catch {
        return { ok: false, path: p, error: '项目包 manifest.json 解析失败' };
      }
      if (!manifest || manifest.format !== 'xjjtproj') {
        return { ok: false, path: p, error: '不是有效的项目包文件' };
      }
      const dataJson = dec.decode(dataBytes);
      const stashBase = path.join(app.getPath('userData'), 'import-stash');
      const stamp = `${Date.now()}`;
      const stashDir = path.join(stashBase, stamp);
      ensureDir(stashDir);
      const files = [];
      for (const entryName of Object.keys(entries)) {
        if (!entryName.startsWith('files/')) continue;
        if (entryName.endsWith('/')) continue;
        const rel = safeZipRel(entryName);
        if (!rel) continue;
        const outPath = path.join(stashDir, ...rel.split('/'));
        if (!isInsideDir(outPath, stashDir)) continue;
        const data = entries[entryName];
        ensureDir(path.dirname(outPath));
        fs.writeFileSync(outPath, Buffer.from(data));
        files.push({ rel, name: path.basename(rel), size: data.length, extractTo: outPath });
      }
      return { ok: true, path: p, manifest, dataJson, files, stashDir };
    } catch (e) {
      return { ok: false, path: p, error: '读取项目包失败：' + String(e && e.message ? e.message : e) };
    }
  }

  ipcMain.handle('project:import-cleanup', async (_e, dir) => {
    try {
      const base = path.resolve(app.getPath('userData'), 'import-stash');
      const target = path.resolve(String(dir || ''));
      if (!target || !isInsideDir(target, base) || target === base) return { ok: false, error: '拒绝清理非法目录' };
      fs.rmSync(target, { recursive: true, force: true });
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });

  ipcMain.handle('project:import-place-file', async (_e, srcAbs, destDir, newName) => {
    try {
      const src = String(srcAbs || '');
      if (!src) return { ok: false, error: '缺少源文件路径' };
      let st;
      try {
        st = fs.statSync(src);
      } catch {
        return { ok: false, error: '源文件不存在（可能已被移动或删除）' };
      }
      if (!st.isFile()) return { ok: false, error: '不是文件' };
      let dir = String(destDir || '').trim();
      if (!dir) dir = path.join(app.getPath('userData'), 'imported', '项目包');
      ensureDir(dir);
      const base = String(newName || path.basename(src)).replace(/[\\/:*?"<>|]/g, '_').trim() || 'file';
      let dest = path.join(dir, base);
      if (fs.existsSync(dest)) {
        try {
          const existing = fs.statSync(dest);
          if (existing.isFile() && existing.size === st.size) return { ok: true, path: dest };
        } catch {
          /* ignore */
        }
        const ext = path.extname(base);
        const stem = base.slice(0, base.length - ext.length);
        let n = 1;
        while (fs.existsSync(dest)) {
          dest = path.join(dir, `${stem}-${n}${ext}`);
          n++;
        }
      }
      fs.copyFileSync(src, dest);
      return { ok: true, path: dest };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });

  ipcMain.handle('library:chooseDir', async () => {
    const win = BrowserWindow.getFocusedWindow() || mainWindow;
    const r = await dialog.showOpenDialog(win, {
      title: '选择附件（资料库文件）存放文件夹',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
    const target = r.filePaths[0];
    const old = libraryDir();
    let copied = 0;
    try {
      if (old !== target && fs.existsSync(old)) {
        ensureDir(target);
        for (const f of fs.readdirSync(old)) {
          const src = path.join(old, f);
          try {
            if (!fs.statSync(src).isFile()) continue;
            const dst = path.join(target, f);
            if (!fs.existsSync(dst)) {
              fs.copyFileSync(src, dst);
              copied++;
            }
          } catch {
            /* 单个文件失败继续 */
          }
        }
      }
      const cfg = readUserSettings();
      cfg.libraryDir = target;
      writeUserSettings(cfg);
      return { ok: true, dir: target, copied };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });

  // ---------- 案头 ----------
  ipcMain.handle('desk:list', () => deskPublicState(deskRead()));
  ipcMain.handle('desk:addFiles', async () => {
    try {
      const win = BrowserWindow.getFocusedWindow() || mainWindow;
      const r = await dialog.showOpenDialog(win, {
        title: '添加到案头',
        properties: ['openFile', 'multiSelections'],
      });
      if (r.canceled || !r.filePaths.length) return { ok: false, canceled: true };
      let added = 0;
      for (const src of r.filePaths) {
        try {
          if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
          deskCopyInto(path.basename(src), src, 'manual', '自己放的');
          added++;
        } catch (e) {
          console.error('[desk] add failed', src, e);
        }
      }
      deskNotify();
      return { ...deskPublicState(deskRead()), added };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });

  ipcMain.handle('desk:addPaths', (_e, paths) => {
    try {
      const list = Array.isArray(paths) ? paths : [];
      let added = 0;
      for (const src of list) {
        try {
          if (typeof src !== 'string' || !src) continue;
          if (!fs.existsSync(src) || !fs.statSync(src).isFile()) continue;
          deskCopyInto(path.basename(src), src, 'manual', '自己放的');
          added++;
        } catch (e) {
          console.error('[desk] add path failed', src, e);
        }
      }
      if (added) deskNotify();
      return { ...deskPublicState(deskRead()), added };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });
  ipcMain.handle('desk:autoDetectWatchDirs', (_e, force) => {
    try {
      const meta = deskRead();
      // 首次打开自动检测一次；之后只有用户点「自动查找」才重新检测，避免把用户手动移除的目录又加回来
      if (meta.autoDetectDone && !force) {
        return { ...deskPublicState(meta), detected: [] };
      }
      const found = deskDetectWechatQqDirs();
      const set = new Set(meta.watchDirs);
      for (const f of found) set.add(f.path);
      meta.watchDirs = [...set];
      meta.autoDetectDone = true;
      deskSave(meta);
      deskStartWatch();
      return { ...deskPublicState(meta), detected: found };
    } catch (e) {
      return { ...deskPublicState(deskRead()), detected: [] };
    }
  });
  ipcMain.handle('desk:phoneInfo', () => {
    try {
      deskStartUploadServer();
      return deskPhoneInfo(deskRead());
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e), running: false, urls: [], port: 0, token: '' };
    }
  });
  ipcMain.handle('desk:remove', (_e, id) => {
    const meta = deskRead();
    const it = meta.items.find((x) => x.id === String(id));
    if (it) deskRemoveDirFor(it);
    meta.items = meta.items.filter((x) => x.id !== String(id));
    deskSave(meta);
    deskNotify();
    return deskPublicState(meta);
  });
  ipcMain.handle('desk:clear', () => {
    const meta = deskRead();
    for (const it of meta.items) deskRemoveDirFor(it);
    meta.items = [];
    deskSave(meta);
    deskNotify();
    return deskPublicState(meta);
  });
  ipcMain.handle('desk:setNote', (_e, id, note) => {
    const meta = deskRead();
    const it = meta.items.find((x) => x.id === String(id));
    if (it) {
      it.note = String(note || '').slice(0, 500);
      it.updatedAt = new Date().toISOString();
      deskSave(meta);
      deskNotify();
    }
    return deskPublicState(meta);
  });
  ipcMain.handle('desk:pickWatchDirs', async () => {
    try {
      const win = BrowserWindow.getFocusedWindow() || mainWindow;
      const r = await dialog.showOpenDialog(win, {
        title: '选择自动收件的文件夹（如微信 / QQ 接收文件夹、浏览器下载文件夹）',
        properties: ['openDirectory', 'multiSelections', 'createDirectory'],
      });
      if (r.canceled || !r.filePaths.length) return deskPublicState(deskRead());
      const meta = deskRead();
      const set = new Set(meta.watchDirs);
      for (const dir of r.filePaths) set.add(dir);
      meta.watchDirs = [...set];
      deskSave(meta);
      deskStartWatch();
      return deskPublicState(meta);
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });
  ipcMain.handle('desk:removeWatchDir', (_e, dir) => {
    const meta = deskRead();
    meta.watchDirs = meta.watchDirs.filter((x) => x !== String(dir));
    deskSave(meta);
    deskStartWatch();
    return deskPublicState(meta);
  });
  ipcMain.handle('desk:setAutoCollect', (_e, enabled) => {
    const meta = deskRead();
    meta.autoCollect = !!enabled;
    deskSave(meta);
    deskStartWatch();
    return deskPublicState(meta);
  });
  ipcMain.handle('desk:placeToProject', (_e, args) => {
    try {
      const id = String((args && args.id) || '');
      const projectName = deskSafeName((args && args.projectName) || '未命名项目');
      const meta = deskRead();
      const it = meta.items.find((x) => x.id === id);
      if (!it) return { ok: false, error: '案头条目不存在' };
      const src = deskAbs(meta, it);
      if (!fs.existsSync(src)) return { ok: false, error: '案头文件已不存在' };
      const baseDir = path.join(app.getPath('userData'), 'project-files', projectName);
      ensureDir(baseDir);
      let dest = path.join(baseDir, it.name);
      if (fs.existsSync(dest)) {
        const ext = path.extname(it.name);
        const stem = it.name.slice(0, it.name.length - ext.length);
        let n = 2;
        while (fs.existsSync(dest)) {
          dest = path.join(baseDir, `${stem} (${n})${ext}`);
          n++;
        }
      }
      try {
        fs.renameSync(src, dest);
      } catch {
        fs.copyFileSync(src, dest);
      }
      deskRemoveDirFor(it);
      meta.items = meta.items.filter((x) => x.id !== id);
      deskSave(meta);
      deskNotify();
      return { ok: true, path: dest, name: path.basename(dest) };
    } catch (e) {
      return { ok: false, error: String(e && e.message ? e.message : e) };
    }
  });
  ipcMain.handle('desk:openItem', (_e, id) => {
    const meta = deskRead();
    const it = meta.items.find((x) => x.id === String(id));
    if (!it) return { ok: false, error: '案头条目不存在' };
    const abs = deskAbs(meta, it);
    try {
      const err = shell.openPath(abs);
      if (err) return { ok: false, error: String(err) };
      return { ok: true };
    } catch (e) {
      return { ok: false, error: String(e) };
    }
  });
  ipcMain.handle('desk:showItem', (_e, id) => {
    const meta = deskRead();
    const it = meta.items.find((x) => x.id === String(id));
    if (!it) return { ok: false };
    try {
      shell.showItemInFolder(deskAbs(meta, it));
    } catch {
      /* ignore */
    }
    return { ok: true };
  });
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1120,
    minHeight: 720,
    title: '厦金大桥测控中心项目管理',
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
        // 冒烟：SMOKE_HOLD_MS > 0 时保持进程存活（用于双进程回环同步测试：A 当服务端不退出）
        const hold = Number(process.env.SMOKE_HOLD_MS || 0);
        if (hold > 0) {
          out('[smoke:hold]', String(hold));
          await wait(hold);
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
  // 兼容旧版数据目录：从旧品牌目录（厦金大桥项目管理 / 项目管家）迁移到新品牌目录（仅首次）
  // 注意：Electron 启动时可能已经创建了新的 userData 空目录（如单实例锁），
  // 所以用「新目录里是否有数据库文件」判断，而不是目录是否存在。
  try {
    const current = app.getPath('userData');
    const currentDb = path.join(current, 'data', 'projectkeeper.sqlite');
    const legacyNames = ['厦金大桥项目管理', '项目管家'];
    if (!process.env.SMOKE_USERDATA && !fs.existsSync(currentDb)) {
      for (const name of legacyNames) {
        const legacy = path.join(app.getPath('appData'), name);
        const legacyDb = path.join(legacy, 'data', 'projectkeeper.sqlite');
        if (legacy !== current && fs.existsSync(legacyDb)) {
          fs.cpSync(legacy, current, { recursive: true, force: true });
          break;
        }
      }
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
    try {
      nearby.setupNearby({ getWindow: () => mainWindow });
    } catch (e) {
      console.error('[main] setup nearby failed', e);
    }
    try {
      sync.setupSync({ getWindow: () => mainWindow, getLibraryDir: () => libraryDir() });
    } catch (e) {
      console.error('[main] setup sync failed', e);
    }
    try {
      deskStartWatch();
      deskStartUploadServer();
    } catch (e) {
      console.error('[main] desk init failed', e);
    }
    createWindow();
    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
