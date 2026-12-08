/**
 * Loupe for culling. Focus zoom shows the sharpest region (highest Laplacian variance on a 6×4 grid) at 100 %, so a
 * missed focus is obvious at a glance. Face-based focus zoom needs a face detector model (Release 4).
 */
import React, { useEffect, useState } from 'react';
import { loadGray, sharpnessGrid } from '../../services/catalog/imageAnalysis';

const COLS = 6;
const ROWS = 4;

interface FocusPoint {
  readonly fx: number;
  readonly fy: number;
}

export const FocusLoupe: React.FC<{ url: string; focus: boolean }> = ({ url, focus }) => {
  const [point, setPoint] = useState<FocusPoint | null>(null);

  useEffect(() => {
    let alive = true;
    setPoint(null);
    loadGray(url, 512)
      .then(({ gray, w, h }) => {
        if (!alive) return;
        const grid = sharpnessGrid(gray, w, h, COLS, ROWS);
        const best = grid.indexOf(Math.max(...grid));
        setPoint({ fx: ((best % COLS) + 0.5) / COLS, fy: (Math.floor(best / COLS) + 0.5) / ROWS });
      })
      .catch(() => alive && setPoint(null));
    return () => {
      alive = false;
    };
  }, [url]);

  const zoomed = focus && point;
  return (
    <div className="pg-cull-stage" data-testid="cull-loupe" data-focus={zoomed ? 'on' : 'off'}>
      <img
        src={url}
        alt="Photo being culled"
        draggable={false}
        style={
          zoomed
            ? {
                position: 'absolute',
                left: '50%',
                top: '50%',
                maxWidth: 'none',
                maxHeight: 'none',
                // Puts the sharpest point at the centre of the stage, at the preview's native size.
                transform: `translate(${-point.fx * 100}%, ${-point.fy * 100}%)`,
              }
            : undefined
        }
      />
    </div>
  );
};
