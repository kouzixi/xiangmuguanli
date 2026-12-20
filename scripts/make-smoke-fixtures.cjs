// 生成 v5 冒烟测试用的样例文件（文本 / PDF / DOCX / XLSX / DXF），纯 Node 内置模块，无需额外依赖。
// 用法：node scripts/make-smoke-fixtures.cjs [输出目录]
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

const outDir = process.argv[2] || path.join(os.tmpdir(), 'xjjt-smoke-fixtures');
fs.mkdirSync(outDir, { recursive: true });

// ---------- ZIP（stored，不压缩）----------
const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const e of entries) {
    const name = Buffer.from(e.name, 'utf8');
    const data = Buffer.from(e.data, 'utf8');
    const crc = crc32(data);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8 文件名
    local.writeUInt16LE(0, 8); // stored
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0x0800, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);

    offset += local.length + name.length + data.length;
  }
  const centralBuf = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, centralBuf, eocd]);
}

function write(name, content) {
  const p = path.join(outDir, name);
  fs.writeFileSync(p, content);
  return p;
}

// ---------- 文本 ----------
write('note-utf8.txt', '厦金大桥（厦门段）资料说明\r\n全文检索关键字：ALPHA_TOKEN\r\n跨海段主桥为钢箱梁斜拉桥。\r\n');

// ---------- PDF（未压缩内容流，含英文与 UTF-8 中文）----------
function makePdf() {
  const stream = 'BT /F1 12 Tf 72 720 Td (PDF_SMOKE_TOKEN bridge) Tj 0 -20 Td (Second line of sample) Tj ET';
  const objs = [];
  objs.push('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');
  objs.push('2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n');
  objs.push(
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
  );
  objs.push(`4 0 obj\n<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream\nendobj\n`);
  objs.push('5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n');
  let body = '%PDF-1.4\n';
  const offsets = [];
  for (const o of objs) {
    offsets.push(Buffer.byteLength(body, 'latin1'));
    body += o;
  }
  const xrefPos = Buffer.byteLength(body, 'latin1');
  body += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) body += `${String(off).padStart(10, '0')} 00000 n \n`;
  body += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`;
  return Buffer.from(body, 'latin1');
}
write('sample.pdf', makePdf());

// ---------- DOCX ----------
function makeDocx() {
  return makeZip([
    {
      name: '[Content_Types].xml',
      data: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="xml" ContentType="application/xml"/></Types>',
    },
    {
      name: 'word/document.xml',
      data:
        '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        '<w:p><w:r><w:t>DOCX_SMOKE_TOKEN</w:t></w:r></w:p>' +
        '<w:p><w:r><w:t>图纸会审纪要</w:t></w:r></w:p>' +
        '</w:body></w:document>',
    },
  ]);
}
write('sample.docx', makeDocx());

// ---------- XLSX ----------
function makeXlsx() {
  return makeZip([
    { name: '[Content_Types].xml', data: '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' },
    {
      name: 'xl/sharedStrings.xml',
      data:
        '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="2" uniqueCount="2">' +
        '<si><t>XLSX_SMOKE_TOKEN</t></si><si><t>工程量清单</t></si></sst>',
    },
    {
      name: 'xl/worksheets/sheet1.xml',
      data:
        '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1"><v>12345</v></c></row>' +
        '</sheetData></worksheet>',
    },
  ]);
}
write('sample.xlsx', makeXlsx());

// ---------- DXF ----------
const dxf = [
  '0', 'SECTION', '2', 'ENTITIES',
  '0', 'TEXT', '8', '0', '1', 'DXF_SMOKE_TOKEN 桥梁中心线',
  '0', 'MTEXT', '8', '0', '1', '主塔承台施工图',
  '0', 'ENDSEC', '0', 'EOF',
].join('\n');
write('sample.dxf', dxf);

// ---------- 其它（分组用）----------
write('photo-1.jpg', Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0xff, 0xd9]));
write('photo-2.png', Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex'));
write('drawing-1.pdf', Buffer.from('%PDF-1.4\n% empty\n', 'latin1'));
write('drawing-2.dxf', Buffer.from('0\nSECTION\n2\nENTITIES\n1\n图纸标记\n0\nENDSEC\n0\nEOF\n', 'utf8'));

console.log(outDir);

// ---------- 大图纸（3600 个点）：测绘点文件 + 3600 个顶点的多段线 ----------
function makeSurveyPointsDxf() {
  const out = ['0', 'SECTION', '2', 'ENTITIES'];
  let n = 0;
  for (let gy = 0; gy < 60; gy++) {
    for (let gx = 0; gx < 60; gx++) {
      const x = (gx * 3 + (gy % 3) * 0.5).toFixed(3);
      const y = (gy * 2.5 + Math.sin(gx / 5) * 1.5).toFixed(3);
      out.push('0', 'POINT', '8', 'SURVEY_POINTS', '10', x, '20', y);
      n++;
    }
  }
  out.push('0', 'ENDSEC', '0', 'EOF');
  return { content: out.join('\n'), count: n };
}
const survey = makeSurveyPointsDxf();
write('survey-3600-points.dxf', survey.content);

function makeLargePolylineDxf() {
  const out = ['0', 'SECTION', '2', 'ENTITIES'];
  out.push('0', 'LWPOLYLINE', '8', 'ALIGNMENT', '90', '3600', '70', '0');
  for (let i = 0; i < 3600; i++) {
    const a = (i / 3600) * Math.PI * 6;
    const r = 100 + i * 0.15;
    out.push('10', (Math.cos(a) * r).toFixed(3), '20', (Math.sin(a) * r).toFixed(3));
  }
  for (let i = 0; i < 120; i++) {
    out.push('0', 'LINE', '8', 'GRID', '10', String(i * 10), '20', '0', '11', String(i * 10), '21', '200');
  }
  out.push('0', 'TEXT', '8', 'NOTES', '10', '120', '20', '220', '40', '6', '1', 'LARGE_POLYLINE_3600_POINTS');
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}
write('large-polyline-3600.dxf', makeLargePolylineDxf());

console.log('large fixtures:', survey.count, 'points');
