/**
 * Cull view (capability map §4.3, Releases 3–4): photos in similarity groups, the best of each group marked, assisted
 * review issues (blur, soft face, exposure) on every photo, a loupe whose focus zoom goes to the eyes, and fast
 * keyboard rating. Opens full screen over the studio; Esc returns.
 */
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Focus, X } from 'lucide-react';
import type { ProjectItem } from '../../types';
import { groupSimilar } from '../../services/catalog/grouping';
import { COLOR_TAGS, type ColorTag, type PickState } from '../../services/library';
import { IconButton, Segmented } from '../studio/controls';
import { FocusLoupe } from './FocusLoupe';
import { ISSUE_LABELS, groupContext, reviewIssues, type ReviewIssue } from '../../services/review/review';

interface CullViewProps {
  items: readonly ProjectItem[];
  selectedId: string | undefined;
  pending: number;
  onSelect: (id: string) => void;
  onRate: (id: string, rating: number) => void;
  onPick: (id: string, pick: PickState | null) => void;
  onTag: (id: string, tag: ColorTag) => void;
  /** Flags the best photo of every group of two or more as a pick. */
  onPickBest: (ids: readonly string[]) => void;
  onClose: () => void;
}

type Mode = 'groups' | 'all';
type Show = 'all' | 'issues';

const thumb = (i: ProjectItem) => i.processedUrl || i.originalUrl;

