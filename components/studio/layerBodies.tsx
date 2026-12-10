/** Adjust tools for local adjustments: Layers and masks, and Style brushes. */
import React, { useState } from 'react';
import { ArrowDown, ArrowUp, Eye, EyeOff, Image, Pencil, Plus, ScanEye, Trash2, X } from 'lucide-react';
import type { AdjustmentLayer } from '../../services/generated/AdjustmentLayer';
import type { LayerMask } from '../../services/generated/LayerMask';
import type { ScaleDef } from '../../services/controls/paramRegistry';
import type { LayersState } from '../../hooks/useLayers';
import { neutralRange } from '../../services/layers/layers';
import { builtInBrushes, type StyleBrush } from '../../services/layers/styleBrushes';
import type { CursorToolId } from './cursorTools';
import { IconButton, SliderRow } from './controls';
import { InlineName } from './InlineName';

const scale = (id: string, label: string, def: number, min = 0): ScaleDef =>
  Object.freeze({ id: `adjust.layers.${id}`, label, min, max: 100, step: 1, fine: 1, def, unit: '' });

const OPACITY = scale('opacity', 'Opacity', 100);
const SMOOTH = scale('smooth', 'Smooth', 0);
const BRUSH = [
  { key: 'size', def: scale('brush_size', 'Size', 35, 1) },
  { key: 'hardness', def: scale('brush_hardness', 'Hardness', 30) },
  { key: 'flow', def: scale('brush_flow', 'Flow', 100, 1) },
] as const;
const FEATHER = scale('feather', 'Feather', 50);
const RANGE = [
  { key: 'luma_min', def: scale('luma_min', 'Darkest', 0) },
  { key: 'luma_max', def: scale('luma_max', 'Lightest', 100) },
  { key: 'luma_feather', def: scale('luma_fade', 'Fade', 10) },
] as const;
const REACH = scale('colour_reach', 'Colour reach', 30);

const Swatch: React.FC<{ rgb: readonly number[] }> = ({ rgb }) => (
  <span className="pg-swatch" style={{ background: `rgb(${rgb.map(Math.round).join(' ')})` }} aria-hidden="true" />
);

interface LayersBodyProps {
  layers: LayersState;
  list: readonly AdjustmentLayer[];
  cursorTool: CursorToolId;
  hasPhoto: boolean;
  onNeutral: () => void;
}

export const LayersBody: React.FC<LayersBodyProps> = ({ layers: s, list, cursorTool, hasPhoto, onNeutral }) => {
  const brushing = cursorTool === 'brush' || cursorTool === 'eraser';
  return (
    <div>
      <div className="pg-row">
        <button type="button" className="pg-chip-btn flex items-center gap-1" disabled={!hasPhoto} onClick={() => s.add()}>
          <Plus size={13} aria-hidden="true" /> New layer
        </button>
        <span className="flex-1" />
        <IconButton label="Show mask" shortcut="M" active={s.overlayOn} disabled={s.layer === null} onClick={s.toggleOverlay}>
          <ScanEye size={14} />
        </IconButton>
      </div>
      <div role="group" aria-label="Layers">
        {[...list.entries()].reverse().map(([i, l]) => (
          <LayerRow key={i} layer={l} index={i} count={list.length} state={s} />
        ))}
        {list.length > 0 && (
          <div className={`pg-list-row ${s.selected === null ? 'is-active' : ''}`}>
            <span className="inline-flex w-6 justify-center text-pg-text-3" aria-hidden="true">
              <Image size={13} />
            </span>
            <button type="button" className="pg-list-main" aria-pressed={s.selected === null} onClick={() => s.select(null)}>
              Photo
            </button>
          </div>
        )}
      </div>
      {s.layer && s.selected !== null && <LayerSettings key={s.selected} layer={s.layer} index={s.selected} state={s} />}
      {brushing &&
        BRUSH.map(({ key, def }) => (
          <SliderRow key={key} def={def} context="Brush" value={s.brush[key]} onInput={(v) => s.setBrush({ [key]: v })} onCommit={(v) => s.setBrush({ [key]: v })} />
        ))}
      {s.sample && (
        <div className="pg-row" role="group" aria-label="Colour sample">
          <Swatch rgb={s.sample} />
          <span className="pg-readout flex-1 pg-caption text-pg-text-2">{s.sample.join(' ')}</span>
          <button type="button" className="pg-chip-btn" onClick={onNeutral}>
            Set neutral
          </button>
          <button type="button" className="pg-chip-btn" onClick={s.rangeFromSample}>
            Mask colour
          </button>
        </div>
      )}
    </div>
  );
};

