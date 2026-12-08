/**
 * Cull view (capability map §4.3, Release 3): photos in similarity groups, the sharpest of each group marked, a loupe
 * with focus zoom, and fast keyboard rating. Opens full screen over the studio; Esc returns.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Focus, X } from 'lucide-react';
import type { ProjectItem } from '../../types';
import { groupSimilar } from '../../services/catalog/grouping';
import { COLOR_TAGS, type ColorTag, type PickState } from '../../services/library';
import { IconButton, Segmented } from '../studio/controls';
import { FocusLoupe } from './FocusLoupe';

interface CullViewProps {
  items: readonly ProjectItem[];
  selectedId: string | undefined;
  pending: number;
  onSelect: (id: string) => void;
  onRate: (id: string, rating: number) => void;
  onPick: (id: string, pick: PickState | null) => void;
  onTag: (id: string, tag: ColorTag) => void;
  onClose: () => void;
}

type Mode = 'groups' | 'all';

const thumb = (i: ProjectItem) => i.processedUrl || i.originalUrl;

export const CullView: React.FC<CullViewProps> = (p) => {
  const [mode, setMode] = useState<Mode>('groups');
  const [focus, setFocus] = useState(false);
  const groups = useMemo(
    () => (mode === 'groups' ? groupSimilar(p.items) : p.items.map((i) => ({ id: i.id, itemIds: [i.id], bestId: i.id }))),
    [p.items, mode],
  );
  const byId = useMemo(() => new Map(p.items.map((i) => [i.id, i])), [p.items]);
  const order = useMemo(() => groups.flatMap((g) => g.itemIds), [groups]);
  const current = (p.selectedId && byId.get(p.selectedId)) || byId.get(order[0]);
  const groupIndex = groups.findIndex((g) => current && g.itemIds.includes(current.id));
  const selectedRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    selectedRef.current?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current?.id]);

  const keys = useRef({ order, groups, groupIndex, current, p });
  keys.current = { order, groups, groupIndex, current, p };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const { order: o, groups: g, groupIndex: gi, current: cur, p: props } = keys.current;
      if (!cur || e.metaKey || e.ctrlKey) return;
      const idx = o.indexOf(cur.id);
      const go = (id: string | undefined) => id && props.onSelect(id);
      const tag = COLOR_TAGS.find((t) => t.key === e.key);
      if (e.key === 'Escape') props.onClose();
      else if (e.key === 'ArrowRight') go(o[Math.min(o.length - 1, idx + 1)]);
      else if (e.key === 'ArrowLeft') go(o[Math.max(0, idx - 1)]);
      else if (e.key === 'ArrowDown') go(g[Math.min(g.length - 1, gi + 1)]?.itemIds[0]);
      else if (e.key === 'ArrowUp') go(g[Math.max(0, gi - 1)]?.itemIds[0]);
      else if (/^[0-5]$/.test(e.key)) props.onRate(cur.id, Number(e.key));
      else if (e.key === 'p' || e.key === 'P') props.onPick(cur.id, 'pick');
      else if (e.key === 'x' || e.key === 'X') props.onPick(cur.id, 'reject');
      else if (e.key === 'u' || e.key === 'U') props.onPick(cur.id, null);
      else if (e.key === 'f' || e.key === 'F') setFocus((v) => !v);
      else if (tag) props.onTag(cur.id, tag.id);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const picks = p.items.filter((i) => i.pick === 'pick').length;
  const rejects = p.items.filter((i) => i.pick === 'reject').length;

  return (
    <div className="pg-cull" role="dialog" aria-modal="true" aria-label="Cull">
      <header className="pg-cull-head">
        <span className="pg-cull-title">Cull</span>
        <Segmented<Mode>
          label="Grouping"
          value={mode}
          options={[
            { value: 'groups', label: 'Similar' },
            { value: 'all', label: 'All' },
          ]}
          onChange={setMode}
        />
        <span className="pg-caption text-pg-text-2 tabular-nums" aria-label="Cull counts">
          {groups.length} groups · {p.items.length} photos · {picks} picks · {rejects} rejects
        </span>
        {p.pending > 0 && <span className="pg-caption text-pg-text-3" title="Similarity and sharpness are still being measured">Analysing {p.pending}</span>}
        <span className="flex-1" />
        <IconButton label="Focus zoom" shortcut="F" active={focus} onClick={() => setFocus((v) => !v)}>
          <Focus size={15} />
        </IconButton>
        <button type="button" className="pg-chip-btn" onClick={p.onClose} title="Back to the studio (Esc)">
          Done
        </button>
      </header>
      <div className="pg-cull-body">
        <ol className="pg-cull-groups" aria-label="Similarity groups">
          {groups.map((g, gi) => (
            <li key={g.id} className={`pg-cull-group ${gi === groupIndex ? 'is-current' : ''}`} aria-label={`Group ${gi + 1}, ${g.itemIds.length} photos`}>
              <span className="pg-cull-group-n">{gi + 1}</span>
              {g.itemIds.map((id) => {
                const it = byId.get(id);
                if (!it) return null;
                const selected = it.id === current?.id;
                const best = g.itemIds.length > 1 && g.bestId === id;
                return (
                  <button
                    key={id}
                    ref={selected ? selectedRef : undefined}
                    type="button"
                    className={`pg-cull-cell ${selected ? 'is-selected' : ''} ${it.pick === 'reject' ? 'is-rejected' : ''}`}
                    aria-pressed={selected}
                    aria-label={`${it.fileName ?? 'Photo'}${best ? ', sharpest' : ''}`}
                    onClick={() => p.onSelect(id)}
                  >
                    {thumb(it) ? <img src={thumb(it)} alt="" draggable={false} /> : <span className="pg-caption">Decoding</span>}
                    {best && <span className="pg-cull-badge" title="Sharpest in group">Sharpest</span>}
                    <span className="pg-cull-meta">
                      <span>{'★'.repeat(it.rating ?? 0)}</span>
                      {it.pick === 'pick' && <Check size={12} aria-label="Pick" />}
                      {it.pick === 'reject' && <X size={12} aria-label="Reject" />}
                      {it.colorTag && <span className="pg-tag-dot" style={{ background: `var(--pg-tag-${it.colorTag})` }} />}
                    </span>
                  </button>
                );
              })}
            </li>
          ))}
        </ol>
        <section className="pg-cull-loupe" aria-label="Loupe">
          {current && thumb(current) ? <FocusLoupe url={thumb(current)} focus={focus} /> : <span className="pg-caption text-pg-text-3">No photo</span>}
          {current && (
            <footer className="pg-viewer-bar is-bottom">
              <span className="flex-1 truncate">{current.fileName}</span>
              <span>{current.rating ?? 0}★</span>
              <span>{current.pick === 'pick' ? 'Pick' : current.pick === 'reject' ? 'Reject' : 'Unflagged'}</span>
              {current.sharpness !== undefined && <span title="Relative sharpness">Sharpness {Math.round(current.sharpness)}</span>}
            </footer>
          )}
        </section>
      </div>
    </div>
  );
};
