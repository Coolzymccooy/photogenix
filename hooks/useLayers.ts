/** State of the local adjustment tools: the selected layer, the brush, the armed style brush, the colour sample, and the mask overlay. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CursorToolId } from '../components/studio/cursorTools';
import { announceValue } from '../components/studio/controls';
import type { EditRecipe } from '../services/generated/EditRecipe';
import type { LinearGradient } from '../services/generated/LinearGradient';
import type { RadialGradient } from '../services/generated/RadialGradient';
import { layerMaskUnified } from '../services/engineClient';
import {
  addLayer,
  emptyMask,
  isNeutral,
  MAX_STROKES,
  moveLayer,
  neutralRange,
  newLayer,
  nextLayerName,
  removeLayer,
  updateLayer,
  updateMask,
} from '../services/layers/layers';
import { loadCustomBrushes, storeCustomBrushes, withCustomBrush, type StyleBrush } from '../services/layers/styleBrushes';
import { maskToUrl } from '../services/layers/maskImage';
import type { AdjustmentLayer } from '../services/generated/AdjustmentLayer';

export interface BrushSettings {
  /** 1-100; the radius is a share of the photo's width (`brushRadius`). */
  readonly size: number;
  readonly hardness: number;
  readonly flow: number;
}

const BRUSH_KEY = 'pg.brush.v1';
const DEFAULT_BRUSH: BrushSettings = { size: 35, hardness: 30, flow: 100 };
const MASK_TOOLS: ReadonlySet<CursorToolId> = new Set(['brush', 'eraser', 'linear', 'radial']);

/** Squared, so small brushes are easy to set. */
export const brushRadius = (b: BrushSettings) => Math.max(0.002, 0.25 * (b.size / 100) ** 2 + 0.05 * (b.size / 100));

function loadBrush(): BrushSettings {
  try {
    const saved = JSON.parse(localStorage.getItem(BRUSH_KEY) ?? '{}') as Partial<BrushSettings>;
    const ok = (v: unknown, lo: number): v is number => typeof v === 'number' && v >= lo && v <= 100;
    return {
      size: ok(saved.size, 1) ? saved.size : DEFAULT_BRUSH.size,
      hardness: ok(saved.hardness, 0) ? saved.hardness : DEFAULT_BRUSH.hardness,
      flow: ok(saved.flow, 1) ? saved.flow : DEFAULT_BRUSH.flow,
    };
  } catch {
    return DEFAULT_BRUSH;
  }
}

interface Options {
  recipe: EditRecipe;
  photoId: string | undefined;
  cursorTool: CursorToolId;
  onChange: (next: EditRecipe, commit: boolean) => void;
  /** Bytes the preview renders from. `null` while there is no photo. */
  previewBytes: (() => Promise<Uint8Array>) | null;
}

