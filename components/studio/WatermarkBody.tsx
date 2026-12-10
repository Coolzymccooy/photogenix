/** Export › Watermark: the watermark of one export recipe, with a small preview of where it lands. */
import React, { useEffect, useRef, useState } from 'react';
import type { ExportRecipesState } from '../../hooks/useExportRecipes';
import type { ScaleDef } from '../../services/controls/paramRegistry';
import {
  drawMark,
  placeWatermark,
  WATERMARK_LIMITS,
  WATERMARK_POSITIONS,
  type WatermarkColour,
  type WatermarkKind,
  type WatermarkSettings,
} from '../../services/export/watermark';
import { saveWatermarkImage } from '../../services/export/watermarkImages';
import { Segmented, SliderRow } from './controls';

type SliderKey = 'size' | 'margin' | 'opacity';

const percent = (key: SliderKey, label: string, step: number, def: number): ScaleDef => ({
  id: `export.watermark.${key}`,
  label,
  min: WATERMARK_LIMITS[key][0],
  max: WATERMARK_LIMITS[key][1],
  step,
  fine: step,
  def,
  unit: '',
});

const SLIDERS: readonly { key: SliderKey; def: ScaleDef }[] = [
  { key: 'size', def: percent('size', 'Size', 1, 20) },
  { key: 'margin', def: percent('margin', 'Margin', 1, 3) },
  { key: 'opacity', def: percent('opacity', 'Opacity', 1, 60) },
];

const PREVIEW_EDGE = 560;

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Preview photo failed to load'));
    img.src = url;
  });
}

const WatermarkPreview: React.FC<{ photoUrl: string; settings: WatermarkSettings; onError: (text: string | null) => void }> = ({
  photoUrl,
  settings,
  onError,
}) => {
  const ref = useRef<HTMLCanvasElement>(null);
  const [photo, setPhoto] = useState<HTMLImageElement | null>(null);
  const [mark, setMark] = useState<HTMLCanvasElement | null>(null);
  const { kind, text, colour, imageId } = settings;

  useEffect(() => {
    let alive = true;
    if (!photoUrl) setPhoto(null);
    else loadImage(photoUrl).then((img) => alive && setPhoto(img), () => undefined);
    return () => {
      alive = false;
    };
  }, [photoUrl]);

  useEffect(() => {
    let alive = true;
    drawMark({ ...settings, kind, text, colour, imageId }).then(
      (m) => {
        if (!alive) return;
        setMark(m);
        onError(null);
      },
      (err) => {
        if (!alive) return;
        console.error('[photogenix-watermark] preview failed', err);
        setMark(null);
        onError('Image missing');
      },
    );
    return () => {
      alive = false;
    };
    // Only what the mark itself looks like; position, size and opacity are drawn below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, text, colour, imageId]);

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext('2d');
    if (!canvas || !ctx) return;
    const [pw, ph] = photo ? [photo.naturalWidth, photo.naturalHeight] : [3, 2];
    const s = PREVIEW_EDGE / Math.max(pw, ph);
    canvas.width = Math.max(1, Math.round(pw * s));
    canvas.height = Math.max(1, Math.round(ph * s));
    if (photo) ctx.drawImage(photo, 0, 0, canvas.width, canvas.height);
    if (!mark) return;
    const r = placeWatermark(canvas.width, canvas.height, { w: mark.width, h: mark.height }, settings);
    ctx.globalAlpha = settings.opacity / 100;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(mark, r.x, r.y, r.w, r.h);
    ctx.globalAlpha = 1;
  }, [photo, mark, settings]);

  return <canvas ref={ref} className="pg-mark-preview" role="img" aria-label="Watermark preview" />;
};

export const WatermarkBody: React.FC<{ recipes: ExportRecipesState; photoUrl: string }> = ({ recipes, photoUrl }) => {
  const { active } = recipes;
  const w = active.watermark;
  const [error, setError] = useState<string | null>(null);
  const set = (patch: Partial<WatermarkSettings>) => recipes.update(active.id, { watermark: { ...w, ...patch } });

  const chooseImage = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/png,image/webp,image/jpeg';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        set({ imageId: await saveWatermarkImage(file), imageName: file.name });
        setError(null);
      } catch (err) {
        console.error('[photogenix-watermark] image not stored', err);
        setError('Could not read image');
      }
    };
    input.click();
  };

  return (
    <div className="space-y-1">
      <div className="pg-row">
        <label className="pg-row-label" htmlFor="watermark-recipe">Recipe</label>
        <select id="watermark-recipe" className="pg-select flex-1 min-w-0" value={active.id} onChange={(e) => recipes.setActive(e.target.value)}>
          {recipes.recipes.map((r) => (
            <option key={r.id} value={r.id}>
              {r.name}
            </option>
          ))}
        </select>
      </div>
      <div className="pg-row">
        <span className="pg-row-label">Type</span>
        <Segmented<WatermarkKind>
          label="Watermark type"
          value={w.kind}
          options={[
            { value: 'off', label: 'Off' },
            { value: 'text', label: 'Text' },
            { value: 'image', label: 'Image' },
          ]}
          onChange={(kind) => set({ kind })}
        />
      </div>
      {w.kind === 'text' && (
        <>
          <div className="pg-row">
            <label className="pg-row-label" htmlFor="watermark-text">Text</label>
            <input
              id="watermark-text"
              type="text"
              className="pg-select flex-1 min-w-0"
              maxLength={WATERMARK_LIMITS.textLength}
              value={w.text}
              onChange={(e) => set({ text: e.target.value })}
            />
          </div>
          <div className="pg-row">
            <span className="pg-row-label">Colour</span>
            <Segmented<WatermarkColour>
              label="Watermark colour"
              value={w.colour}
              options={[
                { value: 'white', label: 'White' },
                { value: 'black', label: 'Black' },
              ]}
              onChange={(colour) => set({ colour })}
            />
          </div>
        </>
      )}
      {w.kind === 'image' && (
        <div className="pg-row">
          <span className="pg-row-label">Image</span>
          <span className="pg-caption flex-1 truncate" title={w.imageName}>
            {w.imageName ?? 'None'}
          </span>
          <button type="button" className="pg-chip-btn" aria-label="Choose watermark image" onClick={chooseImage}>
            Choose
          </button>
        </div>
      )}
      {error && w.kind === 'image' && (
        <p role="alert" className="pg-caption text-danger-text">
          {error}
        </p>
      )}
      {w.kind !== 'off' && (
        <>
          <div className="pg-row">
            <span className="pg-row-label">Position</span>
            <div className="pg-anchor-grid" role="group" aria-label="Watermark position">
              {WATERMARK_POSITIONS.map((name, i) => (
                <button
                  key={name}
                  type="button"
                  aria-label={name}
                  title={name}
                  aria-pressed={w.position === i}
                  className={`pg-anchor ${w.position === i ? 'is-active' : ''}`}
                  onClick={() => set({ position: i })}
                />
              ))}
            </div>
          </div>
          {SLIDERS.map(({ key, def }) => (
            <SliderRow key={key} def={def} context="Watermark" value={w[key]} onInput={(v) => set({ [key]: v })} onCommit={(v) => set({ [key]: v })} />
          ))}
          <WatermarkPreview photoUrl={photoUrl} settings={w} onError={setError} />
        </>
      )}
    </div>
  );
};
