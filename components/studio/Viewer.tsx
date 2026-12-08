/**
 * Viewer (spec §7): header with compare mode, live R G B L readout and zoom; stage with fit/100 % zoom, pan,
 * split or side-by-side before/after, grid, exposure warning and heal targeting; footer with capture info.
 */
import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { IconButton, Segmented, ValueOverlay } from './controls';
import { clippingMask, loadPixels, readPixel, type PixelSource } from './pixels';

export type CompareMode = 'after' | 'split' | 'side';
export type ZoomLevel = 'fit' | number;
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
  showClipping: boolean;
  healMode: boolean;
  healRadius: number;
  onHeal: (xPct: number, yPct: number) => void;
  pickMode: boolean;
  onPick: (fx: number, fy: number) => void;
  busyText: string | null;
  footer: readonly string[];
  onImageSize: (size: { w: number; h: number }) => void;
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

export const Viewer: React.FC<ViewerProps> = (p) => {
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
  const drag = useRef<{ kind: 'pan' | 'split'; x: number; y: number; px: number; py: number } | null>(null);

  const { afterUrl, onImageSize, showClipping } = p;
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
        onImageSize({ w: src.naturalW, h: src.naturalH });
        if (showClipping) setClipUrl(clippingMask(src));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [afterUrl, onImageSize, showClipping]);

  useEffect(() => setPan({ x: 0, y: 0 }), [p.zoom === 'fit', afterUrl]);

  const pad = 16;
  const sideBySide = p.compare === 'side';
  const boxW = sideBySide ? stage.w / 2 : stage.w;
  const fit = natural ? Math.min((boxW - pad * 2) / natural.w, (stage.h - pad * 2) / natural.h) : 1;
  const scale = p.zoom === 'fit' ? fit : p.zoom;
  const dispW = natural ? natural.w * scale : 0;
  const dispH = natural ? natural.h * scale : 0;
  const left = (boxW - dispW) / 2 + (sideBySide ? 0 : pan.x);
  const top = (stage.h - dispH) / 2 + (sideBySide ? 0 : pan.y);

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

  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (d?.kind === 'pan') setPan({ x: d.px + e.clientX - d.x, y: d.py + e.clientY - d.y });
    if (d?.kind === 'split') {
      const pt = toImage(e.clientX, e.clientY);
      if (pt) setSplit(pt.fx * 100);
    }
    const pt = toImage(e.clientX, e.clientY);
    const src = pixelsRef.current;
    setCursor(pt && p.healMode ? { x: e.clientX, y: e.clientY } : null);
    setReadout(pt && src ? readPixel(src, pt.fx, pt.fy) : null);
  };

  const onDown = (e: React.PointerEvent) => {
    const pt = toImage(e.clientX, e.clientY);
    if (p.healMode) {
      if (pt) p.onHeal(pt.fx * 100, pt.fy * 100);
      return;
    }
    if (p.pickMode) {
      if (pt) p.onPick(pt.fx, pt.fy);
      return;
    }
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const zoomed = p.zoom !== 'fit' && (dispW > boxW || dispH > stage.h);
    if (p.compare === 'split' && !p.panEnabled && pt) {
      drag.current = { kind: 'split', x: e.clientX, y: e.clientY, px: 0, py: 0 };
      setSplit(pt.fx * 100);
    } else if (zoomed || p.panEnabled) {
      drag.current = { kind: 'pan', x: e.clientX, y: e.clientY, px: pan.x, py: pan.y };
    }
  };

  const stepZoom = (dir: 1 | -1) => {
    const cur = scale;
    const next = dir > 0 ? ZOOM_STEPS.find((z) => z > cur + 1e-3) : [...ZOOM_STEPS].reverse().find((z) => z < cur - 1e-3);
    p.onZoomChange(next ?? (dir > 0 ? ZOOM_STEPS[ZOOM_STEPS.length - 1] : ZOOM_STEPS[0]));
  };

  const onWheel = (e: React.WheelEvent) => {
    if (e.ctrlKey || e.metaKey) {
      stepZoom(e.deltaY < 0 ? 1 : -1);
    } else if (p.zoom !== 'fit') {
      setPan((prev) => ({ x: prev.x - e.deltaX, y: prev.y - e.deltaY }));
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
        style={{ background: SURROUND_BG[surround], cursor: p.healMode ? 'none' : p.pickMode ? 'copy' : p.panEnabled || p.zoom !== 'fit' ? 'grab' : p.compare === 'split' ? 'col-resize' : 'crosshair' }}
        onPointerMove={onMove}
        onPointerDown={onDown}
        onPointerUp={() => (drag.current = null)}
        onPointerLeave={() => {
          setReadout(null);
          setCursor(null);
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
                {[1, 2].map((i) => (
                  <React.Fragment key={i}>
                    <span className="absolute inset-x-0 h-px bg-line-strong" style={{ top: `${(i * 100) / 3}%` }} />
                    <span className="absolute inset-y-0 w-px bg-line-strong" style={{ left: `${(i * 100) / 3}%` }} />
                  </React.Fragment>
                ))}
              </div>
            )}
          </>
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
};
