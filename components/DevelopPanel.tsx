import React, { useMemo, useState } from 'react';
import type { EditRecipe } from '../services/generated/EditRecipe';
import type { HistogramData } from '../services/generated/HistogramData';
import {
  DEVELOP_PRESETS,
  applyPresetToRecipe,
  type AdjustmentGroupId,
} from '../services/developPresets';
import { createDefaultRecipe } from '../services/variantManager';
import { Button } from './ui/Button';
import {
  Copy,
  ClipboardPaste,
  RotateCcw,
  RotateCw,
  FlipHorizontal2,
  FlipVertical2,
  Undo2,
  Redo2,
} from 'lucide-react';

interface DevelopPanelProps {
  recipe: EditRecipe;
  histogram: HistogramData | null;
  canUndo: boolean;
  canRedo: boolean;
  hasCopiedAdjustments: boolean;
  selectedCount: number;
  engineMs: number | null;
  sourceAspect?: number | null;
  onChangeRecipe: (next: EditRecipe, commitHistory: boolean) => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  onCopyAdjustments: () => void;
  onApplyAdjustments: (groups: readonly AdjustmentGroupId[], applyToAllSelected: boolean) => void;
}

const DEFAULT_RECIPE = createDefaultRecipe();

function buildChannelPath(bins: readonly number[], maxVal: number): string {
  if (!bins.length || maxVal <= 0) return 'M0,64 L256,64 Z';
  const step = 4;
  const pts: string[] = [];
  for (let i = 0; i < 256; i += step) {
    let sum = 0;
    for (let j = 0; j < step && i + j < 256; j += 1) {
      sum += bins[i + j];
    }
    const avg = sum / step;
    const y = 64 - Math.min(60, (avg / maxVal) * 58);
    pts.push(`${i},${y.toFixed(1)}`);
  }
  return `M0,64 L${pts.join(' L')} L256,64 Z`;
}

interface SliderRowProps {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit?: string;
  defaultValue: number;
  onInput: (val: number) => void;
  onCommit: (val: number) => void;
}

const SliderRow: React.FC<SliderRowProps> = ({
  id,
  label,
  value,
  min,
  max,
  step,
  unit = '',
  defaultValue,
  onInput,
  onCommit,
}) => {
  const modified = Math.abs(value - defaultValue) > 1e-4;
  const formatted =
    unit === 'K'
      ? `${Math.round(value)} K`
      : unit === 'EV'
        ? `${value > 0 ? '+' : ''}${value.toFixed(2)}`
        : unit === '°'
          ? `${value > 0 ? '+' : ''}${value.toFixed(1)}°`
          : `${min < 0 && value > 0 ? '+' : ''}${Math.round(value)}${unit}`;

  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-xs">
        <label htmlFor={id} className="text-pg-text-2 flex items-center gap-1.5">
          <span>{label}</span>
          {modified && <span className="w-1.5 h-1.5 rounded-full bg-accent-line" />}
        </label>
        <button
          type="button"
          onClick={() => onCommit(defaultValue)}
          title={`Reset ${label}`}
          className="font-mono text-[11px] tabular-nums text-pg-text hover:text-accent-line"
        >
          {formatted}
        </button>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onInput(Number(e.target.value))}
        onMouseUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        onTouchEnd={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        onKeyUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        className="w-full h-3.5 accent-accent cursor-pointer"
      />
    </div>
  );
};

