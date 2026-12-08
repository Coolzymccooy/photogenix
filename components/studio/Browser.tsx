/** Right-hand browser (spec §7): thumbnails with variant badge, stars, colour tag, pick flag and file name. */
import React, { useState } from 'react';
import { Check, Plus, Search, Undo2, X } from 'lucide-react';
import type { ProjectItem } from '../../types';
import type { BrowserFilter } from '../../services/library';
import { isFilterActive } from '../../services/library';
import { IconButton } from './controls';

interface BrowserProps {
  items: readonly ProjectItem[];
  visible: readonly ProjectItem[];
  selectedIds: readonly string[];
  filter: BrowserFilter;
  onFilterChange: (f: BrowserFilter) => void;
  onSelect: (id: string, multi: boolean) => void;
  onRate: (id: string, rating: number) => void;
  /** Moves to the trash, or restores when the browser shows the trash. */
  onRemove: (id: string) => void;
  onAdd: () => void;
  inTrash?: boolean;
  /** Everything in the trash, whatever the filter shows. */
  trashCount?: number;
  /** Permanently deletes everything in the trash (two clicks). */
  onEmptyTrash?: () => void;
}

function thumbUrl(item: ProjectItem): string {
  return item.processedUrl || item.originalUrl;
}

function middleEllipsis(name: string, max = 22): string {
  if (name.length <= max) return name;
  const keep = Math.floor((max - 1) / 2);
  return `${name.slice(0, keep)}…${name.slice(name.length - keep)}`;
}

/** One 80×24 target: click position sets the rating (keys 0–5 do the same). */
const Stars: React.FC<{ rating: number; onRate: (r: number) => void }> = ({ rating, onRate }) => (
  <span
    className="pg-stars"
    role="slider"
    tabIndex={0}
    aria-label="Rating"
    aria-valuemin={0}
    aria-valuemax={5}
    aria-valuenow={rating}
    title="Rating (0–5)"
    onClick={(e) => {
      e.stopPropagation();
      const rect = e.currentTarget.getBoundingClientRect();
      onRate(Math.min(5, Math.max(1, Math.ceil(((e.clientX - rect.left) / rect.width) * 5))));
    }}
    onKeyDown={(e) => {
      if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        onRate(Math.min(5, Math.max(0, rating + (e.key === 'ArrowRight' ? 1 : -1))));
      }
    }}
  >
    {[1, 2, 3, 4, 5].map((n) => (
      <span key={n} className={n <= rating ? 'is-on' : ''} aria-hidden="true">
        {n <= rating ? '★' : '·'}
      </span>
    ))}
  </span>
);

export const Browser: React.FC<BrowserProps> = ({ items, visible, selectedIds, filter, onFilterChange, onSelect, onRate, onRemove, onAdd, inTrash = false, trashCount = 0, onEmptyTrash }) => {
  const [confirmEmpty, setConfirmEmpty] = useState(false);
  const currentIndex = visible.findIndex((i) => i.id === selectedIds[0]);
  const [searching, setSearching] = useState(false);
  return (
    <aside className="pg-browser" aria-label="Browser">
      <div className="pg-browser-head">
        <span className="flex-1" title={isFilterActive(filter) ? `${visible.length} shown of ${items.length}` : undefined}>
          {items.length === 0 ? 'Empty' : `${currentIndex >= 0 ? currentIndex + 1 : 0} of ${visible.length}`}
        </span>
        <IconButton label={searching ? 'Clear search' : 'Search'} shortcut="⌘F" active={searching} onClick={() => {
          if (searching) onFilterChange({ ...filter, search: '' });
          setSearching(!searching);
        }}>
          {searching ? <X size={14} /> : <Search size={14} />}
        </IconButton>
        <IconButton label="Import photos" shortcut="⌘O" onClick={onAdd}>
          <Plus size={15} />
        </IconButton>
      </div>
      {inTrash && trashCount > 0 && onEmptyTrash && (
        <div className="px-1.5 pt-1.5">
          <button
            type="button"
            className={`pg-chip-btn w-full ${confirmEmpty ? 'text-danger-text' : ''}`}
            onClick={() => {
              if (!confirmEmpty) {
                setConfirmEmpty(true);
                return;
              }
              setConfirmEmpty(false);
              onEmptyTrash();
            }}
            onBlur={() => setConfirmEmpty(false)}
            title="Deletes these photos and their edits permanently"
          >
            {confirmEmpty ? `Delete ${trashCount} forever` : 'Empty trash'}
          </button>
        </div>
      )}
      {searching && (
        <div className="px-1.5 pt-1.5">
          <input
            autoFocus
            type="search"
            aria-label="Search photos"
            placeholder="Bride laughing outside"
            className="pg-select w-full"
            value={filter.search}
            onChange={(e) => onFilterChange({ ...filter, search: e.target.value })}
          />
        </div>
      )}
      <ul className="pg-browser-list" aria-label="Photos">
        {visible.map((item) => {
          const selected = selectedIds.includes(item.id);
          const variants = item.variants?.length ?? 1;
          const url = thumbUrl(item);
          return (
            <li key={item.id} className={`pg-cell group ${selected ? 'is-selected' : ''}`} data-item-id={item.id}>
              <button
                type="button"
                className="pg-cell-thumb w-full"
                aria-pressed={selected}
                aria-label={`Select ${item.fileName ?? 'photo'}`}
                onClick={(e) => onSelect(item.id, e.metaKey || e.ctrlKey || e.shiftKey)}
              >
                {url ? <img src={url} alt="" draggable={false} /> : <span className="pg-caption text-pg-text-3">Decoding</span>}
                {variants > 1 && (
                  <span className="pg-cell-badge" title={`${variants} variants`}>
                    {variants}
                  </span>
                )}
                {item.pick === 'pick' && (
                  <span className="pg-cell-badge" style={{ left: 2, right: 'auto' }} title="Pick">
                    <Check size={11} className="inline" />
                  </span>
                )}
                {item.pick === 'reject' && (
                  <span className="pg-cell-badge" style={{ left: 2, right: 'auto' }} title="Reject">
                    <X size={11} className="inline" />
                  </span>
                )}
              </button>
              <button
                type="button"
                aria-label={inTrash ? 'Restore' : 'Move to trash'}
                title={inTrash ? 'Restore' : 'Move to trash (Delete)'}
                className="pg-icon-btn absolute top-1 left-1 opacity-0 group-hover:opacity-100 focus:opacity-100 bg-ground"
                onClick={() => onRemove(item.id)}
              >
                {inTrash ? <Undo2 size={13} /> : <X size={13} />}
              </button>
              <div className="pg-cell-meta">
                <Stars rating={item.rating ?? 0} onRate={(r) => onRate(item.id, r)} />
                {item.colorTag && <span className="pg-tag-dot" style={{ background: `var(--pg-tag-${item.colorTag})` }} title={item.colorTag} />}
              </div>
              <div className="pg-cell-name" title={item.fileName}>
                {middleEllipsis(item.fileName ?? item.id.slice(0, 8))}
              </div>
            </li>
          );
        })}
      </ul>
    </aside>
  );
};
