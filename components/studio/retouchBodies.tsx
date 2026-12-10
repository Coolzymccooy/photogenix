/** Release 5 Retouch tools: Faces (find and pick), and the per-face sliders for Face skin, Eyes and Teeth. */
import React, { useEffect, useRef, useState } from 'react';
import type { EditRecipe } from '../../services/generated/EditRecipe';
import type { ScaleDef } from '../../services/controls/paramRegistry';
import { faceBox, withFaceSetting, type FaceSettingKey } from '../../services/retouch/faceRegions';
import { findFaces } from '../../services/retouch/findFaces';
import { detectBlemishes } from '../../services/retouch/detectBlemishes';
import { onHealStatus, setHealStatus, type HealStatus } from '../../services/retouch/healStatus';
import { SliderRow } from './controls';

type Change = (next: EditRecipe, commit: boolean) => void;
type UpdateFaces = (itemId: string, update: (faces: EditRecipe['faces']) => EditRecipe['faces'] | null) => void;
/** Which face the sliders edit: an index into `recipe.faces`, or every face. */
export type FaceTarget = number | 'all';

const amount = (id: string, label: string): ScaleDef =>
  Object.freeze({ id, label, min: 0, max: 100, step: 1, fine: 0.1, def: 0, unit: '' });

/** The sliders of each per-face tool. */
export const FACE_SLIDERS: Readonly<Record<string, readonly { key: FaceSettingKey; def: ScaleDef }[]>> = Object.freeze({
  'retouch.face-skin': [
    { key: 'blemishes', def: amount('retouch.face_skin.blemishes', 'Blemishes') },
    { key: 'skin_smooth', def: amount('retouch.face_skin.smooth', 'Smooth') },
    { key: 'under_eye', def: amount('retouch.face_skin.under_eye', 'Under-eye') },
  ],
  'retouch.skin-tone': [{ key: 'skin_tone_even', def: amount('retouch.skin_tone.even', 'Even') }],
  'retouch.eyes': [
    { key: 'eye_whites', def: amount('retouch.eyes.whites', 'Whites') },
    { key: 'iris', def: amount('retouch.eyes.iris', 'Iris') },
  ],
  'retouch.teeth': [{ key: 'teeth_whiten', def: amount('retouch.teeth.whiten', 'Whiten') }],
});

type FindState = 'idle' | 'finding' | 'none' | 'unavailable' | 'failed';

/**
 * Searches in flight, per photo and source. The Faces tool unmounts when you change tab; coming back must join the
 * running search, not start a second one whose result would land as another undo step.
 */
const inFlight = new Map<string, Promise<Awaited<ReturnType<typeof findFaces>>>>();
const FIND_TEXT: Partial<Record<FindState, string>> = {
  finding: 'Finding faces…',
  none: 'No faces found',
  unavailable: 'Face finder unavailable',
  failed: 'Could not read the photo',
};

interface FacesBodyProps {
  recipe: EditRecipe;
  itemId: string | null;
  photoUrl: string | null;
  target: FaceTarget;
  onTarget: (t: FaceTarget) => void;
  onUpdateFaces: UpdateFaces;
}

