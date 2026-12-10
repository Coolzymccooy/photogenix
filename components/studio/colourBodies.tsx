/** Release 4 Adjust tools with their own bodies: Curve, Colour editor, Black and white and Auto adjust. */
import React, { useRef, useState } from 'react';
import type { EditRecipe } from '../../services/generated/EditRecipe';
import type { HistogramData } from '../../services/generated/HistogramData';
import { getParam, withParam, type ScaleDef } from '../../services/controls/paramRegistry';
import {
  addPoint,
  curvePath,
  CURVE_KEYS,
  editablePoints,
  isStraight,
  movePoint,
  removePoint,
  type CurveChannel,
  type CurvePoint,
} from '../../services/colour/curve';
import { AUTO_PARTS, type AutoPart } from '../../services/colour/autoAdjust';
import { Segmented, SliderRow } from './controls';

type Change = (next: EditRecipe, commit: boolean) => void;

/* ---------- curve ---------- */

const CHANNELS: readonly { value: CurveChannel; label: string }[] = [
  { value: 'rgb', label: 'RGB' },
  { value: 'red', label: 'Red' },
  { value: 'green', label: 'Green' },
  { value: 'blue', label: 'Blue' },
];

const CURVE_STROKE: Record<CurveChannel, string> = {
  rgb: 'var(--pg-text)',
  red: 'var(--pg-tag-red)',
  green: 'var(--pg-tag-green)',
  blue: 'var(--pg-tag-blue)',
};

const BOX = 256;
const HIST_KEY: Record<CurveChannel, keyof Pick<HistogramData, 'luma' | 'r' | 'g' | 'b'>> = { rgb: 'luma', red: 'r', green: 'g', blue: 'b' };

function histogramPath(bins: readonly number[]): string {
  const max = Math.max(1, ...bins.slice(2, 254));
  const ys = bins.map((v, i) => `L${i},${(BOX - Math.min(1, v / max) * BOX * 0.9).toFixed(1)}`);
  return `M0,${BOX} ${ys.join(' ')} L${BOX - 1},${BOX} Z`;
}

/** Recipe with one channel's points; a straight result stores no points, so the engine skips the curve. */
function withCurve(recipe: EditRecipe, channel: CurveChannel, points: readonly CurvePoint[]): EditRecipe {
  const stored = isStraight(points) ? [] : points.map(([x, y]) => [x, y] as [number, number]);
  return { ...recipe, [CURVE_KEYS[channel]]: stored };
}

const to255 = (v: number) => Math.round(v * 255);

