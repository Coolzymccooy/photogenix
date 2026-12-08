/** Library tab tools for Release 3: projects, collections, keywords, filters and sort, metadata. */
import React, { useMemo, useState } from 'react';
import { FolderOpen, Images, Sparkles, Trash2, X } from 'lucide-react';
import { useLibrary } from '../../hooks/useLibrary';
import { cameraName, COLOR_TAGS, DEFAULT_FILTER, isFilterActive, type ColorTag } from '../../services/library';
import { inCollection, keywordCounts } from '../../services/catalog/catalog';
import { SORT_ORDERS, type SortKey } from '../../services/catalog/sort';
import { captureLine } from '../../services/catalog/exif';
import { IconButton, Segmented } from './controls';
import { InlineName } from './InlineName';

const Row: React.FC<{ active?: boolean; onClick: () => void; label: string; count?: number; icon?: React.ReactNode; children?: React.ReactNode }> = ({
  active,
  onClick,
  label,
  count,
  icon,
  children,
}) => (
  <div className={`pg-list-row ${active ? 'is-active' : ''}`}>
    <button type="button" className="pg-list-main" aria-pressed={active} onClick={onClick} title={label}>
      {icon}
      <span className="truncate">{label}</span>
      {count !== undefined && <span className="pg-list-count">{count}</span>}
    </button>
    {children}
  </div>
);

/* ---------- projects ---------- */

export const ProjectsBody: React.FC = () => {
  const lib = useLibrary();
  return (
    <div>
      {lib.catalog.projects.map((p) => (
        <Row key={p.id} label={p.name} active={p.id === lib.catalog.activeProjectId} onClick={() => lib.openProject(p.id)} icon={<FolderOpen size={13} />} />
      ))}
      <div className="pg-row">
        <InlineName label="New project" placeholder="Project name" onSave={lib.newProject} />
        <InlineName
          label="Rename project"
          placeholder="Project name"
          initial={lib.catalog.projects.find((p) => p.id === lib.catalog.activeProjectId)?.name}
          onSave={(n) => lib.renameProject(lib.catalog.activeProjectId, n)}
          trigger={<button type="button" className="pg-chip-btn">Rename</button>}
        />
      </div>
    </div>
  );
};

/* ---------- collections ---------- */

export const CollectionsBody: React.FC = () => {
  const lib = useLibrary();
  const cols = lib.catalog.collections.filter((c) => c.projectId === lib.catalog.activeProjectId);
  const live = lib.projectItems.filter((i) => !i.trashedAt);
  const trashed = lib.projectItems.length - live.length;
  const hasSelection = lib.selected.length > 0;
  return (
    <div>
      <Row label="All photos" count={live.length} active={lib.scope.kind === 'all'} onClick={() => lib.setScope({ kind: 'all' })} icon={<Images size={13} />} />
      {cols.map((c) => {
        const active = lib.scope.kind === 'collection' && lib.scope.id === c.id;
        const count = live.filter((i) => inCollection(i, c)).length;
        return (
          <Row
            key={c.id}
            label={c.name}
            count={count}
            active={active}
            onClick={() => lib.setScope({ kind: 'collection', id: c.id })}
            icon={c.kind === 'smart' ? <Sparkles size={13} /> : <Images size={13} />}
          >
            {c.kind === 'album' && hasSelection && (
              <button type="button" className="pg-chip-btn" onClick={() => lib.addSelectionToAlbum(c.id)} title={`Add ${lib.selected.length} selected`}>
                Add
              </button>
            )}
            {c.kind === 'album' && active && hasSelection && (
              <button type="button" className="pg-chip-btn" onClick={() => lib.removeSelectionFromAlbum(c.id)} title="Remove selected from album">
                Remove
              </button>
            )}
            <IconButton label={`Delete ${c.name}`} onClick={() => lib.deleteCollection(c.id)}>
              <X size={13} />
            </IconButton>
          </Row>
        );
      })}
      <Row label="Trash" count={trashed} active={lib.scope.kind === 'trash'} onClick={() => lib.setScope({ kind: 'trash' })} icon={<Trash2 size={13} />} />
      <div className="pg-row">
        <InlineName label="New album from selection" placeholder="Album name" onSave={(n) => lib.newAlbum(n, true)} trigger={<button type="button" className="pg-chip-btn">New album</button>} />
        <InlineName
          label="New smart album from current filter"
          placeholder="Smart album name"
          onSave={lib.newSmartAlbum}
          trigger={
            <button type="button" className="pg-chip-btn" disabled={!isFilterActive(lib.filter)} title="Saves the current filter">
              Smart album
            </button>
          }
        />
      </div>
    </div>
  );
};

