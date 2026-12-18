import { useEffect, useMemo, useRef, useState } from 'react';
import { Button, Space, Tag } from 'antd';
import { ReloadOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons';
import { parseDxf } from '../utils/dxf';

interface Props {
  text: string;
  fileName?: string;
}

export default function DxfViewer({ text, fileName }: Props) {
  const drawing = useMemo(() => parseDxf(text), [text]);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef<{ sx: number; sy: number; px: number; py: number } | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, [text]);

  const { vb, path } = useMemo(() => {
    const { minX, minY, maxX, maxY } = drawing.bounds;
    const w = Math.max(maxX - minX, 1e-6);
    const h = Math.max(maxY - minY, 1e-6);
    const pad = Math.max(w, h) * 0.06;
    const viewBox = { x: minX - pad, y: -maxY - pad, w: w + pad * 2, h: h + pad * 2 };
    let d = '';
    for (const pts of drawing.polylines) {
      if (!pts.length) continue;
      d += `M${pts[0][0].toFixed(3)},${(-pts[0][1]).toFixed(3)}`;
      for (let i = 1; i < pts.length; i++) {
        d += `L${pts[i][0].toFixed(3)},${(-pts[i][1]).toFixed(3)}`;
      }
    }
    return { vb: viewBox, path: d };
  }, [drawing]);

  const onWheel = (e: React.WheelEvent<SVGSVGElement>) => {
    e.preventDefault();
    const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
    setZoom((z) => Math.max(0.05, Math.min(200, z * factor)));
  };

  const onMouseDown = (e: React.MouseEvent<SVGSVGElement>) => {
    const svg = svgRef.current;
    if (!svg) return;
    const rect = svg.getBoundingClientRect();
    const unitsPerPx = Math.max(vb.w / Math.max(rect.width, 1), vb.h / Math.max(rect.height, 1));
    drag.current = { sx: e.clientX, sy: e.clientY, px: pan.x, py: pan.y };
    (drag.current as unknown as { upp: number }).upp = unitsPerPx;
  };

  const onMouseMove = (e: React.MouseEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const upp = (d as unknown as { upp: number }).upp;
    const dx = (e.clientX - d.sx) * upp;
    const dy = (e.clientY - d.sy) * upp;
    // 屏幕向下为 +y，而 SVG 坐标轴 y 向下、已对 CAD 做了 y 翻转，所以平移同号
    setPan({ x: d.px + dx, y: d.py + dy });
  };

  const endDrag = () => {
    drag.current = null;
  };

  const reset = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

  if (drawing.entityCount === 0) {
    return (
      <div className="preview-empty">
        <b>{fileName ?? 'DXF 图纸'}</b>
        <p>未能从文件中解析出可预览的图形实体。可能是二进制 DXF 或仅包含不被支持的实体类型。</p>
        <p className="cv-muted">请尝试在 CAD 软件中另存为 ASCII DXF（R2018 或更低版本）后重新添加。</p>
      </div>
    );
  }

  return (
    <div className="dxf-viewer">
      <div className="dxf-toolbar">
        <Space size={6}>
          <Button size="small" icon={<ZoomInOutlined />} onClick={() => setZoom((z) => Math.min(200, z * 1.25))} />
          <Button size="small" icon={<ZoomOutOutlined />} onClick={() => setZoom((z) => Math.max(0.05, z / 1.25))} />
          <Button size="small" icon={<ReloadOutlined />} onClick={reset}>
            适应窗口
          </Button>
        </Space>
        <div className="dxf-stats">
          <Tag color="blue">实体 {drawing.entityCount}</Tag>
          <Tag>图层 {drawing.layers.length}</Tag>
          <span className="cv-muted">滚轮缩放 · 按住拖动平移</span>
        </div>
      </div>
      <div className="dxf-canvas-wrap">
        <svg
          ref={svgRef}
          className="dxf-svg"
          viewBox={`${vb.x} ${vb.y} ${vb.w} ${vb.h}`}
          preserveAspectRatio="xMidYMid meet"
          onWheel={onWheel}
          onMouseDown={onMouseDown}
          onMouseMove={onMouseMove}
          onMouseUp={endDrag}
          onMouseLeave={endDrag}
        >
          <g transform={`translate(${pan.x} ${pan.y}) scale(${zoom})`}>
            {path ? (
              <path
                d={path}
                fill="none"
                stroke="#7dd3fc"
                strokeWidth={1.1}
                strokeLinecap="round"
                strokeLinejoin="round"
                vectorEffect="non-scaling-stroke"
              />
            ) : null}
            {drawing.texts.map((t, i) => (
              <text
                key={i}
                x={0}
                y={0}
                transform={`translate(${t.x} ${-t.y}) rotate(${-t.rotation})`}
                fontSize={t.height}
                fill="#e2e8f0"
                fontFamily="'Microsoft YaHei', sans-serif"
              >
                {t.text}
              </text>
            ))}
          </g>
        </svg>
      </div>
    </div>
  );
}
