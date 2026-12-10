/** Bodies of the tools that are more than a list of sliders. */
import React, { useMemo, useState } from 'react';
import { FlipHorizontal2, FlipVertical2, RotateCcw, RotateCw } from 'lucide-react';
import type { EditRecipe } from '../../services/generated/EditRecipe';
import type { HistogramData } from '../../services/generated/HistogramData';
import { DEVELOP_PRESETS, applyPresetToRecipe, type AdjustmentGroupId } from '../../services/developPresets';
import { IconButton, Segmented } from './controls';

export function BaseCurveBody({ recipe, onChange }: { recipe: EditRecipe; onChange: (recipe: EditRecipe) => void }) {
  return (
    <Segmented<EditRecipe['base_curve']>
      label="Base curve"
      value={recipe.base_curve}
      options={[{ value: 'auto', label: 'Auto' }, { value: 'linear', label: 'Linear' }]}
      onChange={(base_curve) => onChange({ ...recipe, base_curve })}
    />
  );
}

/* ---------- histogram ---------- */

function channelPath(bins: readonly number[], maxVal: number): string {
  if (!bins.length || maxVal <= 0) return 'M0,64 L256,64 Z';
  const pts: string[] = [];
  for (let i = 0; i < 256; i += 2) {
    const avg = ((bins[i] ?? 0) + (bins[i + 1] ?? 0)) / 2;
    pts.push(`${i},${(64 - Math.min(62, (avg / maxVal) * 60)).toFixed(1)}`);
  }
  return `M0,64 L${pts.join(' L')} L256,64 Z`;
}

interface HistogramBodyProps {
  histogram: HistogramData | null;
  captureInfo: readonly string[];
}

export const HistogramBody: React.FC<HistogramBodyProps> = ({ histogram, captureInfo }) => {
  const paths = useMemo(() => {
    if (!histogram) return null;
    const max = Math.max(1, ...histogram.r.slice(2, 254), ...histogram.g.slice(2, 254), ...histogram.b.slice(2, 254));
    return {
      r: channelPath(histogram.r, max),
      g: channelPath(histogram.g, max),
      b: channelPath(histogram.b, max),
      l: channelPath(histogram.luma, max),
    };
  }, [histogram]);
  return (
    <div>
      <svg viewBox="0 0 256 64" preserveAspectRatio="none" className="block w-full h-16" role="img" aria-label="RGB histogram">
        {paths ? (
          <>
            <path d={paths.r} fill="var(--pg-tag-red)" fillOpacity={0.35} />
            <path d={paths.g} fill="var(--pg-tag-green)" fillOpacity={0.35} />
            <path d={paths.b} fill="var(--pg-tag-blue)" fillOpacity={0.35} />
            <path d={paths.l} fill="none" stroke="var(--pg-text-2)" strokeWidth={1} />
          </>
        ) : (
          <line x1={0} y1={63} x2={256} y2={63} stroke="var(--pg-hairline)" />
        )}
      </svg>
      <div className="flex justify-between pg-caption text-pg-text-3 tabular-nums mt-1">
        {captureInfo.map((c) => (
          <span key={c}>{c}</span>
        ))}
        {histogram && (
          <span className={histogram.clipped_highlights > 0 ? 'text-warn' : ''} title="Clipped highlight pixels">
            Clip {histogram.clipped_highlights}
          </span>
        )}
      </div>
    </div>
  );
};

/* ---------- presets ---------- */

export const PresetsBody: React.FC<{ recipe: EditRecipe; onApply: (r: EditRecipe) => void }> = ({ recipe, onApply }) => (
  <div className="grid grid-cols-2 gap-1">
    {DEVELOP_PRESETS.map((preset) => (
      <button key={preset.id} type="button" className="pg-chip-btn text-left truncate" onClick={() => onApply(applyPresetToRecipe(recipe, preset))}>
        {preset.name}
      </button>
    ))}
  </div>
);

/* ---------- copy and apply ---------- */

const GROUPS: readonly { id: AdjustmentGroupId; label: string }[] = [
  { id: 'wb', label: 'White balance' },
  { id: 'exposure', label: 'Exposure' },
  { id: 'hdr', label: 'HDR' },
  { id: 'colour', label: 'Colour' },
  { id: 'levels-curve', label: 'Levels and curve' },
  { id: 'colour-tools', label: 'Colour editor' },
  { id: 'detail', label: 'Detail' },
  { id: 'geometry', label: 'Geometry' },
];

interface CopyApplyProps {
  hasCopied: boolean;
  selectedCount: number;
  onCopy: () => void;
  onApply: (groups: readonly AdjustmentGroupId[], toAllSelected: boolean) => void;
}