/* ---------- filters and sort ---------- */

const uniq = (values: readonly (string | undefined)[]): string[] => [...new Set(values.filter((v): v is string => Boolean(v)))].sort();

export const FiltersBody: React.FC = () => {
  const { filter, setFilter, sort, setSort, projectItems } = useLibrary();
  const cameras = useMemo(() => uniq(projectItems.map(cameraName)), [projectItems]);
  const lenses = useMemo(() => uniq(projectItems.map((i) => i.exif?.lens)), [projectItems]);
  const keywords = useMemo(() => keywordCounts(projectItems).map((k) => k.keyword), [projectItems]);
  const select = (label: string, value: string | undefined, options: readonly string[], onChange: (v: string | undefined) => void) => (
    <div className="pg-row">
      <label className="pg-row-label">{label}</label>
      <select aria-label={`${label} filter`} className="pg-select flex-1 min-w-0" value={value ?? ''} onChange={(e) => onChange(e.target.value || undefined)} disabled={options.length === 0}>
        <option value="">Any</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
    </div>
  );
  return (
    <div className="space-y-1">
      <div className="pg-row">
        <label className="pg-row-label" htmlFor="sort-order">Sort</label>
        <select id="sort-order" className="pg-select flex-1 min-w-0" value={sort.key} onChange={(e) => setSort(e.target.value as SortKey, sort.descending)}>
          {SORT_ORDERS.map((o) => (
            <option key={o.key} value={o.key}>
              {o.label}
            </option>
          ))}
        </select>
        <button type="button" className="pg-chip-btn" aria-label="Reverse order" aria-pressed={sort.descending} onClick={() => setSort(sort.key, !sort.descending)} title="Reverse order">
          {sort.descending ? '↓' : '↑'}
        </button>
      </div>
      <div className="pg-row">
        <span className="pg-row-label">Rating</span>
        <Segmented
          label="Minimum rating"
          value={String(filter.minRating) as '0' | '1' | '2' | '3' | '4' | '5'}
          options={(['0', '1', '2', '3', '4', '5'] as const).map((v) => ({ value: v, label: v === '0' ? 'All' : `${v}★` }))}
          onChange={(v) => setFilter({ ...filter, minRating: Number(v) })}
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
          onChange={(v) => setFilter({ ...filter, pick: v })}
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
                onClick={() => setFilter({ ...filter, tags: on ? filter.tags.filter((x: ColorTag) => x !== t.id) : [...filter.tags, t.id] })}
              >
                <span className="pg-tag-dot" style={{ background: `var(--pg-tag-${t.id})` }} />
              </button>
            );
          })}
        </div>
      </div>
      {select('Keyword', filter.keyword, keywords, (keyword) => setFilter({ ...filter, keyword }))}
      {select('Camera', filter.camera, cameras, (camera) => setFilter({ ...filter, camera }))}
      {select('Lens', filter.lens, lenses, (lens) => setFilter({ ...filter, lens }))}
      {isFilterActive(filter) && (
        <button type="button" className="pg-chip-btn" onClick={() => setFilter(DEFAULT_FILTER)}>
          Clear filters
        </button>
      )}
    </div>
  );
};

/* ---------- keywords ---------- */

