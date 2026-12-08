/**
 * Tool bodies that need App state: import extras, hot folder, grid, navigator, export metadata (Release 3) and
 * describing photos for plain-language search (Release 4).
 */
import React from 'react';
import { BookOpen, FolderInput, ImagePlus, Info, Video } from 'lucide-react';
import { Segmented } from './controls';

export type GridType = 'thirds' | 'golden' | 'quarters' | 'eighths';

export interface ExportMetadataOptions {
  readonly embed: boolean;
  readonly sidecar: boolean;
}

export interface ViewRect {
  readonly x0: number;
  readonly y0: number;
  readonly x1: number;
  readonly y1: number;
}

export interface R3Props {
  onAddImage: () => void;
  onAddFolder: () => void;
  onAddVideo: () => void;
  onImportLightroom: () => void;
  importStatus: string | null;
  hotFolder: { supported: boolean; folderName: string | null; start: () => void; stop: () => void };
  grid: { type: GridType; onType: (t: GridType) => void; shown: boolean; onShown: (v: boolean) => void };
  navigator: { imageUrl: string; view: ViewRect | null; onCenter: (fx: number, fy: number) => void };
  exportMeta: { value: ExportMetadataOptions; onChange: (v: ExportMetadataOptions) => void };
  describe: DescribeState;
}

export interface DescribeState {
  /** Photos in scope (selection, else the visible photos) and how many of them have a description. */
  readonly total: number;
  readonly described: number;
  readonly running: boolean;
  readonly error: string | null;
  start: () => void;
  stop: () => void;
}

export const ImportBody: React.FC<{ p: R3Props; count: number }> = ({ p, count }) => (
  <div className="space-y-1">
    <div className="grid grid-cols-2 gap-1">
      <button type="button" className="pg-chip-btn inline-flex items-center justify-center gap-1" onClick={p.onAddImage} title="Import photos (⌘O)">
        <ImagePlus size={13} /> Photos
      </button>
      <button type="button" className="pg-chip-btn inline-flex items-center justify-center gap-1" onClick={p.onAddFolder} title="Import a folder, with XMP sidecars">
        <FolderInput size={13} /> Folder
      </button>
      <button type="button" className="pg-chip-btn inline-flex items-center justify-center gap-1" onClick={p.onImportLightroom} title="Apply ratings, labels, picks and keywords from a Lightroom Classic catalog (.lrcat) to matching photos">
        <BookOpen size={13} /> Lightroom
      </button>
      <button type="button" className="pg-chip-btn inline-flex items-center justify-center gap-1" onClick={p.onAddVideo} title="Import video">
        <Video size={13} /> Video
      </button>
    </div>
    <dl className="pg-meta-grid">
      <dt>Project</dt>
      <dd>{count} photos</dd>
      {p.importStatus && (
        <>
          <dt>Last import</dt>
          <dd title={p.importStatus}>{p.importStatus}</dd>
        </>
      )}
    </dl>
  </div>
);

export const HotFolderBody: React.FC<{ p: R3Props }> = ({ p }) => {
  const h = p.hotFolder;
  if (!h.supported) return <p className="pg-caption text-pg-text-3" title="Needs the desktop app or a Chromium browser">Unavailable here</p>;
  return (
    <div className="pg-row">
      <span className="pg-row-label">Watching</span>
      <span className="pg-caption flex-1 truncate" title={h.folderName ?? undefined}>
        {h.folderName ?? 'Off'}
      </span>
      {h.folderName ? (
        <button type="button" className="pg-chip-btn" onClick={h.stop}>
          Stop
        </button>
      ) : (
        <button type="button" className="pg-chip-btn" onClick={h.start} title="New photos in the folder import automatically">
          Choose
        </button>
      )}
    </div>
  );
};