export const FacesBody: React.FC<FacesBodyProps> = ({ recipe, itemId, photoUrl, target, onTarget, onUpdateFaces }) => {
  const [state, setState] = useState<FindState>('idle');
  const tried = useRef<string | null>(null);
  const faces = recipe.faces;

  const run = async (url: string) => {
    if (!itemId) return;
    const forItem = itemId;
    const key = `${forItem}|${url}`;
    tried.current = url;
    setState('finding');
    try {
      const pending = inFlight.get(key);
      if (pending) {
        // Another mount of this tool started the search and will apply it; just wait to show the outcome.
        const result = await pending;
        setState(result.status === 'found' ? 'idle' : result.status);
        return;
      }
      const search = findFaces(url);
      inFlight.set(key, search);
      const result = await search.finally(() => inFlight.delete(key));
      if (result.status === 'found') {
        // Applied to this photo's latest recipe, so edits made while finding are kept.
        onUpdateFaces(forItem, () => [...result.faces]);
        if (tried.current === url) onTarget(0);
        setState('idle');
      } else {
        setState(result.status);
      }
    } catch (err) {
      console.error('[photogenix-retouch] finding faces failed', err);
      if (tried.current === url) setState('failed');
    }
  };

  // Find faces once per photo, the first time this tool is open for it.
  useEffect(() => {
    if (photoUrl && faces.length === 0 && tried.current !== photoUrl) void run(photoUrl);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [photoUrl, faces.length]);

  return (
    <div className="space-y-1">
      {faces.length > 0 && (
        <div className="pg-faces" role="group" aria-label="Faces">
          {faces.length > 1 && (
            <button type="button" className={`pg-face pg-face-all ${target === 'all' ? 'is-active' : ''}`} aria-pressed={target === 'all'} onClick={() => onTarget('all')}>
              All
            </button>
          )}
          {faces.map((f, i) => {
            const b = faceBox(f);
            const pad = 0.15;
            const [w, h] = [b.w * (1 + 2 * pad), b.h * (1 + 2 * pad)];
            return (
              <button
                key={i}
                type="button"
                aria-pressed={target === i}
                aria-label={`Face ${i + 1}`}
                title={`Face ${i + 1}`}
                className={`pg-face ${target === i ? 'is-active' : ''}`}
                onClick={() => onTarget(i)}
                style={
                  photoUrl
                    ? {
                        backgroundImage: `url("${photoUrl}")`,
                        backgroundSize: `${100 / w}% ${100 / h}%`,
                        backgroundPosition: `${((b.x - b.w * pad) / Math.max(1e-6, 1 - w)) * 100}% ${((b.y - b.h * pad) / Math.max(1e-6, 1 - h)) * 100}%`,
                      }
                    : undefined
                }
              />
            );
          })}
        </div>
      )}
      <div className="flex items-center justify-between gap-2">
        <span className="pg-caption text-pg-text-3" role="status" aria-live="polite">
          {FIND_TEXT[state] ?? ''}
        </span>
        <button type="button" className="pg-chip-btn" disabled={!photoUrl || state === 'finding'} onClick={() => photoUrl && void run(photoUrl)}>
          {faces.length > 0 ? 'Find again' : 'Find faces'}
        </button>
      </div>
    </div>
  );
};

interface FaceSlidersProps {
  toolId: string;
  label: string;
  recipe: EditRecipe;
  itemId: string | null;
  target: FaceTarget;
  photoUrl: string | null;
  onChange: Change;
  onUpdateFaces: UpdateFaces;
}

export function useHealStatus(): HealStatus {
  const [status, setStatus] = useState<HealStatus>({ kind: 'idle' });
  useEffect(() => onHealStatus(setStatus), []);
  return status;
}

export const FaceSlidersBody: React.FC<FaceSlidersProps> = ({ toolId, label, recipe, itemId, target, photoUrl, onChange, onUpdateFaces }) => {
  const faces = recipe.faces;
  const shown = faces[target === 'all' ? 0 : target];
  const heal = useHealStatus();
  const showsBlemishes = (FACE_SLIDERS[toolId] ?? []).some((s) => s.key === 'blemishes');
  const spots = shown && shown.blemishes > 0 ? shown.blemish_spots.length : null;

  /** Setting Blemishes finds the spots again for the edited faces, then commits once (one undo step). */
  const commitBlemishes = async (value: number) => {
    const next = withFaceSetting(faces, target, 'blemishes', value);
    if (!photoUrl || !itemId) return;
    const indices = target === 'all' ? next.map((_, i) => i) : [target];
    setHealStatus({ kind: 'busy', text: 'Finding spots…' });
    try {
      const found = await detectBlemishes(photoUrl, next, indices);
      setHealStatus({ kind: 'idle' });
      // Merge into the photo's latest faces; if they were found again meanwhile, these spots no longer apply.
      onUpdateFaces(itemId, (latest) =>
        latest.length !== found.length
          ? null
          : latest.map((f, i) => (indices.includes(i) ? { ...f, blemishes: value, blemish_spots: found[i].blemish_spots } : f)),
      );
    } catch (err) {
      console.error('[photogenix-retouch] finding blemishes failed', err);
      setHealStatus({ kind: 'error', text: 'Could not find spots' });
    }
  };

  return (
    <>
      {(FACE_SLIDERS[toolId] ?? []).map(({ key, def }) => (
        <SliderRow
          key={def.id}
          def={def}
          context={label}
          value={shown?.[key] ?? 0}
          disabled={!shown || (key === 'blemishes' && heal.kind === 'busy')}
          onInput={(v) => onChange({ ...recipe, faces: withFaceSetting(faces, target, key, v) }, false)}
          onCommit={(v) =>
            key === 'blemishes' ? void commitBlemishes(v) : onChange({ ...recipe, faces: withFaceSetting(faces, target, key, v) }, true)
          }
        />
      ))}
      {showsBlemishes && (heal.kind !== 'idle' || spots !== null) && (
        <p className={`pg-caption ${heal.kind === 'error' ? 'text-danger-text' : 'text-pg-text-3'}`} role="status" aria-live="polite">
          {heal.kind === 'idle' ? `${spots} ${spots === 1 ? 'spot' : 'spots'}` : heal.text}
        </p>
      )}
    </>
  );
};