export const CurveBody: React.FC<{ recipe: EditRecipe; histogram: HistogramData | null; onChange: Change }> = ({
  recipe,
  histogram,
  onChange,
}) => {
  const [channel, setChannel] = useState<CurveChannel>('rgb');
  const [active, setActive] = useState<number | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const drag = useRef<{ index: number; points: readonly CurvePoint[] } | null>(null);
  const points = editablePoints(recipe[CURVE_KEYS[channel]] as CurvePoint[]);

  const toCurve = (e: React.PointerEvent): CurvePoint => {
    const r = svgRef.current!.getBoundingClientRect();
    return [(e.clientX - r.left) / r.width, 1 - (e.clientY - r.top) / r.height];
  };

  const set = (next: readonly CurvePoint[], commit: boolean) => onChange(withCurve(recipe, channel, next), commit);

  const onPointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    const p = toCurve(e);
    const hit = points.findIndex(([x, y]) => Math.hypot(x - p[0], y - p[1]) < 0.04);
    let index = hit;
    let next = points;
    if (hit < 0) {
      const added = addPoint(points, p);
      if (!added) return;
      index = added.index;
      next = added.points;
      set(next, false);
    }
    setActive(index);
    drag.current = { index, points: next };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const onPointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const d = drag.current;
    if (!d) return;
    const next = movePoint(d.points, d.index, toCurve(e));
    drag.current = { ...d, points: next };
    set(next, false);
  };

  const onPointerUp = () => {
    const d = drag.current;
    drag.current = null;
    if (d) set(d.points, true);
  };

  const onPointKey = (e: React.KeyboardEvent, index: number) => {
    const step = (e.shiftKey ? 10 : 1) / 255;
    const [x, y] = points[index];
    const moves: Record<string, CurvePoint> = {
      ArrowUp: [x, y + step],
      ArrowDown: [x, y - step],
      ArrowLeft: [x - step, y],
      ArrowRight: [x + step, y],
    };
    // Handled keys stop here: the studio also uses arrows (next photo) and Delete (trash photo).
    if (moves[e.key]) {
      e.preventDefault();
      e.stopPropagation();
      set(movePoint(points, index, moves[e.key]), true);
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      set(removePoint(points, index), true);
      setActive(null);
    }
  };

  const shown = active !== null && active < points.length ? points[active] : null;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <Segmented label="Curve channel" value={channel} options={CHANNELS} onChange={(c) => { setChannel(c); setActive(null); }} />
        <span className="pg-caption text-pg-text-3 tabular-nums" aria-live="polite">
          {shown ? `${to255(shown[0])} → ${to255(shown[1])}` : ''}
        </span>
      </div>
      <svg
        ref={svgRef}
        viewBox={`0 0 ${BOX} ${BOX}`}
        preserveAspectRatio="none"
        className="pg-curve"
        role="group"
        aria-label={`${CHANNELS.find((c) => c.value === channel)!.label} curve`}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerUp}
      >
        {histogram && <path d={histogramPath(histogram[HIST_KEY[channel]])} fill="var(--pg-elevated)" />}
        {[0.25, 0.5, 0.75].map((t) => (
          <g key={t} stroke="var(--pg-hairline)" strokeWidth={1}>
            <line x1={t * BOX} y1={0} x2={t * BOX} y2={BOX} />
            <line x1={0} y1={t * BOX} x2={BOX} y2={t * BOX} />
          </g>
        ))}
        <line x1={0} y1={BOX} x2={BOX} y2={0} stroke="var(--pg-hairline-strong)" strokeWidth={1} strokeDasharray="3 3" />
        <path d={curvePath(points, BOX)} fill="none" stroke={CURVE_STROKE[channel]} strokeWidth={1.5} />
        {points.map(([x, y], i) => (
          <circle
            key={`${i}-${x}`}
            cx={x * BOX}
            cy={(1 - y) * BOX}
            r={5}
            tabIndex={0}
            role="button"
            aria-label={`Point ${i + 1}: input ${to255(x)}, output ${to255(y)}`}
            className={`pg-curve-point ${active === i ? 'is-active' : ''}`}
            onFocus={() => setActive(i)}
            onKeyDown={(e) => onPointKey(e, i)}
            onDoubleClick={() => {
              set(removePoint(points, i), true);
              setActive(null);
            }}
          />
        ))}
      </svg>
    </div>
  );
};

/* ---------- colour editor ---------- */

const BANDS: readonly { label: string; swatch: string }[] = [
  { label: 'Red', swatch: 'var(--pg-tag-red)' },
  { label: 'Orange', swatch: 'var(--pg-tag-orange)' },
  { label: 'Yellow', swatch: 'var(--pg-tag-yellow)' },
  { label: 'Green', swatch: 'var(--pg-tag-green)' },
  { label: 'Aqua', swatch: 'var(--pg-tag-aqua)' },
  { label: 'Blue', swatch: 'var(--pg-tag-blue)' },
  { label: 'Purple', swatch: 'var(--pg-tag-purple)' },
  { label: 'Magenta', swatch: 'var(--pg-tag-pink)' },
];

type BandKey = 'hsl_hue' | 'hsl_saturation' | 'hsl_lightness';
const BAND_SLIDERS: readonly { key: BandKey; label: string }[] = [
  { key: 'hsl_hue', label: 'Hue' },
  { key: 'hsl_saturation', label: 'Saturation' },
  { key: 'hsl_lightness', label: 'Lightness' },
];

const bandDef = (key: BandKey, label: string, band: number): ScaleDef =>
  Object.freeze({ id: `adjust.colour_editor.${BANDS[band].label.toLowerCase()}.${key.slice(4)}`, label, min: -100, max: 100, step: 1, fine: 0.1, def: 0, unit: '' });

