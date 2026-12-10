/** Refine tools with their own panel: Dust and spots, and the Focus loupe. */
import React, { useCallback, useEffect, useRef, useState } from 'react';
import type { EditRecipe } from '../../services/generated/EditRecipe';
import type { ScaleDef } from '../../services/controls/paramRegistry';
import { DUST_MAX_RADIUS, mergeDust, type DustSpot } from '../../services/retouch/dust';
import { detectDust } from '../../services/retouch/detectDust';
import { viewToSource } from '../../services/refine/viewPoint';
import { onPointerMoved, resetPointer } from '../../services/refine/pointer';
import type { Point } from '../../services/controls/geometry';
import { SliderRow } from './controls';
import { useHealStatus } from './retouchBodies';

type Change = (next: EditRecipe, commit: boolean) => void;
/** Applies an async result to a photo's latest recipe (see App `updateRecipeOf`). */
export type UpdateRecipeOf = (itemId: string, update: (latest: EditRecipe) => EditRecipe | null) => void;

/** App state behind the Dust and spots tool. */
export interface DustState {
  /** Clicks on the photo add and remove spots. */
  readonly editing: boolean;
  onEditing: (v: boolean) => void;
  /** Size of the spot a click adds, 1-100. */
  readonly size: number;
  onSize: (v: number) => void;
}

export const DUST_SIZE: ScaleDef = Object.freeze({ id: 'refine.dust.size', label: 'Size', min: 1, max: 100, step: 1, fine: 1, def: 20, unit: '' });

/** Radius of an added spot, as a share of image width. */
export const dustRadius = (size: number) => (size / DUST_SIZE.max) * DUST_MAX_RADIUS;

interface DustBodyProps {
  recipe: EditRecipe;
  itemId: string | null;
  photoUrl: string | null;
  dust: DustState;
  onChange: Change;
  onUpdateRecipe: UpdateRecipeOf;
}

type FindState = 'idle' | 'finding' | 'none' | 'failed';
const FIND_TEXT: Partial<Record<FindState, string>> = { finding: 'Finding dust…', none: 'No dust found', failed: 'Could not read the photo' };

export const DustBody: React.FC<DustBodyProps> = ({ recipe, itemId, photoUrl, dust, onChange, onUpdateRecipe }) => {
  const [state, setState] = useState<FindState>('idle');
  const shown = useRef(itemId);
  shown.current = itemId;
  useEffect(() => setState('idle'), [itemId]);
  const heal = useHealStatus();
  const spots: readonly DustSpot[] = recipe.dust_spots;
  // "No dust found" and the like are about the last search: any change to the spots replaces them.
  useEffect(() => setState((now) => (now === 'finding' ? now : 'idle')), [spots.length]);

  const find = async () => {
    if (!photoUrl || !itemId) return;
    setState('finding');
    let outcome: FindState = 'idle';
    try {
      const { spots: found, aspect } = await detectDust(photoUrl, recipe.faces);
      if (found.length === 0) outcome = 'none';
      else onUpdateRecipe(itemId, (latest) => ({ ...latest, dust_spots: mergeDust(latest.dust_spots, found, aspect) }));
    } catch (err) {
      console.error('[photogenix-dust] finding dust failed', err);
      outcome = 'failed';
    }
    if (shown.current === itemId) setState(outcome);
  };

  const failed = state === 'failed' || (spots.length > 0 && heal.kind === 'error');
  const count = `${spots.length} ${spots.length === 1 ? 'spot' : 'spots'}`;
  const status = FIND_TEXT[state] ?? (spots.length === 0 ? '' : heal.kind === 'idle' ? count : heal.text);

  return (
    <div className="space-y-1">
      <div className="flex gap-1">
        <button type="button" className="pg-chip-btn flex-1" disabled={!photoUrl || state === 'finding'} onClick={() => void find()}>
          Find dust
        </button>
        <button
          type="button"
          className={`pg-chip-btn flex-1 ${dust.editing ? 'is-active' : ''}`}
          aria-pressed={dust.editing}
          disabled={!photoUrl}
          title="Click the photo to add a spot; click a spot to remove it"
          onClick={() => dust.onEditing(!dust.editing)}
        >
          Edit spots
        </button>
      </div>
      <SliderRow def={DUST_SIZE} context="Dust and spots" value={dust.size} onInput={dust.onSize} onCommit={dust.onSize} />
      {spots.length > 0 && photoUrl && (
        <div className="pg-dust-map" role="group" aria-label="Spots">
          <img src={photoUrl} alt="" draggable={false} />
          {spots.map(([x, y], i) => (
            <button
              key={`${x}-${y}`}
              type="button"
              className="pg-dust-mark"
              aria-label={`Remove spot ${i + 1}`}
              title="Remove spot"
              style={{ left: `${x * 100}%`, top: `${y * 100}%` }}
              onClick={() => onChange({ ...recipe, dust_spots: spots.filter((_, k) => k !== i) as DustSpot[] }, true)}
            />
          ))}
        </div>
      )}
      <p className={`pg-caption ${failed ? 'text-danger-text' : 'text-pg-text-3'}`} role="status" aria-live="polite">
        {status}
      </p>
    </div>
  );
};