const LayerRow: React.FC<{ layer: AdjustmentLayer; index: number; count: number; state: LayersState }> = ({ layer, index, count, state: s }) => {
  const active = s.selected === index;
  return (
    <div className={`pg-list-row ${active ? 'is-active' : ''}`} data-layer={index}>
      <IconButton label={`Show ${layer.name}`} active={layer.enabled} onClick={() => s.update(index, (l) => ({ ...l, enabled: !l.enabled }))}>
        {layer.enabled ? <Eye size={13} /> : <EyeOff size={13} />}
      </IconButton>
      <button type="button" className="pg-list-main" aria-pressed={active} title={layer.name} onClick={() => s.select(index)}>
        <span className={`truncate ${layer.enabled ? '' : 'text-pg-text-3'}`}>{layer.name}</span>
        {layer.opacity < 100 && <span className="pg-list-count">{Math.round(layer.opacity)}%</span>}
      </button>
      {active && (
        <>
          <InlineName
            label={`Rename ${layer.name}`}
            placeholder="Layer name"
            initial={layer.name}
            onSave={(name) => s.update(index, (l) => ({ ...l, name }))}
            trigger={
              <IconButton label={`Rename ${layer.name}`}>
                <Pencil size={13} />
              </IconButton>
            }
          />
          <IconButton label="Move layer up" disabled={index === count - 1} onClick={() => s.move(index, 1)}>
            <ArrowUp size={13} />
          </IconButton>
          <IconButton label="Move layer down" disabled={index === 0} onClick={() => s.move(index, -1)}>
            <ArrowDown size={13} />
          </IconButton>
          <IconButton label="Delete layer" onClick={() => s.remove(index)}>
            <Trash2 size={13} />
          </IconButton>
        </>
      )}
    </div>
  );
};

const LayerSettings: React.FC<{ layer: AdjustmentLayer; index: number; state: LayersState }> = ({ layer, index, state: s }) => {
  const { mask } = layer;
  const { range } = mask;
  const [rangeOpen, setRangeOpen] = useState(false);
  const ranged = range.luma_min > 0 || range.luma_max < 100 || range.colour !== null;
  const setMask = (change: Partial<LayerMask>, commit = true) => s.update(index, (l) => ({ ...l, mask: { ...l.mask, ...change } }), commit);
  const setRange = (change: Partial<LayerMask['range']>, commit = true) => setMask({ range: { ...range, ...change } }, commit);
  const row = (def: ScaleDef, value: number, set: (v: number, commit: boolean) => void) => (
    <SliderRow key={def.id} def={def} context="Layer" value={value} onInput={(v) => set(v, false)} onCommit={(v) => set(v, true)} />
  );
  const chip = (label: string, pressed: boolean, onClick: () => void) => (
    <button type="button" className={`pg-chip-btn ${pressed ? 'is-active' : ''}`} aria-pressed={pressed} onClick={onClick}>
      {label}
    </button>
  );
  const radial = mask.radial;
  return (
    <div className="mt-1">
      {row(OPACITY, layer.opacity, (opacity, commit) => s.update(index, (l) => ({ ...l, opacity }), commit))}
      {row(SMOOTH, layer.adjust.smooth, (smooth, commit) => s.update(index, (l) => ({ ...l, adjust: { ...l.adjust, smooth } }), commit))}
      {radial && row(FEATHER, radial.feather, (feather, commit) => setMask({ radial: { ...radial, feather } }, commit))}
      <div className="pg-row" role="group" aria-label="Mask">
        {chip('Fill', mask.fill, () => setMask({ fill: !mask.fill }))}
        {chip('Invert', mask.invert, () => setMask({ invert: !mask.invert }))}
        {chip('Range', rangeOpen || ranged, () => (ranged ? setRange(neutralRange()) : setRangeOpen(!rangeOpen)))}
        <button type="button" className="pg-chip-btn" onClick={() => s.clearMask(index)}>
          Clear
        </button>
      </div>
      {(rangeOpen || ranged) && RANGE.map(({ key, def }) => row(def, range[key], (v, commit) => setRange({ [key]: v }, commit)))}
      {range.colour && (
        <>
          <div className="pg-row">
            <span className="pg-row-label">Colour</span>
            <Swatch rgb={range.colour.map((v) => v * 255)} />
            <span className="flex-1" />
            <IconButton label="Remove colour" onClick={() => setRange({ colour: null })}>
              <X size={13} />
            </IconButton>
          </div>
          {row(REACH, range.colour_tolerance, (colour_tolerance, commit) => setRange({ colour_tolerance }, commit))}
        </>
      )}
    </div>
  );
};

interface StyleBrushesProps {
  layers: LayersState;
  hasPhoto: boolean;
  onArm: (b: StyleBrush) => void;
}

export const StyleBrushesBody: React.FC<StyleBrushesProps> = ({ layers: s, hasPhoto, onArm }) => (
  <div className="space-y-1">
    <div className="grid grid-cols-3 gap-1" role="group" aria-label="Style brushes">
      {[...builtInBrushes(), ...s.customBrushes].map((b) => {
        const active = s.armed?.name === b.name;
        return (
          <span key={`${b.custom}-${b.name}`} className="flex min-w-0">
            <button
              type="button"
              className={`pg-chip-btn flex-1 min-w-0 truncate text-left ${active ? 'is-active' : ''}`}
              aria-pressed={active}
              disabled={!hasPhoto}
              title={b.name}
              onClick={() => onArm(b)}
            >
              {b.name}
            </button>
            {b.custom && (
              <IconButton label={`Delete ${b.name} brush`} onClick={() => s.deleteBrush(b.name)}>
                <X size={13} />
              </IconButton>
            )}
          </span>
        );
      })}
    </div>
    {s.layer && (
      <div className="pg-row">
        <InlineName
          label="Save layer as brush"
          placeholder="Brush name"
          initial={s.layer.name}
          onSave={s.saveBrush}
          trigger={
            <button type="button" className="pg-chip-btn">
              Save as brush
            </button>
          }
        />
      </div>
    )}
  </div>
);
