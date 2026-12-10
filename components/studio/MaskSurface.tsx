/** The drawing surface over the photo: mask brush, gradients, keystone guides, and the mask overlay. */
import React, { useEffect, useRef, useState } from 'react';
import type { EditRecipe } from '../../services/generated/EditRecipe';
import type { LinearGradient } from '../../services/generated/LinearGradient';
import type { RadialGradient } from '../../services/generated/RadialGradient';
import type { LayerMask } from '../../services/generated/LayerMask';
import { displayToSource, sourceToDisplay, turnedAspect, type Point } from '../../services/controls/geometry';
import type { Guide } from '../../services/controls/keystoneGuides';
import { strokePoints, type Pt } from '../../services/layers/strokes';

export type SurfaceTool = 'brush' | 'eraser' | 'linear' | 'radial' | 'keystone' | null;

/** The displayed photo inside the viewer stage, in pixels. */
export interface ImageBox {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface MaskSurfaceProps {
  box: ImageBox;
  tool: SurfaceTool;
  recipe: EditRecipe;
  /** Source photo, width over height. */
  aspect: number;
  /** Brush radius as a share of the source width, and how much of it is solid (0-100). */
  radius: number;
  hardness: number;
  /** Mask of the selected layer, whose gradients can be dragged. */
  mask: LayerMask | null;
  overlayUrl: string | null;
  /** Changes when the preview has re-rendered: the painted stroke's stand-in goes away. */
  renderedUrl: string;
  /** Returns whether the stroke was kept. */
  onStroke: (points: [number, number][], erase: boolean) => boolean;
  onLinear: (g: LinearGradient) => void;
  onRadial: (g: Omit<RadialGradient, 'feather'>) => void;
  onKeystone: (guides: readonly [Guide, Guide]) => void;
}

/** A shape being drawn or dragged, in stage pixels. Radial: centre, end of the first axis, end of the second. */
type Draft = { kind: 'line'; a: Point; b: Point } | { kind: 'ellipse'; c: Point; a: Point; b: Point };
type Grip = 'a' | 'b' | 'c' | 'new';

const GRIP_RADIUS = 12;
const MIN_DRAG = 6;
const TINT = 'var(--pg-tag-red)';

const add = (p: Point, q: Point): Point => ({ x: p.x + q.x, y: p.y + q.y });
const sub = (p: Point, q: Point): Point => ({ x: p.x - q.x, y: p.y - q.y });
const mid = (p: Point, q: Point): Point => ({ x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
const dist = (p: Point, q: Point) => Math.hypot(p.x - q.x, p.y - q.y);

/** Moves one grip of a shape. */
function dragGrip(from: Draft, grip: Grip, start: Point, now: Point): Draft {
  const by = sub(now, start);
  if (from.kind === 'line') {
    if (grip === 'a') return { ...from, a: now };
    if (grip === 'b') return { ...from, b: now };
    return { ...from, a: add(from.a, by), b: add(from.b, by) };
  }
  if (grip === 'c') return { ...from, c: now, a: add(from.a, sub(now, from.c)), b: add(from.b, sub(now, from.c)) };
  // One axis follows the pointer; the other keeps its length, square to it.
  const [held, other] = grip === 'a' ? ([now, from.b] as const) : ([now, from.a] as const);
  const v = sub(held, from.c);
  const len = Math.max(1, Math.hypot(v.x, v.y));
  const keep = dist(other, from.c);
  const sign = grip === 'a' ? 1 : -1;
  const square = add(from.c, { x: ((-v.y * sign) / len) * keep, y: ((v.x * sign) / len) * keep });
  return grip === 'a' ? { ...from, a: held, b: square } : { ...from, b: held, a: square };
}

export const MaskSurface: React.FC<MaskSurfaceProps> = (p) => {
  const { box, tool, recipe, aspect } = p;
  const svgRef = useRef<SVGSVGElement>(null);
  const [cursor, setCursor] = useState<Point | null>(null);
  const [stroke, setStroke] = useState<readonly Point[] | null>(null);
  const [strokeErases, setStrokeErases] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [firstGuide, setFirstGuide] = useState<Draft | null>(null);
  const drag = useRef<{ grip: Grip; start: Point; from: Draft | null } | null>(null);

  useEffect(() => {
    if (!drag.current) setStroke(null);
  }, [p.renderedUrl]);
  useEffect(() => {
    drag.current = null;
    setStroke(null);
    setDraft(null);
    setFirstGuide(null);
  }, [tool]);

  // Stage pixels per unit of source width, from the crop and turns (keystone changes it a little across the photo).
  const turned = turnedAspect(recipe, aspect);
  const perWidth = (box.width / (recipe.crop_w * turned)) * aspect;
  const brushPx = p.radius * perWidth;

  const toFraction = (s: Point): Point => ({ x: (s.x - box.left) / box.width, y: (s.y - box.top) / box.height });
  const toSource = (s: Point): [number, number] => {
    const o = displayToSource(recipe, toFraction(s), aspect);
    return [o.x, o.y];
  };
  const toStage = ([x, y]: readonly [number, number]): Point => {
    const d = sourceToDisplay(recipe, { x, y }, aspect);
    return { x: box.left + d.x * box.width, y: box.top + d.y * box.height };
  };

  const shown = (): Draft | null => {
    if (draft) return draft;
    if (tool === 'linear' && p.mask?.linear) return { kind: 'line', a: toStage(p.mask.linear.start), b: toStage(p.mask.linear.end) };
    if (tool === 'radial' && p.mask?.radial) {
      const { centre: [cx, cy], radius: [rx, ry], angle } = p.mask.radial;
      const [cos, sin] = [Math.cos((angle * Math.PI) / 180), Math.sin((angle * Math.PI) / 180)];
      return {
        kind: 'ellipse',
        c: toStage([cx, cy]),
        a: toStage([cx + rx * cos, cy + rx * sin * aspect]),
        b: toStage([cx - ry * sin, cy + ry * cos * aspect]),
      };
    }
    return null;
  };
  const shape = shown();

  const grips = (s: Draft): readonly [Grip, Point][] =>
    s.kind === 'line' ? [['a', s.a], ['b', s.b], ['c', mid(s.a, s.b)]] : [['c', s.c], ['a', s.a], ['b', s.b]];

  const at = (e: React.PointerEvent): Point => {
    const r = svgRef.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    const s = at(e);
    if (tool === 'brush' || tool === 'eraser') {
      drag.current = { grip: 'new', start: s, from: null };
      // Alt swaps painting and erasing for one stroke.
      setStrokeErases((tool === 'eraser') !== e.altKey);
      setStroke([s]);
      return;
    }
    const hit = tool === 'keystone' || !shape ? undefined : grips(shape).find(([, g]) => dist(g, s) <= GRIP_RADIUS);
    drag.current = { grip: hit ? hit[0] : 'new', start: s, from: hit ? shape : null };
  };

  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const s = at(e);
    setCursor(s);
    const d = drag.current;
    if (!d) return;
    if (tool === 'brush' || tool === 'eraser') {
      const gap = Math.max(1, brushPx * 0.08);
      setStroke((pts) => (pts && dist(pts[pts.length - 1], s) >= gap ? [...pts, s] : pts));
    } else if (d.from) {
      setDraft(dragGrip(d.from, d.grip, d.start, s));
    } else if (dist(d.start, s) >= MIN_DRAG) {
      setDraft(
        tool === 'radial'
          ? { kind: 'ellipse', c: d.start, a: { x: d.start.x + Math.max(2, Math.abs(s.x - d.start.x)), y: d.start.y }, b: { x: d.start.x, y: d.start.y + Math.max(2, Math.abs(s.y - d.start.y)) } }
          : { kind: 'line', a: d.start, b: s },
      );
    }
  };

  const commitShape = (done: Draft) => {
    if (done.kind === 'ellipse') {
      const [c, a, b] = [toSource(done.c), toSource(done.a), toSource(done.b)];
      // In units of the source width, so the two axes compare.
      const axis = (q: [number, number]): Pt => [q[0] - c[0], (q[1] - c[1]) / aspect];
      const [u, v] = [axis(a), axis(b)];
      p.onRadial({ centre: c, radius: [Math.hypot(...u), Math.hypot(...v)], angle: (Math.atan2(u[1], u[0]) * 180) / Math.PI });
    } else if (tool === 'keystone') {
      if (!firstGuide || firstGuide.kind !== 'line') {
        setFirstGuide(done);
        return;
      }
      p.onKeystone([
        [toFraction(firstGuide.a), toFraction(firstGuide.b)],
        [toFraction(done.a), toFraction(done.b)],
      ]);
      setFirstGuide(null);
    } else {
      p.onLinear({ start: toSource(done.a), end: toSource(done.b) });
    }
  };

  const onUp = () => {
    const d = drag.current;
    drag.current = null;
    if (!d) return;
    if (stroke) {
      const pts = strokePoints(stroke.map(toSource), aspect, p.radius);
      if (!p.onStroke(pts, strokeErases)) setStroke(null);
      return;
    }
    if (draft) commitShape(draft);
    setDraft(null);
  };

  const onCancel = () => {
    drag.current = null;
    setStroke(null);
    setDraft(null);
  };

  const brushing = tool === 'brush' || tool === 'eraser';
  return (
    <>
      {p.overlayUrl && (
        <img src={p.overlayUrl} alt="" aria-hidden="true" data-testid="mask-overlay" draggable={false} className="absolute pointer-events-none max-w-none" style={{ ...box }} />
      )}
      {tool && (
        <svg
          ref={svgRef}
          className={`pg-mask-surface ${brushing ? 'is-brush' : ''}`}
          data-testid="mask-surface"
          aria-hidden="true"
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={onUp}
          onPointerCancel={onCancel}
          onPointerLeave={() => setCursor(null)}
        >
          <clipPath id="pg-mask-clip">
            <rect x={box.left} y={box.top} width={box.width} height={box.height} />
          </clipPath>
          {stroke && (
            <polyline
              clipPath="url(#pg-mask-clip)"
              points={[...stroke, stroke[stroke.length - 1]].map((s) => `${s.x},${s.y}`).join(' ')}
              fill="none"
              stroke={strokeErases ? 'var(--pg-text)' : TINT}
              strokeOpacity={0.35}
              strokeWidth={brushPx * 2}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          {firstGuide && <Shape draft={firstGuide} />}
          {shape && <Shape draft={shape} gradient={tool === 'linear'} />}
          {shape && tool !== 'keystone' && grips(shape).map(([id, g]) => <circle key={id} className="pg-mask-grip" data-grip={id} cx={g.x} cy={g.y} r={5} />)}
          {brushing && cursor && (
            <>
              <circle className="pg-mask-line is-under" cx={cursor.x} cy={cursor.y} r={Math.max(2, brushPx)} />
              <circle className="pg-mask-ring" cx={cursor.x} cy={cursor.y} r={Math.max(2, brushPx)} />
              <circle className="pg-mask-ring is-inner" cx={cursor.x} cy={cursor.y} r={(Math.max(2, brushPx) * p.hardness) / 100} />
            </>
          )}
        </svg>
      )}
    </>
  );
};

/** Outline of a line, gradient or ellipse: light over dark, so it shows on any photo. */
const Shape: React.FC<{ draft: Draft; gradient?: boolean }> = ({ draft, gradient }) => {
  if (draft.kind === 'ellipse') {
    const u = sub(draft.a, draft.c);
    const turn = (Math.atan2(u.y, u.x) * 180) / Math.PI;
    const common = { cx: draft.c.x, cy: draft.c.y, rx: dist(draft.a, draft.c), ry: dist(draft.b, draft.c), transform: `rotate(${turn} ${draft.c.x} ${draft.c.y})` };
    return (
      <>
        <ellipse className="pg-mask-line is-under" {...common} />
        <ellipse className="pg-mask-line" {...common} />
      </>
    );
  }
  const { a, b } = draft;
  const len = Math.max(1, dist(a, b));
  const across = { x: (-(b.y - a.y) / len) * 400, y: ((b.x - a.x) / len) * 400 };
  const lines = [[a, b], ...(gradient ? [a, b].map((end) => [sub(end, across), add(end, across)]) : [])];
  return (
    <>
      {['pg-mask-line is-under', 'pg-mask-line'].map((c) =>
        lines.map(([s, e], i) => <line key={`${c}${i}`} className={c} x1={s.x} y1={s.y} x2={e.x} y2={e.y} />),
      )}
    </>
  );
};
