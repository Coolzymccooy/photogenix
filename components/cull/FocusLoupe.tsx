/**
 * Loupe for culling. Focus zoom shows the photo at its preview's native size, centred between the main face's eyes
 * when a face was found, otherwise on the sharpest region (highest Laplacian variance on a 6×4 grid), so a missed
 * focus is obvious at a glance.
 */
import React, { useEffect, useState } from 'react';
import { loadGray, sharpnessGrid } from '../../services/catalog/imageAnalysis';
import type { Point, Rect } from '../../services/review/faces';

const COLS = 6;
const ROWS = 4;

interface FocusLoupeProps {
  url: string;
  focus: boolean;
  /** Between the eyes of the main face (normalised), from assisted review. */
  facePoint?: Point;
  faceBox?: Rect;
}

export const FocusLoupe: React.FC<FocusLoupeProps> = ({ url, focus, facePoint, faceBox }) => {
  const [sharpPoint, setSharpPoint] = useState<Point | null>(null);
  const hasFace = Boolean(facePoint);

  useEffect(() => {
    let alive = true;
    setSharpPoint(null);
    if (hasFace) return undefined;
    loadGray(url, 512)
      .then(({ gray, w, h }) => {
        if (!alive) return;
        const grid = sharpnessGrid(gray, w, h, COLS, ROWS);
        const best = grid.indexOf(Math.max(...grid));
        setSharpPoint({ x: ((best % COLS) + 0.5) / COLS, y: (Math.floor(best / COLS) + 0.5) / ROWS });
      })
      .catch(() => {
        if (alive) setSharpPoint(null);
      });
    return () => {
      alive = false;
    };
  }, [url, hasFace]);

  const point = facePoint ?? sharpPoint;
  const zoomed = focus && point;
  return (
    <div className="pg-cull-stage" data-testid="cull-loupe" data-focus={zoomed ? (facePoint ? 'face' : 'sharpest') : 'off'}>
      <div
        className={`pg-cull-frame ${zoomed ? 'is-zoomed' : ''}`}
        // Puts the focus point at the centre of the stage, at the preview's native size.
        style={zoomed ? { transform: `translate(${-point.x * 100}%, ${-point.y * 100}%)` } : undefined}
      >
        <img key={url} src={url} alt="Photo being culled" draggable={false} />
        {zoomed && faceBox && (
          <span
            className="pg-cull-facebox"
            aria-hidden="true"
            style={{ left: `${faceBox.x * 100}%`, top: `${faceBox.y * 100}%`, width: `${faceBox.w * 100}%`, height: `${faceBox.h * 100}%` }}
          />
        )}
      </div>
    </div>
  );
};
