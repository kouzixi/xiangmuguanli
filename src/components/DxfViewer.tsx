import { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Progress, Space, Tag } from 'antd';
import { ReloadOutlined, ZoomInOutlined, ZoomOutOutlined } from '@ant-design/icons';
import { parseDxfAsync, type DxfDrawing } from '../utils/dxf';

interface Props {
  text: string;
  fileName?: string;
}

interface ViewState {
  zoom: number;
  x: number;
  y: number;
}

const MIN_ZOOM = 0.02;
const MAX_ZOOM = 800;

function clampZoom(z: number): number {
  return Math.max(MIN_ZOOM, Math.min(MAX_ZOOM, z));
}

/** 在 Canvas 上绘制图纸（比 DOM 里放一个巨型 SVG path 快得多，几千/几万个点也不卡） */
function drawCanvas(
  canvas: HTMLCanvasElement,
  d: DxfDrawing,
  width: number,
  height: number,
  view: ViewState,
): void {
  if (width < 2 || height < 2) return;
  const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
  const cw = Math.max(1, Math.floor(width * dpr));
  const ch = Math.max(1, Math.floor(height * dpr));
  if (canvas.width !== cw || canvas.height !== ch) {
    canvas.width = cw;
    canvas.height = ch;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, width, height);

  const b = d.bounds;
  const bw = Math.max(b.maxX - b.minX, 1e-6);
  const bh = Math.max(b.maxY - b.minY, 1e-6);
  const baseScale = Math.min(width / bw, height / bh) * 0.92;
  const scale = baseScale * view.zoom;
  const cx = (b.minX + b.maxX) / 2;
  const cy = (b.minY + b.maxY) / 2;
  const ox = width / 2 + view.x;
  const oy = height / 2 + view.y;
  const toSX = (x: number) => (x - cx) * scale + ox;
  const toSY = (y: number) => -(y - cy) * scale + oy;
  const inView = (sx: number, sy: number, m = 40) =>
    sx > -m && sx < width + m && sy > -m && sy < height + m;

  // ---- 折线 / 曲线 ----
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#7dd3fc';
  ctx.lineWidth = d.polylines.length > 4000 ? 0.8 : 1.1;
  ctx.beginPath();
  for (let i = 0; i < d.polylines.length; i++) {
    const pts = d.polylines[i];
    if (pts.length < 2) continue;
    let started = false;
    let lx = 0;
    let ly = 0;
    for (let j = 0; j < pts.length; j++) {
      const p = pts[j];
      const sx = toSX(p[0]);
      const sy = toSY(p[1]);
      if (!Number.isFinite(sx) || !Number.isFinite(sy)) continue;
      if (!started) {
        ctx.moveTo(sx, sy);
        lx = sx;
        ly = sy;
        started = true;
      } else if (Math.abs(sx - lx) + Math.abs(sy - ly) > 0.4) {
        ctx.lineTo(sx, sy);
        lx = sx;
        ly = sy;
      }
    }
  }
  ctx.stroke();

  // ---- 点（测绘点 / 放样点）：用实心小方块画出来，否则在深色背景上会像黑屏 ----
  if (d.points.length) {
    ctx.fillStyle = '#f87171';
    const r = 1.7;
    for (let i = 0; i < d.points.length; i++) {
      const p = d.points[i];
      const sx = toSX(p.x);
      const sy = toSY(p.y);
      if (!inView(sx, sy)) continue;
      ctx.fillRect(sx - r, sy - r, r * 2, r * 2);
    }
  }

  // ---- 文字（视口裁剪；屏幕字号太小的不画，缩放平移保持流畅） ----
  if (d.texts.length) {
    ctx.fillStyle = '#e2e8f0';
    ctx.textBaseline = 'alphabetic';
    for (let i = 0; i < d.texts.length; i++) {
      const t = d.texts[i];
      const sx = toSX(t.x);
      const sy = toSY(t.y);
      if (!inView(sx, sy, 200)) continue;
      const fs = t.height * scale;
      if (!Number.isFinite(fs) || fs < 2.5) continue;
      const px = Math.min(fs, 200);
      ctx.save();
      ctx.translate(sx, sy);
      ctx.rotate((-t.rotation * Math.PI) / 180);
      ctx.font = `${px}px 'Microsoft YaHei', sans-serif`;
      ctx.fillText(t.text, 0, 0);
      ctx.restore();
    }
  }
}