export const GridBody: React.FC<{ p: R3Props }> = ({ p }) => (
  <div className="space-y-1">
    <div className="pg-row">
      <span className="pg-row-label">Show</span>
      <Segmented
        label="Show grid"
        value={p.grid.shown ? 'on' : 'off'}
        options={[
          { value: 'off', label: 'Off' },
          { value: 'on', label: 'On' },
        ]}
        onChange={(v) => p.grid.onShown(v === 'on')}
      />
    </div>
    <div className="pg-row">
      <span className="pg-row-label">Type</span>
      <Segmented<GridType>
        label="Grid type"
        value={p.grid.type}
        options={[
          { value: 'thirds', label: 'Thirds' },
          { value: 'golden', label: 'Golden' },
          { value: 'quarters', label: '4×4' },
          { value: 'eighths', label: '8×8' },
        ]}
        onChange={(t) => {
          p.grid.onType(t);
          p.grid.onShown(true);
        }}
      />
    </div>
  </div>
);

export const NavigatorBody: React.FC<{ p: R3Props }> = ({ p }) => {
  const { imageUrl, view, onCenter } = p.navigator;
  if (!imageUrl) return <p className="pg-caption text-pg-text-3">No photo</p>;
  return (
    <div
      className="relative w-full cursor-crosshair"
      role="button"
      tabIndex={0}
      aria-label="Navigator: click to move the zoomed view"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        onCenter((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height);
      }}
      onKeyDown={(e) => e.key === 'Enter' && onCenter(0.5, 0.5)}
    >
      <img src={imageUrl} alt="" className="block w-full" draggable={false} />
      {view && (
        <span
          className="absolute border border-pg-text pointer-events-none"
          style={{
            left: `${view.x0 * 100}%`,
            top: `${view.y0 * 100}%`,
            width: `${(view.x1 - view.x0) * 100}%`,
            height: `${(view.y1 - view.y0) * 100}%`,
            boxShadow: '0 0 0 9999px var(--pg-scrim)',
          }}
          aria-hidden="true"
        />
      )}
    </div>
  );
};

export const ExportMetadataBody: React.FC<{ p: R3Props }> = ({ p }) => {
  const { value, onChange } = p.exportMeta;
  return (
    <div>
      <label className="pg-row pg-caption text-pg-text-2 cursor-pointer" title="Rating, label, keywords, caption, creator and copyright written into exported JPEGs">
        <input type="checkbox" className="accent-accent" checked={value.embed} onChange={(e) => onChange({ ...value, embed: e.target.checked })} />
        Embed in JPEG
      </label>
      <label className="pg-row pg-caption text-pg-text-2 cursor-pointer" title="Also save an .xmp sidecar with each export">
        <input type="checkbox" className="accent-accent" checked={value.sidecar} onChange={(e) => onChange({ ...value, sidecar: e.target.checked })} />
        XMP sidecar
      </label>
    </div>
  );
};

const DESCRIBE_TIP =
  'Gemini writes a one-line description and search tags for each photo, so the browser search finds phrases such as ' +
  '"bride laughing outside". A 512 px copy of each photo is sent to Google; nothing is sent until you press Describe.';

export const SmartSearchBody: React.FC<{ p: R3Props }> = ({ p }) => {
  const d = p.describe;
  const left = d.total - d.described;
  return (
    <div className="space-y-1">
      <div className="pg-row">
        <span className="pg-row-label">Described</span>
        <span className="pg-caption flex-1 tabular-nums" aria-label="Photos described">
          {d.described} of {d.total}
        </span>
        <span className="pg-info" tabIndex={0} role="img" aria-label={DESCRIBE_TIP} title={DESCRIBE_TIP}>
          <Info size={13} aria-hidden="true" />
        </span>
        {d.running ? (
          <button type="button" className="pg-chip-btn" onClick={d.stop}>
            Stop
          </button>
        ) : (
          <button type="button" className="pg-chip-btn" disabled={left === 0} onClick={d.start}>
            Describe {left}
          </button>
        )}
      </div>
      {d.error && (
        <p
          className="pg-caption text-pg-danger-text"
          role="alert"
          title={d.error === 'AI_QUOTA_EXCEEDED' ? 'The Gemini key has no quota left. Try later, or add billing in Google AI Studio.' : d.error}
        >
          {d.error === 'AI_QUOTA_EXCEEDED' ? 'Gemini quota used up' : 'Describe failed'}
        </p>
      )}
    </div>
  );
};
