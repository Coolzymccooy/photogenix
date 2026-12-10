/**
 * Viewer (spec §7): header with compare mode, live R G B L readout and zoom; stage with fit/100 % zoom, pan,
 * split or side-by-side before/after, grid, exposure warning and heal targeting; footer with capture info.
 */
import React, { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { IconButton, Segmented, ValueOverlay } from './controls';
import { clippingMask, loadPixels, readPixel, type PixelSource } from './pixels';
import type { GridType } from './r3Bodies';

/** Grid line positions (fractions) per grid type. */
export function gridLines(type: GridType): readonly number[] {
  if (type === 'golden') return [0.382, 0.618];
  if (type === 'quarters') return [0.25, 0.5, 0.75];
  if (type === 'eighths') return [1, 2, 3, 4, 5, 6, 7].map((i) => i / 8);
  return [1 / 3, 2 / 3];
}

export type CompareMode = 'after' | 'split' | 'side';
export type ZoomLevel = 'fit' | number;
/** On-image gesture for the active cursor tool. */
export type ViewerGesture = 'none' | 'zoom' | 'crop' | 'straighten';

export interface ViewerHandle {
  zoomStep: (dir: 1 | -1) => void;
  /** Centres the view on an image point (navigator click). Zooms to 100 % first when fitted. */
  centerOn: (fx: number, fy: number) => void;
}

export interface CropRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}
type Surround = 'dark' | 'mid' | 'light';

const SURROUND_BG: Record<Surround, string> = {
  dark: 'var(--pg-viewer)',
  mid: 'var(--pg-surround-mid)',
  light: 'var(--pg-surround-light)',
};

interface ViewerProps {
  beforeUrl: string;
  afterUrl: string;
  compare: CompareMode;
  onCompareChange: (m: CompareMode) => void;
  zoom: ZoomLevel;
  onZoomChange: (z: ZoomLevel) => void;
  panEnabled: boolean;
  showGrid: boolean;
  gridType?: GridType;
  /** Visible part of the image in 0..1 fractions while zoomed; null when the whole image is visible. */
  onViewChange?: (rect: { x0: number; y0: number; x1: number; y1: number } | null) => void;
  showClipping: boolean;
  healMode: boolean;
  healRadius: number;
  onHeal: (xPct: number, yPct: number) => void;
  pickMode: boolean;
  onPick: (fx: number, fy: number) => void;
  /** The pointer moved over the photo, pressed on it or left it (null): where, in 0..1 fractions of the displayed image. */
  onPointer?: (at: { x: number; y: number } | null, pressed: boolean) => void;
  gesture: ViewerGesture;
  /** Crop box in 0..1 fractions of the displayed (already cropped) image. */
  onCrop: (rect: CropRect) => void;
  /** Angle in degrees of a line the user drew, clockwise from horizontal or vertical (whichever is nearer). */
  onStraighten: (lineAngleDeg: number) => void;
  /** Drawn over the photo (mask tools), given where the photo is on the stage. */
  renderOver?: (box: { left: number; top: number; width: number; height: number }) => React.ReactNode;
  busyText: string | null;
  footer: readonly string[];
  empty: React.ReactNode;
}

interface Size {
  w: number;
  h: number;
}

const ZOOM_STEPS = [0.125, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4];