export default function DxfViewer({ text, fileName }: Props) {
  const [drawing, setDrawing] = useState<DxfDrawing | null>(null);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<ViewState>({ zoom: 1, x: 0, y: 0 });
  const [size, setSize] = useState({ w: 0, h: 0 });

  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const viewRef = useRef(view);
  viewRef.current = view;
  const dragRef = useRef<{ sx: number; sy: number; ox: number; oy: number } | null>(null);

  // 分片解析 DXF（不阻塞界面；解析过程显示进度）
  useEffect(() => {
    let alive = true;
    setDrawing(null);
    setProgress(0);
    setError(null);
    setView({ zoom: 1, x: 0, y: 0 });
    parseDxfAsync(text, (p) => {
      if (alive) setProgress(Math.min(0.99, p));
    })
      .then((d) => {
        if (!alive) return;
        setDrawing(d);
        setProgress(1);
      })
      .catch((e) => {
        if (!alive) return;
        setError(e instanceof Error ? e.message : String(e));
      });
    return () => {
      alive = false;
    };
  }, [text]);

  // 容器尺寸监听
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => {
      const r = el.getBoundingClientRect();
      setSize({ w: Math.max(1, Math.round(r.width)), h: Math.max(1, Math.round(r.height)) });
    };
    update();
    let ro: ResizeObserver | null = null;
    try {
      ro = new ResizeObserver(update);
      ro.observe(el);
    } catch {
      /* ignore */
    }
    window.addEventListener('resize', update);
    return () => {
      try {
        ro?.disconnect();
      } catch {
        /* ignore */
      }
      window.removeEventListener('resize', update);
    };
    // 加载中时容器还没渲染（wrapRef 为 null），解析完成后需要重新监听容器尺寸
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [drawing]);

  // 绘制（用 requestAnimationFrame 合帧）
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !drawing) return;
    const raf = requestAnimationFrame(() => drawCanvas(canvas, drawing, size.w, size.h, view));
    return () => cancelAnimationFrame(raf);
  }, [drawing, size, view]);

  // 滚轮缩放：以鼠标位置为中心（需要 passive:false 才能 preventDefault）
  useEffect(() => {
    const el = wrapRef.current;
    if (!el || !drawing) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.deltaY) return;
      e.preventDefault();
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left;
      const my = e.clientY - r.top;
      const w = r.width;
      const h = r.height;
      const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      setView((v) => {
        const nextZoom = clampZoom(v.zoom * factor);
        const k = nextZoom / v.zoom;
        // 保持光标下的世界坐标不动：mx = cx*zoom + w/2 + x
        const cx = mx - w / 2;
        const cy = my - h / 2;
        return { zoom: nextZoom, x: cx - (cx - v.x) * k, y: cy - (cy - v.y) * k };
      });
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [drawing]);

  const zoomBy = useCallback((factor: number) => {
    setView((v) => {
      const nextZoom = clampZoom(v.zoom * factor);
      const k = nextZoom / v.zoom;
      return { zoom: nextZoom, x: v.x * k, y: v.y * k };
    });
  }, []);

  const reset = useCallback(() => setView({ zoom: 1, x: 0, y: 0 }), []);

  const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* ignore */
    }
    const v = viewRef.current;
    dragRef.current = { sx: e.clientX, sy: e.clientY, ox: v.x, oy: v.y };
  };

  const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const d = dragRef.current;
    if (!d) return;
    const dx = e.clientX - d.sx;
    const dy = e.clientY - d.sy;
    setView((v) => ({ zoom: v.zoom, x: d.ox + dx, y: d.oy + dy }));
  };

  const endDrag = (e?: React.PointerEvent<HTMLCanvasElement>) => {
    dragRef.current = null;
    if (e) {
      try {
        e.currentTarget.releasePointerCapture(e.pointerId);
      } catch {
        /* ignore */
      }
    }
  };

  if (error) {
    return (
      <div className="preview-empty">
        <b>解析 DXF 失败</b>
        <p>{error}</p>
      </div>
    );
  }

  if (!drawing) {
    return (
      <div className="dxf-viewer">
        <div className="dxf-loading">
          <div>正在解析图纸… {Math.round(progress * 100)}%</div>
          <Progress percent={Math.round(progress * 100)} size="small" showInfo={false} style={{ width: 280 }} />
          <div className="cv-muted">大图纸会分片解析，界面不会卡死，请稍等</div>
        </div>
      </div>
    );
  }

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
          <Button size="small" icon={<ZoomInOutlined />} onClick={() => zoomBy(1.25)} />
          <Button size="small" icon={<ZoomOutOutlined />} onClick={() => zoomBy(1 / 1.25)} />
          <Button size="small" icon={<ReloadOutlined />} onClick={reset}>
            适应窗口
          </Button>
        </Space>
        <div className="dxf-stats">
          <Tag color="blue">实体 {drawing.entityCount}</Tag>
          <Tag>图层 {drawing.layers.length}</Tag>
          {drawing.points.length > 0 ? <Tag color="red">点 {drawing.points.length}</Tag> : null}
          {drawing.truncated ? <Tag color="orange">图纸过大，已精简显示</Tag> : null}
          <span className="cv-muted">解析 {drawing.parseMs} ms · 滚轮缩放 · 按住拖动平移</span>
        </div>
      </div>
      <div className="dxf-canvas-wrap" ref={wrapRef}>
        <canvas
          ref={canvasRef}
          className="dxf-canvas"
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={(e) => endDrag(e)}
          onPointerCancel={(e) => endDrag(e)}
          onPointerLeave={(e) => endDrag(e)}
          onDoubleClick={reset}
        />
      </div>
    </div>
  );
}