export function useLayers({ recipe, photoId, cursorTool, onChange, previewBytes }: Options) {
  const [picked, setPicked] = useState<number | null>(null);
  const [brush, setBrushState] = useState<BrushSettings>(loadBrush);
  const [armed, setArmed] = useState<StyleBrush | null>(null);
  const [customBrushes, setCustomBrushes] = useState(loadCustomBrushes);
  const [sample, setSample] = useState<readonly [number, number, number] | null>(null);
  const [overlay, setOverlay] = useState<'auto' | 'on' | 'off'>('auto');

  // Undo can take the selected layer away.
  const selected = picked !== null && picked < recipe.layers.length ? picked : null;
  const layer: AdjustmentLayer | null = selected === null ? null : recipe.layers[selected];
  const maskTool = MASK_TOOLS.has(cursorTool);

  const select = useCallback((index: number | null) => {
    setPicked(index);
    setArmed(null);
    setOverlay((o) => (o === 'off' ? 'auto' : o));
  }, []);

  useEffect(() => {
    select(null);
    setSample(null);
  }, [photoId, select]);

  useEffect(() => {
    if (cursorTool !== 'brush' && cursorTool !== 'eraser') setArmed(null);
  }, [cursorTool]);

  const setBrush = useCallback((change: Partial<BrushSettings>) => {
    setBrushState((b) => {
      const next = { ...b, ...change };
      try {
        localStorage.setItem(BRUSH_KEY, JSON.stringify(next));
      } catch {
        /* kept for this session only */
      }
      return next;
    });
  }, []);

  const stepBrush = (dir: 1 | -1) => {
    const size = Math.min(100, Math.max(1, brush.size + dir * 3));
    setBrush({ size });
    announceValue('Brush size', String(size));
  };

  /** Adds a layer and selects it. Returns the recipe and index, or `null` when the photo's layers are full. */
  const withNew = (made: AdjustmentLayer) => {
    const next = addLayer(recipe, made);
    if (!next) announceValue('Layers', 'full');
    return next && { recipe: next, index: next.layers.length - 1 };
  };

  const add = (over: Partial<AdjustmentLayer> = {}) => {
    const made = withNew(newLayer(nextLayerName(recipe.layers), over));
    if (!made) return;
    onChange(made.recipe, true);
    select(made.index);
  };

  /** The layer a mask tool draws on: the armed style brush's own, the selected one, or a new one. */
  const target = () => {
    if (armed) {
      const index = recipe.layers.map((l) => l.name).lastIndexOf(armed.name);
      return index >= 0 ? { recipe, index } : withNew(newLayer(armed.name, { adjust: armed.adjust }));
    }
    return selected !== null ? { recipe, index: selected } : withNew(newLayer(nextLayerName(recipe.layers)));
  };

  const paint = (points: [number, number][], erase: boolean): boolean => {
    if (erase && selected === null && !armed) {
      announceValue('Erase', 'no mask');
      return false;
    }
    const at = target();
    if (!at) return false;
    const { strokes } = at.recipe.layers[at.index].mask;
    if (strokes.length >= MAX_STROKES) {
      announceValue('Strokes', 'full');
      return false;
    }
    const stroke = { points, radius: brushRadius(brush), hardness: brush.hardness, flow: brush.flow, erase };
    onChange(updateMask(at.recipe, at.index, { strokes: [...strokes, stroke] }), true);
    setPicked(at.index);
    return true;
  };

  const setGradient = (change: { linear: LinearGradient } | { radial: Omit<RadialGradient, 'feather'> }) => {
    const at = target();
    if (!at) return;
    const mask =
      'radial' in change ? { radial: { ...change.radial, feather: at.recipe.layers[at.index].mask.radial?.feather ?? 50 } } : change;
    onChange(updateMask(at.recipe, at.index, mask), true);
    setPicked(at.index);
  };

  const update = (index: number, change: (l: AdjustmentLayer) => AdjustmentLayer, commit = true) =>
    onChange(updateLayer(recipe, index, change), commit);

  const remove = (index: number) => {
    onChange(removeLayer(recipe, index), true);
    select(selected === null || selected === index ? null : selected > index ? selected - 1 : selected);
  };

  const move = (index: number, dir: 1 | -1) => {
    const next = moveLayer(recipe, index, dir);
    if (next === recipe) return;
    onChange(next, true);
    if (selected === index) setPicked(index + dir);
    else if (selected === index + dir) setPicked(index);
  };

  const clearMask = (index: number) => update(index, (l) => ({ ...l, mask: emptyMask() }));

  /** Keeps only the sampled colour: on the selected layer, or on a new layer over the whole photo. */
  const rangeFromSample = () => {
    if (!sample) return;
    const colour = sample.map((v) => v / 255) as [number, number, number];
    if (selected !== null) update(selected, (l) => ({ ...l, mask: { ...l.mask, range: { ...l.mask.range, colour } } }));
    else add({ mask: { ...emptyMask(), fill: true, range: { ...neutralRange(), colour } } });
  };

  const saveBrush = (name: string) => {
    if (!layer) return;
    const next = withCustomBrush(customBrushes, name, layer.adjust);
    setCustomBrushes(next);
    storeCustomBrushes(next);
  };

  const deleteBrush = (name: string) => {
    const next = customBrushes.filter((b) => b.name !== name);
    setCustomBrushes(next);
    storeCustomBrushes(next);
  };

  // A fresh layer has no effect to see yet, so its mask shows by itself while a mask tool is out.
  const overlayOn = layer !== null && (overlay === 'on' || (overlay === 'auto' && maskTool && isNeutral(layer.adjust)));
  const overlayUrl = useMaskOverlay(overlayOn ? selected : null, recipe, previewBytes);

  return {
    selected,
    layer,
    select,
    add,
    update,
    remove,
    move,
    clearMask,
    paint,
    setGradient,
    brush,
    setBrush,
    stepBrush,
    armed,
    arm: setArmed,
    customBrushes,
    saveBrush,
    deleteBrush,
    sample,
    setSample,
    rangeFromSample,
    overlayOn,
    overlayUrl,
    toggleOverlay: () => setOverlay(overlayOn ? 'off' : 'on'),
  };
}

export type LayersState = ReturnType<typeof useLayers>;

/** Renders the mask of layer `index` as an image whenever the mask, or the shape of the picture, changes. */
function useMaskOverlay(index: number | null, recipe: EditRecipe, previewBytes: Options['previewBytes']): string | null {
  const [url, setUrl] = useState<string | null>(null);
  const latest = useRef({ recipe, previewBytes });
  latest.current = { recipe, previewBytes };
  const r = recipe;
  const key =
    index === null
      ? null
      : JSON.stringify([index, r.layers[index]?.mask, r.base_curve, r.rotation_deg, r.rotate_90_steps, r.flip_h, r.flip_v, r.keystone_v, r.keystone_h, r.crop_x, r.crop_y, r.crop_w, r.crop_h]);

  useEffect(() => {
    if (index === null || !previewBytes) {
      setUrl(null);
      return undefined;
    }
    let alive = true;
    const timer = window.setTimeout(async () => {
      try {
        const bytes = await latest.current.previewBytes?.();
        if (!alive || !bytes) return;
        const mask = await layerMaskUnified(bytes, latest.current.recipe, index);
        const next = await maskToUrl(mask);
        if (alive) setUrl(next);
        else URL.revokeObjectURL(next);
      } catch (err) {
        console.warn('[photogenix-layers] mask overlay skipped', err);
      }
    }, 60);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, previewBytes]);

  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);
  return url;
}