export const KeywordsBody: React.FC = () => {
  const lib = useLibrary();
  const [text, setText] = useState('');
  const library = useMemo(() => keywordCounts(lib.projectItems), [lib.projectItems]);
  const onSelection = useMemo(() => keywordCounts(lib.selected), [lib.selected]);
  const add = () => {
    const words = text.split(',').map((w) => w.trim()).filter(Boolean);
    if (words.length) lib.addKeywordsToSelection(words);
    setText('');
  };
  return (
    <div className="space-y-1">
      <div className="pg-row">
        <input
          aria-label="Add keywords to selected photos"
          placeholder="Add keywords"
          className="pg-select flex-1 min-w-0"
          value={text}
          disabled={lib.selected.length === 0}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && add()}
          title="Comma-separated; applies to every selected photo"
        />
        <button type="button" className="pg-chip-btn" onClick={add} disabled={!text.trim() || lib.selected.length === 0}>
          Add
        </button>
      </div>
      <div className="flex flex-wrap gap-1" aria-label="Keywords on selection">
        {onSelection.map((k) => (
          <span key={k.keyword} className="pg-keyword">
            {k.keyword}
            {lib.selected.length > 1 && <span className="pg-list-count">{k.count}</span>}
            <button type="button" aria-label={`Remove ${k.keyword}`} title={`Remove ${k.keyword}`} onClick={() => lib.removeKeywordFromSelection(k.keyword)}>
              <X size={11} />
            </button>
          </span>
        ))}
      </div>
      {library.length > 0 && (
        <div aria-label="Keyword library">
          {library.map((k) => (
            <Row
              key={k.keyword}
              label={k.keyword}
              count={k.count}
              active={lib.filter.keyword?.toLowerCase() === k.keyword.toLowerCase()}
              onClick={() => lib.setFilter({ ...lib.filter, keyword: lib.filter.keyword === k.keyword ? undefined : k.keyword })}
            />
          ))}
        </div>
      )}
    </div>
  );
};

/* ---------- metadata ---------- */

const MetaField: React.FC<{ label: string; value: string | undefined; mixed: boolean; onSave: (v: string) => void }> = ({ label, value, mixed, onSave }) => {
  const [draft, setDraft] = useState<string | null>(null);
  return (
    <div className="pg-row">
      <label className="pg-row-label">{label}</label>
      <input
        aria-label={label}
        className="pg-select flex-1 min-w-0"
        placeholder={mixed ? 'Mixed' : ''}
        value={draft ?? value ?? ''}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (draft !== null && draft !== (value ?? '')) onSave(draft);
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(null);
          }
        }}
      />
    </div>
  );
};

export const MetadataBody: React.FC<{ size: { w: number; h: number } | null; onExportXmp: () => void }> = ({ size, onExportXmp }) => {
  const lib = useLibrary();
  const sel = lib.selected;
  if (sel.length === 0) return <p className="pg-caption text-pg-text-3">No photo</p>;
  const first = sel[0];
  const common = (pick: (i: (typeof sel)[number]) => string | undefined) => {
    const values = new Set(sel.map(pick));
    return { value: values.size === 1 ? [...values][0] : undefined, mixed: values.size > 1 };
  };
  const e = first.exif;
  const rows: readonly [string, string | undefined][] = sel.length === 1
    ? [
        ['File', first.fileName],
        ['Camera', cameraName(first)],
        ['Lens', e?.lens],
        ['Exposure', captureLine(e).join(' · ') || undefined],
        ['Captured', e?.capturedAt ? new Date(e.capturedAt).toLocaleString() : undefined],
        ['Pixels', size ? `${size.w} × ${size.h}` : e?.width && e?.height ? `${e.width} × ${e.height}` : undefined],
        ['Format', first.fileExtension?.toUpperCase()],
      ]
    : [['Selected', `${sel.length} photos`]];
  const caption = common((i) => i.caption);
  const creator = common((i) => i.creator);
  const copyright = common((i) => i.copyright);
  return (
    <div className="space-y-1">
      <dl className="pg-meta-grid">
        {rows.filter(([, v]) => v).map(([k, v]) => (
          <React.Fragment key={k}>
            <dt>{k}</dt>
            <dd title={v}>{v}</dd>
          </React.Fragment>
        ))}
      </dl>
      <MetaField label="Caption" {...caption} onSave={(v) => lib.editSelection({ caption: v })} />
      <MetaField label="Creator" {...creator} onSave={(v) => lib.editSelection({ creator: v })} />
      <MetaField label="Copyright" {...copyright} onSave={(v) => lib.editSelection({ copyright: v })} />
      <button type="button" className="pg-chip-btn w-full" onClick={onExportXmp} title="Rating, label, keywords, caption and edits as .xmp files">
        Export XMP sidecars
      </button>
    </div>
  );
};