export const CullView: React.FC<CullViewProps> = (p) => {
  const [mode, setMode] = useState<Mode>('groups');
  const [focus, setFocus] = useState(false);
  const [show, setShow] = useState<Show>('all');
  const byId = useMemo(() => new Map(p.items.map((i) => [i.id, i])), [p.items]);
  const allGroups = useMemo(
    () => (mode === 'groups' ? groupSimilar(p.items) : p.items.map((i) => ({ id: i.id, itemIds: [i.id], bestId: i.id }))),
    [p.items, mode],
  );
  // Issues are judged against the photo's own group, so one soft frame in a sharp burst is caught.
  const issues = useMemo(() => {
    const out = new Map<string, readonly ReviewIssue[]>();
    for (const g of allGroups) {
      const members = g.itemIds.map((id) => byId.get(id)).filter((i): i is ProjectItem => Boolean(i));
      const ctx = groupContext(members);
      for (const it of members) out.set(it.id, reviewIssues(it, ctx));
    }
    return out;
  }, [allGroups, byId]);
  const issueCount = useMemo(() => [...issues.values()].filter((v) => v.length > 0).length, [issues]);
  const groups = useMemo(
    () =>
      show === 'all'
        ? allGroups
        : allGroups.map((g) => ({ ...g, itemIds: g.itemIds.filter((id) => (issues.get(id) ?? []).length > 0) })).filter((g) => g.itemIds.length > 0),
    [allGroups, issues, show],
  );
  const bestIds = useMemo(
    () => allGroups.flatMap((g) => (g.itemIds.length > 1 && g.bestId ? [g.bestId] : [])),
    [allGroups],
  );
  const order = useMemo(() => groups.flatMap((g) => g.itemIds), [groups]);
  // The current photo is always one the view shows: a selection hidden by the Issues view moves to the first shown.
  const current = byId.get(p.selectedId && order.includes(p.selectedId) ? p.selectedId : order[0]);
  useEffect(() => {
    if (current && current.id !== p.selectedId) p.onSelect(current.id);
  }, [current, p]);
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
      <div className="pg-cull-head">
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
        <Segmented<Show>
          label="Show"
          value={show}
          options={[
            { value: 'all', label: 'All' },
            { value: 'issues', label: `Issues ${issueCount}` },
          ]}
          onChange={setShow}
        />
        <span className="pg-caption text-pg-text-2 tabular-nums" aria-label="Cull counts">
          {groups.length} groups · {p.items.length} photos · {picks} picks · {rejects} rejects
        </span>
        {p.pending > 0 && <span className="pg-caption text-pg-text-3" title="Similarity, focus, faces and exposure are still being measured">Analysing {p.pending}</span>}
        <span className="flex-1" />
        <button
          type="button"
          className="pg-chip-btn"
          disabled={bestIds.length === 0}
          onClick={() => p.onPickBest(bestIds)}
          title="Flag the best photo of each group as a pick: sharpest eyes, fewest issues"
        >
          Pick best {bestIds.length}
        </button>
        <IconButton label="Focus zoom" shortcut="F" active={focus} onClick={() => setFocus((v) => !v)}>
          <Focus size={15} />
        </IconButton>
        <button type="button" className="pg-chip-btn" onClick={p.onClose} title="Back to the studio (Esc)">
          Done
        </button>
      </div>
      <div className="pg-cull-body">
        <ol className="pg-cull-groups" aria-label="Similarity groups">
          {groups.map((g, gi) => (
            <li key={g.id} className={`pg-cull-group ${gi === groupIndex ? 'is-current' : ''}`} aria-label={`Group ${gi + 1}, ${g.itemIds.length} photos`}>
              <span className="pg-cull-group-n">{gi + 1}</span>
              {g.itemIds.map((id) => {
                const it = byId.get(id);
                if (!it) return null;
                const selected = it.id === current?.id;
                const best = Boolean(g.bestId) && allGroups.some((ag) => ag.id === g.id && ag.itemIds.length > 1) && g.bestId === id;
                const its = issues.get(id) ?? [];
                return (
                  <button
                    key={id}
                    ref={selected ? selectedRef : undefined}
                    type="button"
                    className={`pg-cull-cell ${selected ? 'is-selected' : ''} ${it.pick === 'reject' ? 'is-rejected' : ''}`}
                    aria-pressed={selected}
                    aria-label={`${it.fileName ?? 'Photo'}${best ? ', best in group' : ''}${its.length ? `, ${its.map((x) => ISSUE_LABELS[x].toLowerCase()).join(', ')}` : ''}`}
                    onClick={() => p.onSelect(id)}
                  >
                    {thumb(it) ? <img src={thumb(it)} alt="" draggable={false} /> : <span className="pg-caption">Decoding</span>}
                    {best && <span className="pg-cull-badge" title="Best in group: sharpest eyes, fewest issues">Best</span>}
                    {its.length > 0 && (
                      <span className="pg-cull-issues" title={its.map((x) => ISSUE_LABELS[x]).join(', ')}>
                        <span className="pg-cull-issue">
                          <AlertTriangle size={11} aria-hidden="true" />
                        </span>
                      </span>
                    )}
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
          {current && thumb(current) ? <FocusLoupe url={thumb(current)} focus={focus} facePoint={current.review?.focus} faceBox={current.review?.faceBox} /> : <span className="pg-caption text-pg-text-3">No photo</span>}
          {current && (
            <footer className="pg-viewer-bar is-bottom">
              <span className="flex-1 truncate">{current.fileName}</span>
              <span>{current.rating ?? 0}★</span>
              <span>{current.pick === 'pick' ? 'Pick' : current.pick === 'reject' ? 'Reject' : 'Unflagged'}</span>
              {(issues.get(current.id) ?? []).length > 0 && (
                <span className="pg-cull-issue-list">{(issues.get(current.id) ?? []).map((x) => ISSUE_LABELS[x]).join(' · ')}</span>
              )}
              {current.review?.faces !== undefined && (
                <span title="Faces found on this device">{current.review.faces === 1 ? '1 face' : `${current.review.faces} faces`}</span>
              )}
              {current.sharpness !== undefined && (
                <span title="Relative sharpness of the whole frame, and of the eyes when there is a face">
                  Sharpness {Math.round(current.review?.faceSharpness ?? current.sharpness)}
                </span>
              )}
            </footer>
          )}
        </section>
      </div>
    </div>
  );
};