function withBand(recipe: EditRecipe, key: BandKey, band: number, value: number): EditRecipe {
  const bands = recipe[key].map((v, i) => (i === band ? value : v)) as EditRecipe[BandKey];
  return { ...recipe, [key]: bands };
}

export const ColourEditorBody: React.FC<{ recipe: EditRecipe; onChange: Change }> = ({ recipe, onChange }) => {
  const [band, setBand] = useState(1);
  const edited = (i: number) => BAND_SLIDERS.some(({ key }) => Math.abs(recipe[key][i]) > 0.05);
  return (
    <div className="space-y-1">
      <div className="pg-bands" role="group" aria-label="Colour range">
        {BANDS.map((b, i) => (
          <button
            key={b.label}
            type="button"
            aria-pressed={band === i}
            aria-label={b.label}
            title={b.label}
            className={`pg-band ${band === i ? 'is-active' : ''} ${edited(i) ? 'is-edited' : ''}`}
            onClick={() => setBand(i)}
          >
            <span className="pg-band-swatch" style={{ background: b.swatch }} aria-hidden="true" />
          </button>
        ))}
      </div>
      {BAND_SLIDERS.map(({ key, label }) => {
        const def = bandDef(key, label, band);
        return (
          <SliderRow
            key={def.id}
            def={def}
            context={BANDS[band].label}
            value={recipe[key][band]}
            onInput={(v) => onChange(withBand(recipe, key, band, v), false)}
            onCommit={(v) => onChange(withBand(recipe, key, band, v), true)}
          />
        );
      })}
    </div>
  );
};

/* ---------- black and white ---------- */

export const BW_PARAMS = [
  'adjust.black_white.red',
  'adjust.black_white.yellow',
  'adjust.black_white.green',
  'adjust.black_white.cyan',
  'adjust.black_white.blue',
  'adjust.black_white.magenta',
] as const;

export const BlackWhiteBody: React.FC<{ recipe: EditRecipe; onChange: Change }> = ({ recipe, onChange }) => (
  <div className="space-y-1">
    <label className="pg-row pg-caption text-pg-text-2 cursor-pointer">
      <input
        type="checkbox"
        role="switch"
        className="accent-accent"
        checked={recipe.bw_enabled}
        onChange={(e) => onChange({ ...recipe, bw_enabled: e.target.checked }, true)}
      />
      Enable
    </label>
    {BW_PARAMS.map((id) => {
      const def = getParam(id);
      return (
        <SliderRow
          key={id}
          def={def}
          context="Black and white"
          value={recipe[def.key]}
          disabled={!recipe.bw_enabled}
          onInput={(v) => onChange(withParam(recipe, def, v), false)}
          onCommit={(v) => onChange(withParam(recipe, def, v), true)}
        />
      );
    })}
  </div>
);

/* ---------- auto adjust ---------- */

const PART_LABELS: Record<AutoPart, string> = {
  'white-balance': 'White balance',
  exposure: 'Exposure',
  levels: 'Levels',
};

export const AutoBody: React.FC<{ disabled: boolean; onAuto: (parts: readonly AutoPart[]) => Promise<void> }> = ({ disabled, onAuto }) => {
  const [parts, setParts] = useState<readonly AutoPart[]>(AUTO_PARTS);
  const [busy, setBusy] = useState(false);
  const toggle = (p: AutoPart) => setParts((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-x-2">
        {AUTO_PARTS.map((p) => (
          <label key={p} className="pg-row pg-caption text-pg-text-2 cursor-pointer">
            <input type="checkbox" className="accent-accent" checked={parts.includes(p)} onChange={() => toggle(p)} />
            {PART_LABELS[p]}
          </label>
        ))}
      </div>
      <button
        type="button"
        className="pg-chip-btn is-primary w-full"
        disabled={disabled || busy || parts.length === 0}
        onClick={async () => {
          setBusy(true);
          try {
            await onAuto(parts);
          } finally {
            setBusy(false);
          }
        }}
      >
        {busy ? 'Applying…' : 'Apply'}
      </button>
    </div>
  );
};