export const CopyApplyBody: React.FC<CopyApplyProps> = ({ hasCopied, selectedCount, onCopy, onApply }) => {
  const [groups, setGroups] = useState<readonly AdjustmentGroupId[]>(['wb', 'exposure', 'hdr', 'colour', 'levels-curve', 'colour-tools', 'detail']);
  const toggle = (g: AdjustmentGroupId) => setGroups((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  return (
    <div className="space-y-1">
      <div className="grid grid-cols-2 gap-x-2">
        {GROUPS.map((g) => (
          <label key={g.id} className="pg-row pg-caption text-pg-text-2 cursor-pointer">
            <input type="checkbox" className="accent-accent" checked={groups.includes(g.id)} onChange={() => toggle(g.id)} />
            {g.label}
          </label>
        ))}
      </div>
      <div className="flex gap-1">
        <button type="button" className="pg-chip-btn flex-1" onClick={onCopy} title="Copy adjustments (⌘⇧C)">
          Copy
        </button>
        <button
          type="button"
          className="pg-chip-btn flex-1"
          disabled={!hasCopied || groups.length === 0}
          onClick={() => onApply(groups, selectedCount > 1)}
          title="Apply adjustments (⌘⇧V)"
        >
          {selectedCount > 1 ? `Apply to ${selectedCount}` : 'Apply'}
        </button>
      </div>
    </div>
  );
};

/* ---------- crop ---------- */

const RATIOS: readonly { label: string; ratio: number | null }[] = [
  { label: 'Original', ratio: null },
  { label: '1:1', ratio: 1 },
  { label: '4:5', ratio: 0.8 },
  { label: '2:3', ratio: 2 / 3 },
  { label: '3:2', ratio: 1.5 },
  { label: '16:9', ratio: 16 / 9 },
];

export function cropForRatio(recipe: EditRecipe, ratio: number | null, sourceAspect: number | null): EditRecipe {
  if (!ratio) return { ...recipe, crop_x: 0, crop_y: 0, crop_w: 1, crop_h: 1 };
  const base = sourceAspect && Number.isFinite(sourceAspect) && sourceAspect > 0 ? sourceAspect : 1.5;
  const rotated = (((recipe.rotate_90_steps % 4) + 4) % 4) % 2 === 1;
  const src = rotated ? 1 / base : base;
  if (ratio >= src) {
    const h = Math.max(0.2, Math.min(1, src / ratio));
    return { ...recipe, crop_x: 0, crop_y: (1 - h) / 2, crop_w: 1, crop_h: h };
  }
  const w = Math.max(0.2, Math.min(1, ratio / src));
  return { ...recipe, crop_x: (1 - w) / 2, crop_y: 0, crop_w: w, crop_h: 1 };
}

export const CropBody: React.FC<{ recipe: EditRecipe; sourceAspect: number | null; onChange: (r: EditRecipe) => void }> = ({
  recipe,
  sourceAspect,
  onChange,
}) => (
  <div className="pg-row flex-wrap">
    <span className="pg-row-label">Ratio</span>
    {RATIOS.map((r) => (
      <button key={r.label} type="button" className="pg-chip-btn" onClick={() => onChange(cropForRatio(recipe, r.ratio, sourceAspect))}>
        {r.label}
      </button>
    ))}
  </div>
);

/* ---------- rotation and flip ---------- */

export const RotationButtons: React.FC<{ recipe: EditRecipe; onChange: (r: EditRecipe) => void }> = ({ recipe, onChange }) => (
  <div className="pg-row">
    <span className="pg-row-label">Rotate</span>
    <IconButton label="Rotate left" shortcut="⌘[" onClick={() => onChange({ ...recipe, rotate_90_steps: (recipe.rotate_90_steps + 3) % 4 })}>
      <RotateCcw size={15} />
    </IconButton>
    <IconButton label="Rotate right" shortcut="⌘]" onClick={() => onChange({ ...recipe, rotate_90_steps: (recipe.rotate_90_steps + 1) % 4 })}>
      <RotateCw size={15} />
    </IconButton>
    <IconButton label="Flip horizontal" active={recipe.flip_h} onClick={() => onChange({ ...recipe, flip_h: !recipe.flip_h })}>
      <FlipHorizontal2 size={15} />
    </IconButton>
    <IconButton label="Flip vertical" active={recipe.flip_v} onClick={() => onChange({ ...recipe, flip_v: !recipe.flip_v })}>
      <FlipVertical2 size={15} />
    </IconButton>
  </div>
);