interface LoupeBodyProps {
  recipe: EditRecipe;
  photoUrl: string | null;
  /** The photo at its full size, when `photoUrl` is only a preview of it (raw files on desktop). */
  loadFull?: () => Promise<Blob>;
}

/** A 100 % crop (one photo pixel to one screen pixel) round the point under the cursor, turned as the view is. */
export const FocusLoupeBody: React.FC<LoupeBodyProps> = ({ recipe, photoUrl, loadFull }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [bitmap, setBitmap] = useState<ImageBitmap | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setBitmap(null);
    setFailed(false);
    resetPointer();
    if (!photoUrl) return undefined;
    let alive = true;
    let loaded: ImageBitmap | null = null;
    const load = async () => {
      const blob = loadFull ? await loadFull() : await (await fetch(photoUrl)).blob();
      loaded = await createImageBitmap(blob);
      if (alive) setBitmap(loaded);
      else loaded.close();
    };
    load().catch((err) => {
      console.error('[photogenix-loupe] photo unavailable', err);
      if (alive) setFailed(true);
    });
    return () => {
      alive = false;
      loaded?.close();
    };
  }, [photoUrl, loadFull]);

  const draw = useCallback(
    (at: Point | null) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !bitmap) return;
      const dpr = window.devicePixelRatio || 1;
      const w = Math.round(canvas.clientWidth * dpr);
      const h = Math.round(canvas.clientHeight * dpr);
      if (canvas.width !== w) canvas.width = w;
      if (canvas.height !== h) canvas.height = h;
      const p = viewToSource(recipe, at ?? { x: 0.5, y: 0.5 }, bitmap.width / bitmap.height);
      const cx = Math.round(p.x * bitmap.width);
      const cy = Math.round(p.y * bitmap.height);
      canvas.dataset.x = String(cx);
      canvas.dataset.y = String(cy);
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.imageSmoothingEnabled = false;
      // As the engine does: flips, then 90° turns.
      ctx.translate(Math.floor(w / 2), Math.floor(h / 2));
      ctx.rotate((recipe.rotate_90_steps * Math.PI) / 2);
      ctx.scale(recipe.flip_h ? -1 : 1, recipe.flip_v ? -1 : 1);
      const reach = Math.ceil(Math.max(w, h) / 2) + 1;
      ctx.drawImage(bitmap, cx - reach, cy - reach, reach * 2, reach * 2, -reach, -reach, reach * 2, reach * 2);
    },
    [bitmap, recipe],
  );

  useEffect(() => {
    let latest: Point | null = null;
    const stop = onPointerMoved((at) => {
      latest = at;
      draw(at);
    });
    const resized = new ResizeObserver(() => draw(latest));
    if (canvasRef.current) resized.observe(canvasRef.current);
    return () => {
      stop();
      resized.disconnect();
    };
  }, [draw]);

  if (!photoUrl || failed) return <p className="pg-caption text-pg-text-3">{failed ? 'Photo unavailable' : 'No photo'}</p>;
  return <canvas ref={canvasRef} className="pg-focus-loupe" role="img" aria-label="Focus loupe, 100%" data-ready={bitmap !== null} />;
};