function useElementSize(ref: React.RefObject<HTMLElement>): Size {
  const [size, setSize] = useState<Size>({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(([entry]) => setSize({ w: entry.contentRect.width, h: entry.contentRect.height }));
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Angle of a drawn line relative to the nearest horizontal or vertical, in degrees (clockwise positive). */
export function lineTilt(dx: number, dy: number): number {
  const deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  const toH = ((deg + 90) % 180 + 180) % 180 - 90;
  const toV = ((deg % 180) + 180) % 180 - 90;
  return Math.abs(toH) <= 45 ? toH : toV;
}

export const Viewer = forwardRef<ViewerHandle, ViewerProps>(function Viewer(p, ref) {
  const stageRef = useRef<HTMLDivElement>(null);
  const stage = useElementSize(stageRef);
  const [natural, setNatural] = useState<Size | null>(null);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [split, setSplit] = useState(50);
  const [readout, setReadout] = useState<readonly number[] | null>(null);
  const [cursor, setCursor] = useState<{ x: number; y: number } | null>(null);
  const [clipUrl, setClipUrl] = useState<string | null>(null);
  const [surround, setSurround] = useState<Surround>('dark');
  const pixelsRef = useRef<PixelSource | null>(null);
  const drag = useRef<{ kind: 'pan' | 'split' | 'crop' | 'straighten'; x: number; y: number; px: number; py: number; fx: number; fy: number; toggle?: boolean } | null>(null);
  const [gestureShape, setGestureShape] = useState<{ kind: 'crop' | 'straighten'; x0: number; y0: number; x1: number; y1: number } | null>(null);

  const { afterUrl, showClipping } = p;
  useEffect(() => {
    let alive = true;
    pixelsRef.current = null;
    setClipUrl(null);
    if (!afterUrl) return undefined;
    loadPixels(afterUrl)
      .then((src) => {
        if (!alive) return;
        pixelsRef.current = src;
        setNatural({ w: src.naturalW, h: src.naturalH });
        if (showClipping) setClipUrl(clippingMask(src));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [afterUrl, showClipping]);

  // Re-centre when fitting or when a different photo loads; preview re-renders while editing keep the pan.
  useEffect(() => {
    setPan({ x: 0, y: 0 });
  }, [p.zoom === 'fit', p.beforeUrl]);

  const pad = 16;
  const sideBySide = p.compare === 'side';
  const boxW = sideBySide ? stage.w / 2 : stage.w;
  const fit = natural ? Math.min((boxW - pad * 2) / natural.w, (stage.h - pad * 2) / natural.h) : 1;
  const scale = p.zoom === 'fit' ? fit : p.zoom;
  const dispW = natural ? natural.w * scale : 0;
  const dispH = natural ? natural.h * scale : 0;
  // Pan never lets the image edge leave the frame (and is ignored when the image fits on that axis).
  const clampPan = (v: number, disp: number, box: number) => {
    const slack = Math.max(0, (disp - box) / 2);
    return Math.min(slack, Math.max(-slack, v));
  };
  const panX = sideBySide ? 0 : clampPan(pan.x, dispW, boxW);
  const panY = sideBySide ? 0 : clampPan(pan.y, dispH, stage.h);
  const left = (boxW - dispW) / 2 + panX;
  const top = (stage.h - dispH) / 2 + panY;

  const toImage = useCallback(
    (clientX: number, clientY: number) => {
      const rect = stageRef.current?.getBoundingClientRect();
      if (!rect || !natural || dispW === 0) return null;
      const lx = clientX - rect.left - left - (sideBySide ? boxW : 0);
      const ly = clientY - rect.top - top;
      if (lx < 0 || ly < 0 || lx > dispW || ly > dispH) return null;
      return { fx: lx / dispW, fy: ly / dispH, lx, ly };
    },
    [natural, dispW, dispH, left, top, sideBySide, boxW],
  );

  const stageXY = (e: React.PointerEvent) => {
    const rect = stageRef.current?.getBoundingClientRect();
    return { x: e.clientX - (rect?.left ?? 0), y: e.clientY - (rect?.top ?? 0) };
  };

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d && (d.kind === 'crop' || d.kind === 'straighten')) {
      const pt = stageXY(e);
      setGestureShape((g) => (g ? { ...g, x1: pt.x, y1: pt.y } : g));
    }
    if (d?.kind === 'pan') setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
    if (d?.kind === 'split') {
      const pt = toImage(e.clientX, e.clientY);
      if (pt) setSplit(pt.fx * 100);
    }
    const pt = toImage(e.clientX, e.clientY);
    p.onPointer?.(pt && { x: pt.fx, y: pt.fy }, false);
    const src = pixelsRef.current;
    setCursor(pt && p.healMode ? { x: e.clientX, y: e.clientY } : null);
    setReadout(pt && src ? readPixel(src, pt.fx, pt.fy) : null);
  };

  const onDown = (e: React.PointerEvent) => {
    const pt = toImage(e.clientX, e.clientY);
    p.onPointer?.(pt && { x: pt.fx, y: pt.fy }, true);
    if (p.healMode) {
      if (pt) p.onHeal(pt.fx * 100, pt.fy * 100);
      return;
    }
    if (p.pickMode) {
      if (pt) p.onPick(pt.fx, pt.fy);
      return;
    }
    if (p.gesture === 'zoom') {
      if (pt) zoomAt(e.altKey ? -1 : 1, pt.fx, pt.fy);
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    if ((p.gesture === 'crop' || p.gesture === 'straighten') && pt) {
      const at = stageXY(e);
      drag.current = { kind: p.gesture, x: e.clientX, y: e.clientY, px: 0, py: 0, fx: pt.fx, fy: pt.fy };
      setGestureShape({ kind: p.gesture, x0: at.x, y0: at.y, x1: at.x, y1: at.y });
      return;
    }
    const zoomed = dispW > boxW || dispH > stage.h;
    if (p.compare === 'split' && !p.panEnabled && pt) {
      drag.current = { kind: 'split', x: e.clientX, y: e.clientY, px: 0, py: 0, fx: 0, fy: 0 };
      setSplit(pt.fx * 100);
    } else if (p.panEnabled && p.zoom === 'fit' && pt && natural && !sideBySide) {
      // Nothing to pan at Fit: the hand zooms to 100 % on the pressed point, then pans from there.
      const s2 = Math.max(1, nextScale(1));
      const start = { x: natural.w * s2 * (0.5 - pt.fx), y: natural.h * s2 * (0.5 - pt.fy) };
      p.onZoomChange(s2);
      window.requestAnimationFrame(() => setPan(start));
      drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, px: start.x, py: start.y, fx: 0, fy: 0 };
    } else if (zoomed || p.panEnabled) {
      // With the hand, a click that does not drag goes back to Fit (a drag pans).
      drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, px: panX, py: panY, fx: 0, fy: 0, toggle: p.panEnabled && zoomed };
    }
  };

  const nextScale = (dir: 1 | -1): number => {
    const next = dir > 0 ? ZOOM_STEPS.find((z) => z > scale + 1e-3) : [...ZOOM_STEPS].reverse().find((z) => z < scale - 1e-3);
    return next ?? (dir > 0 ? ZOOM_STEPS[ZOOM_STEPS.length - 1] : ZOOM_STEPS[0]);
  };

  const stepZoom = (dir: 1 | -1) => p.onZoomChange(nextScale(dir));

  /** Zooms to a scale and centres an image point. */
  const zoomTo = (s2: number, fx: number, fy: number) => {
    if (!natural) return;
    p.onZoomChange(s2);
    window.requestAnimationFrame(() => setPan({ x: natural.w * s2 * (0.5 - fx), y: natural.h * s2 * (0.5 - fy) }));
  };

  /** Zooms one step and centres the clicked image point. */
  const zoomAt = (dir: 1 | -1, fx: number, fy: number) => zoomTo(nextScale(dir), fx, fy);

  const centerOn = (fx: number, fy: number) => {
    if (!natural) return;
    const s2 = p.zoom === 'fit' ? 1 : scale;
    if (p.zoom === 'fit') p.onZoomChange(1);
    window.requestAnimationFrame(() => setPan({ x: natural.w * s2 * (0.5 - fx), y: natural.h * s2 * (0.5 - fy) }));
  };

  useImperativeHandle(ref, () => ({ zoomStep: stepZoom, centerOn }));

  // Report the visible region for the navigator.
  const { onViewChange } = p;
  useEffect(() => {
    if (!onViewChange) return;
    if (!natural || dispW === 0 || (dispW <= boxW && dispH <= stage.h)) {
      onViewChange(null);
      return;
    }
    const clamp = (v: number) => Math.min(1, Math.max(0, v));
    onViewChange({ x0: clamp(-left / dispW), y0: clamp(-top / dispH), x1: clamp((boxW - left) / dispW), y1: clamp((stage.h - top) / dispH) });
  }, [onViewChange, natural, dispW, dispH, left, top, boxW, stage.h]);

  const finishGesture = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    setGestureShape(null);
    const dx = d ? e.clientX - d.x : 0;
    const dy = d ? e.clientY - d.y : 0;
    if (d?.kind === 'pan' && d.toggle && Math.hypot(dx, dy) < 4) {
      p.onZoomChange('fit');
      return;
    }
    if (!d || (d.kind !== 'crop' && d.kind !== 'straighten')) return;
    if (Math.hypot(dx, dy) < 6) return;
    if (d.kind === 'straighten') {
      p.onStraighten(lineTilt(dx, dy));
      return;
    }
    const end = toImageClamped(e.clientX, e.clientY);
    if (!end) return;
    p.onCrop({ x0: Math.min(d.fx, end.fx), y0: Math.min(d.fy, end.fy), x1: Math.max(d.fx, end.fx), y1: Math.max(d.fy, end.fy) });
  };

  const toImageClamped = (clientX: number, clientY: number) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || dispW === 0) return null;
    const fx = (clientX - rect.left - left - (sideBySide ? boxW : 0)) / dispW;
    const fy = (clientY - rect.top - top) / dispH;
    return { fx: Math.min(1, Math.max(0, fx)), fy: Math.min(1, Math.max(0, fy)) };
  };

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      stepZoom(e.deltaY < 0 ? 1 : -1);
    } else if (p.zoom !== 'fit') {
      setPan({ x: clampPan(panX - e.deltaX, dispW, boxW), y: clampPan(panY - e.deltaY, dispH, stage.h) });
    }
  };

  const imgStyle = (l: number): React.CSSProperties => ({ position: 'absolute', left: l, top, width: dispW, height: dispH, maxWidth: 'none' });
  const hasImage = Boolean(p.afterUrl);
  const L = readout ? Math.round(0.2126 * readout[0] + 0.7152 * readout[1] + 0.0722 * readout[2]) : null;

  return (
    <section className="pg-viewer" aria-label="Viewer">
      <div className="pg-viewer-bar is-top">
        <Segmented
          label="Compare"
          value={p.compare}
          options={[
            { value: 'after', label: 'Edit' },
            { value: 'split', label: 'Split' },
            { value: 'side', label: 'Side' },
          ]}
          onChange={p.onCompareChange}
        />
        <span className="pg-readout" aria-label="Pixel under cursor" title="Red, green, blue and luminance under the cursor (0–255)">
          <span>R {readout ? readout[0] : '–'}</span>
          <span>G {readout ? readout[1] : '–'}</span>
          <span>B {readout ? readout[2] : '–'}</span>
          <span>L {L ?? '–'}</span>
        </span>
        <span className="flex-1" />
        <span className="pg-viewer-surround">
          <Segmented<Surround>
            label="Surround"
            value={surround}
            options={[
              { value: 'dark', label: 'Dark' },
              { value: 'mid', label: 'Grey' },
              { value: 'light', label: 'Light' },
            ]}
            onChange={setSurround}
          />
        </span>
        <button type="button" className="pg-chip-btn" aria-pressed={p.zoom === 'fit'} onClick={() => p.onZoomChange('fit')} title="Fit (⌘0)">
          Fit
        </button>
        <IconButton label="Zoom out" shortcut="⌘−" onClick={() => stepZoom(-1)}>
          <Minus size={14} />
        </IconButton>
        <span className="w-10 text-center" aria-label="Zoom level">
          {Math.round(scale * 100)}%
        </span>
        <IconButton label="Zoom in" shortcut="⌘+" onClick={() => stepZoom(1)}>
          <Plus size={14} />
        </IconButton>
      </div>

      <div
        ref={stageRef}
        className="pg-viewer-stage"
        style={{ background: SURROUND_BG[surround], cursor: p.healMode ? 'none' : p.pickMode ? 'copy' : p.gesture === 'zoom' ? 'zoom-in' : p.gesture !== 'none' ? 'crosshair' : p.panEnabled && p.zoom === 'fit' ? 'zoom-in' : p.panEnabled || p.zoom !== 'fit' ? 'grab' : p.compare === 'split' ? 'col-resize' : 'crosshair' }}
        onPointerMove={onMove}
        onPointerDown={onDown}
        onPointerUp={finishGesture}
        onPointerLeave={() => {
          setReadout(null);
          setCursor(null);
          p.onPointer?.(null, false);
        }}
        onWheel={onWheel}
        data-testid="viewer-stage"
      >
        {!hasImage && p.empty}
        {hasImage && natural && (
          <>
            {sideBySide && <img src={p.beforeUrl} alt="Original" style={imgStyle(left)} draggable={false} />}
            <img src={p.afterUrl} alt="Edited photo" style={imgStyle(sideBySide ? boxW + left : left)} draggable={false} />
            {p.compare === 'split' && (
              <>
                <img
                  src={p.beforeUrl}
                  alt=""
                  aria-hidden="true"
                  draggable={false}
                  style={{ ...imgStyle(left), clipPath: `inset(0 ${100 - split}% 0 0)` }}
                />
                <span className="absolute w-px bg-pg-text" style={{ left: left + (dispW * split) / 100, top, height: dispH }} aria-hidden="true" />
              </>
            )}
            {showClipping && clipUrl && (
              <img src={clipUrl} alt="" aria-hidden="true" draggable={false} style={{ ...imgStyle(sideBySide ? boxW + left : left), imageRendering: 'pixelated' }} />
            )}
            {p.showGrid && (
              <div className="absolute pointer-events-none" style={{ left: sideBySide ? boxW + left : left, top, width: dispW, height: dispH }} aria-hidden="true">
                {gridLines(p.gridType ?? 'thirds').map((f) => (
                  <React.Fragment key={f}>
                    <span className="absolute inset-x-0 h-px bg-line-strong" style={{ top: `${f * 100}%` }} />
                    <span className="absolute inset-y-0 w-px bg-line-strong" style={{ left: `${f * 100}%` }} />
                  </React.Fragment>
                ))}
              </div>
            )}
            {p.renderOver?.({ left: sideBySide ? boxW + left : left, top, width: dispW, height: dispH })}
          </>
        )}
        {gestureShape?.kind === 'crop' && (
          <span
            className="absolute border border-pg-text pointer-events-none"
            style={{
              left: Math.min(gestureShape.x0, gestureShape.x1),
              top: Math.min(gestureShape.y0, gestureShape.y1),
              width: Math.abs(gestureShape.x1 - gestureShape.x0),
              height: Math.abs(gestureShape.y1 - gestureShape.y0),
              boxShadow: '0 0 0 9999px var(--pg-scrim)',
            }}
            aria-hidden="true"
          />
        )}
        {gestureShape?.kind === 'straighten' && (
          <svg className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
            <line x1={gestureShape.x0} y1={gestureShape.y0} x2={gestureShape.x1} y2={gestureShape.y1} stroke="var(--pg-accent-line)" strokeWidth={2} />
          </svg>
        )}
        {cursor && (
          <span
            className="fixed pointer-events-none rounded-full border border-accent-line"
            style={{ left: cursor.x - p.healRadius, top: cursor.y - p.healRadius, width: p.healRadius * 2, height: p.healRadius * 2 }}
            aria-hidden="true"
          />
        )}
        {p.busyText && (
          <div className="absolute inset-0 flex items-center justify-center bg-ground/80" role="status">
            <span className="pg-caption text-pg-text">{p.busyText}</span>
          </div>
        )}
        <ValueOverlay />
      </div>

      <div className="pg-viewer-bar is-bottom" aria-label="Capture info">
        {p.footer.map((f, i) => (
          <span key={`${i}-${f}`} className={i === 0 ? 'flex-1 truncate' : ''}>
            {f}
          </span>
        ))}
      </div>
    </section>
  );
});
