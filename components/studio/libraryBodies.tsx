/** Library tab bodies: import, filters, metadata. */
import React from 'react';
import { FolderInput, ImagePlus, Video } from 'lucide-react';
import type { ProjectItem } from '../../types';
import { COLOR_TAGS, type BrowserFilter, type ColorTag } from '../../services/library';
import { Segmented } from './controls';

export const FoldersBody: React.FC<{ onAddImage: () => void; onAddFolder: () => void; onAddVideo: () => void; count: number }> = ({
  onAddImage,
  onAddFolder,
  onAddVideo,
  count,
}) => (
  <div className="space-y-1">
    <div className="flex gap-1">
      <button type="button" className="pg-chip-btn flex-1 inline-flex items-center justify-center gap-1" onClick={onAddImage} title="Import photos (⌘O)">
        <ImagePlus size={13} /> Photos
      </button>
      <button type="button" className="pg-chip-btn flex-1 inline-flex items-center justify-center gap-1" onClick={onAddFolder} title="Import a folder">
        <FolderInput size={13} /> Folder
      </button>
      <button type="button" className="pg-chip-btn flex-1 inline-flex items-center justify-center gap-1" onClick={onAddVideo} title="Import video">
        <Video size={13} /> Video
      </button>
    </div>
    <dl className="pg-meta-grid">
      <dt>Session</dt>
      <dd>{count} photos</dd>
    </dl>
  </div>
);

interface FiltersBodyProps {
  filter: BrowserFilter;
  onChange: (f: BrowserFilter) => void;
}

export const FiltersBody: React.FC<FiltersBodyProps> = ({ filter, onChange }) => (
  <div className="space-y-1">
    <div className="pg-row">
      <span className="pg-row-label">Rating</span>
      <Segmented
        label="Minimum rating"
        value={String(filter.minRating) as '0' | '1' | '2' | '3' | '4' | '5'}
        options={(['0', '1', '2', '3', '4', '5'] as const).map((v) => ({ value: v, label: v === '0' ? 'All' : `${v}★` }))}
        onChange={(v) => onChange({ ...filter, minRating: Number(v) })}
      />
    </div>
    <div className="pg-row">
      <span className="pg-row-label">Pick</span>
      <Segmented
        label="Pick filter"
        value={filter.pick}
        options={[
          { value: 'all', label: 'All' },
          { value: 'pick', label: 'Picks' },
          { value: 'unflagged', label: 'Unflagged' },
          { value: 'reject', label: 'Rejects' },
        ]}
        onChange={(v) => onChange({ ...filter, pick: v })}
      />
    </div>
    <div className="pg-row">
      <span className="pg-row-label">Colour</span>
      <div className="flex gap-1">
        {COLOR_TAGS.map((t) => {
          const on = filter.tags.includes(t.id);
          return (
            <button
              key={t.id}
              type="button"
              aria-pressed={on}
              aria-label={`Filter ${t.label}`}
              title={t.label}
              className={`pg-icon-btn ${on ? 'is-active' : ''}`}
              onClick={() =>
                onChange({
                  ...filter,
                  tags: on ? filter.tags.filter((x: ColorTag) => x !== t.id) : [...filter.tags, t.id],
                })
              }
            >
              <span className="pg-tag-dot" style={{ background: `var(--pg-tag-${t.id})` }} />
            </button>
          );
        })}
      </div>
    </div>
  </div>
);

export const MetadataBody: React.FC<{ item: ProjectItem | null; size: { w: number; h: number } | null }> = ({ item, size }) => {
  if (!item) return <p className="pg-caption text-pg-text-3">No photo</p>;
  const rows: readonly [string, string][] = [
    ['File', item.fileName ?? item.id.slice(0, 8)],
    ['Format', (item.fileExtension ?? '—').toUpperCase()],
    ['Pixels', size ? `${size.w} × ${size.h}` : '—'],
    ['RAW', item.isRaw ? 'Yes' : 'No'],
    ['Rating', `${item.rating ?? 0}★`],
    ['Colour', item.colorTag ?? '—'],
    ['Variants', String(item.variants?.length ?? 1)],
  ];
  return (
    <dl className="pg-meta-grid">
      {rows.map(([k, v]) => (
        <React.Fragment key={k}>
          <dt>{k}</dt>
          <dd title={v}>{v}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
};