export const DevelopPanel: React.FC<DevelopPanelProps> = ({
  recipe,
  histogram,
  canUndo,
  canRedo,
  hasCopiedAdjustments,
  selectedCount,
  engineMs,
  sourceAspect = null,
  onChangeRecipe,
  onUndo,
  onRedo,
  onReset,
  onCopyAdjustments,
  onApplyAdjustments,
}) => {
  const [applyGroups, setApplyGroups] = useState<AdjustmentGroupId[]>([
    'wb',
    'exposure',
    'hdr',
    'colour',
    'detail',
  ]);
  const [showCopyPicker, setShowCopyPicker] = useState(false);

  const histPaths = useMemo(() => {
    if (!histogram) return null;
    // Ignore extreme bins (0 and 255) for vertical scaling so peaks remain legible
    const interiorMax = Math.max(
      1,
      ...histogram.r.slice(2, 254),
      ...histogram.g.slice(2, 254),
      ...histogram.b.slice(2, 254)
    );
    return {
      r: buildChannelPath(histogram.r, interiorMax),
      g: buildChannelPath(histogram.g, interiorMax),
      b: buildChannelPath(histogram.b, interiorMax),
      luma: buildChannelPath(histogram.luma, interiorMax),
    };
  }, [histogram]);

  const updateField = <K extends keyof EditRecipe>(
    key: K,
    val: EditRecipe[K],
    commit: boolean
  ) => {
    onChangeRecipe({ ...recipe, [key]: val }, commit);
  };

  const applyAspectCrop = (ratio: number | null) => {
    if (!ratio) {
      onChangeRecipe({ ...recipe, crop_x: 0, crop_y: 0, crop_w: 1, crop_h: 1 }, true);
      return;
    }
    const baseAspect = sourceAspect && Number.isFinite(sourceAspect) && sourceAspect > 0 ? sourceAspect : 1.5;
    const rotated = (((recipe.rotate_90_steps % 4) + 4) % 4) % 2 === 1;
    const srcAspect = rotated ? 1 / baseAspect : baseAspect;
    if (ratio >= srcAspect) {
      const h = Math.max(0.2, Math.min(1, srcAspect / ratio));
      onChangeRecipe({ ...recipe, crop_x: 0, crop_y: (1 - h) / 2, crop_w: 1, crop_h: h }, true);
    } else {
      const w = Math.max(0.2, Math.min(1, ratio / srcAspect));
      onChangeRecipe({ ...recipe, crop_x: (1 - w) / 2, crop_y: 0, crop_w: w, crop_h: 1 }, true);
    }
  };

  const toggleGroup = (g: AdjustmentGroupId) => {
    setApplyGroups((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  };

  return (
    <div className="flex flex-col h-full bg-pane text-pg-text overflow-hidden">
      <div className="px-3 py-2 border-b border-line flex items-center justify-between shrink-0">
        <span className="text-[13px] font-semibold">Develop</span>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo recipe change"
            className="w-7 h-7 flex items-center justify-center rounded-sm text-pg-text-2 hover:bg-elevated hover:text-pg-text disabled:opacity-35"
          >
            <Undo2 size={14} />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo recipe change"
            className="w-7 h-7 flex items-center justify-center rounded-sm text-pg-text-2 hover:bg-elevated hover:text-pg-text disabled:opacity-35"
          >
            <Redo2 size={14} />
          </button>
          <Button variant="ghost" size="sm" onClick={onReset}>
            Reset
          </Button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-4">
        {/* Live Rust/WASM RGB Histogram */}
        <div className="p-2 bg-sunken border border-line rounded-sm space-y-1.5">
          <svg
            viewBox="0 0 256 64"
            preserveAspectRatio="none"
            className="w-full h-16 block"
            aria-label="RGB Histogram"
          >
            {histPaths ? (
              <>
                <path d={histPaths.r} fill="rgba(220, 82, 82, 0.38)" />
                <path d={histPaths.g} fill="rgba(92, 201, 123, 0.38)" />
                <path d={histPaths.b} fill="rgba(78, 184, 196, 0.38)" />
                <path d={histPaths.luma} fill="none" stroke="rgba(242,242,242,0.65)" strokeWidth="1" />
              </>
            ) : (
              <line x1="0" y1="62" x2="256" y2="62" stroke="#383838" strokeWidth="1" />
            )}
          </svg>
          <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-pg-text-3">
            <span>
              {histogram ? `Shadows ${histogram.clipped_shadows}` : '16-bit linear'}
            </span>
            <span>
              {engineMs !== null ? `${engineMs} ms` : 'Rust engine'}
            </span>
            <span className={histogram && histogram.clipped_highlights > 0 ? 'text-warn' : ''}>
              {histogram ? `Clips ${histogram.clipped_highlights}` : 'Ready'}
            </span>
          </div>
        </div>

        {/* Presets */}
        <section className="space-y-2 pb-3 border-b border-line">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-pg-text-2">Presets</span>
            <span className="text-[11px] text-pg-text-3">Local · 0 cr</span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {DEVELOP_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => onChangeRecipe(applyPresetToRecipe(recipe, preset), true)}
                className="h-7 px-2 rounded-sm bg-sunken border border-line hover:border-accent-line hover:bg-elevated text-left text-[11px] text-pg-text truncate transition-colors"
              >
                {preset.name}
              </button>
            ))}
          </div>
        </section>

        {/* Copy / Apply Adjustments */}
        <section className="space-y-2 pb-3 border-b border-line">
          <div className="flex items-center gap-1.5">
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              icon={<Copy size={12} />}
              onClick={onCopyAdjustments}
            >
              Copy
            </Button>
            <Button
              variant="secondary"
              size="sm"
              className="flex-1"
              icon={<ClipboardPaste size={12} />}
              disabled={!hasCopiedAdjustments}
              onClick={() => setShowCopyPicker((v) => !v)}
            >
              Apply{selectedCount > 1 ? ` (${selectedCount})` : ''}
            </Button>
          </div>
          {showCopyPicker && hasCopiedAdjustments && (
            <div className="p-2 bg-sunken border border-line rounded-sm space-y-2">
              <div className="grid grid-cols-2 gap-1 text-[11px] text-pg-text-2">
                {(['wb', 'exposure', 'hdr', 'colour', 'detail', 'geometry'] as AdjustmentGroupId[]).map(
                  (g) => (
                    <label key={g} className="flex items-center gap-1.5 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={applyGroups.includes(g)}
                        onChange={() => toggleGroup(g)}
                        className="accent-accent"
                      />
                      <span>
                        {
                          {
                            wb: 'White balance',
                            exposure: 'Exposure',
                            hdr: 'HDR',
                            colour: 'Colour',
                            detail: 'Detail',
                            geometry: 'Geometry',
                          }[g]
                        }
                      </span>
                    </label>
                  )
                )}
              </div>
              <Button
                variant="primary"
                size="sm"
                className="w-full"
                disabled={applyGroups.length === 0}
                onClick={() => {
                  onApplyAdjustments(applyGroups, selectedCount > 1);
                  setShowCopyPicker(false);
                }}
              >
                {selectedCount > 1 ? `Apply to ${selectedCount} selected` : 'Apply to photo'}
              </Button>
            </div>
          )}
        </section>

        {/* White Balance */}
        <section className="space-y-2.5 pb-3 border-b border-line">
          <span className="text-xs font-semibold text-pg-text-2 block">White balance</span>
          <SliderRow
            id="dev-temp"
            label="Temperature"
            value={recipe.temperature_k}
            min={2000}
            max={12000}
            step={50}
            unit="K"
            defaultValue={DEFAULT_RECIPE.temperature_k}
            onInput={(v) => updateField('temperature_k', v, false)}
            onCommit={(v) => updateField('temperature_k', v, true)}
          />
          <SliderRow
            id="dev-tint"
            label="Tint"
            value={recipe.tint}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.tint}
            onInput={(v) => updateField('tint', v, false)}
            onCommit={(v) => updateField('tint', v, true)}
          />
        </section>

        {/* Exposure & HDR */}
        <section className="space-y-2.5 pb-3 border-b border-line">
          <span className="text-xs font-semibold text-pg-text-2 block">Exposure & HDR</span>
          <SliderRow
            id="dev-exp"
            label="Exposure"
            value={recipe.exposure_ev}
            min={-3}
            max={3}
            step={0.05}
            unit="EV"
            defaultValue={DEFAULT_RECIPE.exposure_ev}
            onInput={(v) => updateField('exposure_ev', v, false)}
            onCommit={(v) => updateField('exposure_ev', v, true)}
          />
          <SliderRow
            id="dev-contrast"
            label="Contrast"
            value={recipe.contrast}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.contrast}
            onInput={(v) => updateField('contrast', v, false)}
            onCommit={(v) => updateField('contrast', v, true)}
          />
          <SliderRow
            id="dev-highlights"
            label="Highlights"
            value={recipe.highlights}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.highlights}
            onInput={(v) => updateField('highlights', v, false)}
            onCommit={(v) => updateField('highlights', v, true)}
          />
          <SliderRow
            id="dev-shadows"
            label="Shadows"
            value={recipe.shadows}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.shadows}
            onInput={(v) => updateField('shadows', v, false)}
            onCommit={(v) => updateField('shadows', v, true)}
          />
          <SliderRow
            id="dev-whites"
            label="Whites"
            value={recipe.whites}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.whites}
            onInput={(v) => updateField('whites', v, false)}
            onCommit={(v) => updateField('whites', v, true)}
          />
          <SliderRow
            id="dev-blacks"
            label="Blacks"
            value={recipe.blacks}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.blacks}
            onInput={(v) => updateField('blacks', v, false)}
            onCommit={(v) => updateField('blacks', v, true)}
          />
        </section>

        {/* Colour & Detail */}
        <section className="space-y-2.5 pb-3 border-b border-line">
          <span className="text-xs font-semibold text-pg-text-2 block">Colour & detail</span>
          <SliderRow
            id="dev-sat"
            label="Saturation"
            value={recipe.saturation}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.saturation}
            onInput={(v) => updateField('saturation', v, false)}
            onCommit={(v) => updateField('saturation', v, true)}
          />
          <SliderRow
            id="dev-vib"
            label="Vibrance"
            value={recipe.vibrance}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.vibrance}
            onInput={(v) => updateField('vibrance', v, false)}
            onCommit={(v) => updateField('vibrance', v, true)}
          />
          <SliderRow
            id="dev-clarity"
            label="Clarity"
            value={recipe.clarity}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.clarity}
            onInput={(v) => updateField('clarity', v, false)}
            onCommit={(v) => updateField('clarity', v, true)}
          />
          <SliderRow
            id="dev-dehaze"
            label="Dehaze"
            value={recipe.dehaze}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.dehaze}
            onInput={(v) => updateField('dehaze', v, false)}
            onCommit={(v) => updateField('dehaze', v, true)}
          />
          <SliderRow
            id="dev-sharpen"
            label="Sharpening"
            value={recipe.sharpen}
            min={0}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.sharpen}
            onInput={(v) => updateField('sharpen', v, false)}
            onCommit={(v) => updateField('sharpen', v, true)}
          />
          <SliderRow
            id="dev-denoise"
            label="Noise reduction"
            value={recipe.denoise}
            min={0}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.denoise}
            onInput={(v) => updateField('denoise', v, false)}
            onCommit={(v) => updateField('denoise', v, true)}
          />
          <SliderRow
            id="dev-vig"
            label="Vignette"
            value={recipe.vignette}
            min={-100}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.vignette}
            onInput={(v) => updateField('vignette', v, false)}
            onCommit={(v) => updateField('vignette', v, true)}
          />
          <SliderRow
            id="dev-grain"
            label="Film grain"
            value={recipe.grain}
            min={0}
            max={100}
            step={1}
            defaultValue={DEFAULT_RECIPE.grain}
            onInput={(v) => updateField('grain', v, false)}
            onCommit={(v) => updateField('grain', v, true)}
          />
        </section>

        {/* Crop, Rotate & Keystone */}
        <section className="space-y-2.5">
          <span className="text-xs font-semibold text-pg-text-2 block">Crop & geometry</span>
          <div className="grid grid-cols-4 gap-1">
            <button
              type="button"
              onClick={() => updateField('rotate_90_steps', (recipe.rotate_90_steps + 3) % 4, true)}
              aria-label="Rotate 90 degrees left"
              className="h-7 flex items-center justify-center rounded-sm bg-sunken border border-line hover:bg-elevated text-pg-text-2 hover:text-pg-text"
            >
              <RotateCcw size={13} />
            </button>
            <button
              type="button"
              onClick={() => updateField('rotate_90_steps', (recipe.rotate_90_steps + 1) % 4, true)}
              aria-label="Rotate 90 degrees right"
              className="h-7 flex items-center justify-center rounded-sm bg-sunken border border-line hover:bg-elevated text-pg-text-2 hover:text-pg-text"
            >
              <RotateCw size={13} />
            </button>
            <button
              type="button"
              aria-pressed={recipe.flip_h}
              onClick={() => updateField('flip_h', !recipe.flip_h, true)}
              aria-label="Flip horizontal"
              className={`h-7 flex items-center justify-center rounded-sm border ${
                recipe.flip_h
                  ? 'bg-accent-tint border-accent-line text-accent-line'
                  : 'bg-sunken border-line text-pg-text-2 hover:bg-elevated'
              }`}
            >
              <FlipHorizontal2 size={13} />
            </button>
            <button
              type="button"
              aria-pressed={recipe.flip_v}
              onClick={() => updateField('flip_v', !recipe.flip_v, true)}
              aria-label="Flip vertical"
              className={`h-7 flex items-center justify-center rounded-sm border ${
                recipe.flip_v
                  ? 'bg-accent-tint border-accent-line text-accent-line'
                  : 'bg-sunken border-line text-pg-text-2 hover:bg-elevated'
              }`}
            >
              <FlipVertical2 size={13} />
            </button>
          </div>
          <div className="grid grid-cols-4 gap-1 text-[11px]">
            {[
              { label: 'Full', ratio: null },
              { label: '1:1', ratio: 1 },
              { label: '4:5', ratio: 0.8 },
              { label: '16:9', ratio: 16 / 9 },
            ].map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() => applyAspectCrop(item.ratio)}
                className="h-7 rounded-sm bg-sunken border border-line hover:border-accent-line text-pg-text-2 hover:text-pg-text"
              >
                {item.label}
              </button>
            ))}
          </div>
          <SliderRow
            id="dev-rot"
            label="Straighten"
            value={recipe.rotation_deg}
            min={-45}
            max={45}
            step={0.5}
            unit="°"
            defaultValue={0}
            onInput={(v) => updateField('rotation_deg', v, false)}
            onCommit={(v) => updateField('rotation_deg', v, true)}
          />
          <SliderRow
            id="dev-kv"
            label="Keystone vertical"
            value={recipe.keystone_v}
            min={-50}
            max={50}
            step={1}
            defaultValue={0}
            onInput={(v) => updateField('keystone_v', v, false)}
            onCommit={(v) => updateField('keystone_v', v, true)}
          />
          <SliderRow
            id="dev-kh"
            label="Keystone horizontal"
            value={recipe.keystone_h}
            min={-50}
            max={50}
            step={1}
            defaultValue={0}
            onInput={(v) => updateField('keystone_h', v, false)}
            onCommit={(v) => updateField('keystone_h', v, true)}
          />
        </section>
      </div>
    </div>
  );
};
