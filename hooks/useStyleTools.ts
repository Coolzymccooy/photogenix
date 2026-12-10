/**
 * State behind the Style tab's Match look and Personal style tools. Both put a photo's recipe somewhere between where
 * it was (`base`) and a finished look (`target`), so they share the Amount slider and its single undo step.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { EditRecipe } from '../services/generated/EditRecipe';
import type { ProjectItem } from '../types';
import { createDefaultRecipe } from '../services/variantManager';
import { recipesEqual } from '../services/recipeStore';
import { urlToPreviewBytes } from '../services/previewRenderer';
import { renderPreviewAndHistogramUnified } from '../services/engineClient';
import { blendLook, rebaseLook } from '../services/style/blendRecipe';
import type { LookStats } from '../services/style/lookStats';
import { matchLook, measureRendered, type LookRenderer } from '../services/style/matchLook';
import { applyStyle, isEdited, learnStyle, type PersonalStyle } from '../services/style/personalStyle';

export interface LookChange {
  readonly itemId: string;
  /** The recipe before the look was first applied. */
  readonly base: EditRecipe;
  readonly next: EditRecipe;
}

export interface MatchReference {
  readonly kind: 'photo' | 'file';
  /** Photo id, or a fresh id for a file. */
  readonly id: string;
  readonly name: string;
  readonly thumbUrl: string;
}

type Tool = 'match' | 'style';

/** The look last applied by a tool, still adjustable by its Amount slider while the photo has not moved on. */
interface Applied {
  readonly tool: Tool;
  readonly amount: number;
  readonly looks: ReadonlyMap<string, { readonly base: EditRecipe; readonly target: EditRecipe }>;
}

interface Args {
  items: readonly ProjectItem[];
  selectedIds: readonly string[];
  currentItem: ProjectItem | undefined;
  styles: readonly PersonalStyle[];
  onSaveStyle: (style: PersonalStyle) => void;
  /** A photo's committed recipe. */
  recipeOf: (itemId: string) => EditRecipe | null;
  /** Commits looks, each as one undo step over its `base`. */
  applyLooks: (changes: readonly LookChange[]) => void;
  /** Shows a look on one photo without committing it. */
  draftLook: (itemId: string, next: EditRecipe) => void;
  /** The unedited pixels the engine works from for a photo, as an image file. */
  sourceBytes: (item: ProjectItem) => Promise<Uint8Array>;
  /** The same for a file that is not in the library. */
  fileBytes: (file: File) => Promise<Uint8Array>;
  announce: (label: string, value: string) => void;
}

export interface StyleToolsState {
  readonly match: {
    readonly reference: MatchReference | null;
    /** Library photos that can be a reference. */
    readonly choices: readonly ProjectItem[];
    readonly amount: number;
    readonly busy: boolean;
    readonly error: string | null;
    readonly canMatch: boolean;
    choosePhoto: (item: ProjectItem) => void;
    chooseFile: (file: File) => Promise<void>;
    run: () => Promise<void>;
    setAmount: (v: number, commit: boolean) => void;
  };
  readonly personal: {
    readonly styles: readonly PersonalStyle[];
    /** Edited photos a new style would learn from. */
    readonly editedCount: number;
    readonly amount: number;
    /** Photos Apply would change. */
    readonly targetCount: number;
    learn: (name: string) => void;
    apply: (style: PersonalStyle) => void;
    setAmount: (v: number, commit: boolean) => void;
  };
}

/** Small enough to render a dozen times in a blink, big enough to measure. */
const MEASURE_EDGE = 256;

async function rendererFor(bytes: Uint8Array): Promise<LookRenderer> {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
  try {
    const small = await urlToPreviewBytes(url, MEASURE_EDGE);
    return (recipe) => renderPreviewAndHistogramUnified(small, recipe);
  } finally {
    URL.revokeObjectURL(url);
  }
}

const isLivePhoto = (i: ProjectItem) => i.mediaType === 'image' && !i.trashedAt && Boolean(i.originalUrl);
const photoUrl = (i: ProjectItem) => i.processedUrl || i.originalUrl;

export function useStyleTools(args: Args): StyleToolsState {
  const latest = useRef(args);
  latest.current = args;
  const { items, selectedIds, currentItem, styles } = args;

  const [reference, setReference] = useState<MatchReference | null>(null);
  const fileStats = useRef<{ id: string; stats: LookStats; url: string } | null>(null);
  const [amounts, setAmounts] = useState<Readonly<Record<Tool, number>>>({ match: 100, style: 100 });
  const amountsRef = useRef(amounts);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const applied = useRef<Applied | null>(null);

  useEffect(
    () => () => {
      if (fileStats.current) URL.revokeObjectURL(fileStats.current.url);
    },
    [],
  );

  const commit = useCallback((next: Applied) => {
    const changes = [...next.looks].map(([itemId, l]) => ({ itemId, base: l.base, next: blendLook(l.base, l.target, next.amount) }));
    applied.current = next;
    latest.current.applyLooks(changes);
  }, []);

  const setAmount = useCallback(
    (tool: Tool, amount: number, isCommit: boolean) => {
      amountsRef.current = { ...amountsRef.current, [tool]: amount };
      setAmounts(amountsRef.current);
      const now = applied.current;
      if (!now || now.tool !== tool) return;
      // Photos edited since keep their edits: only those still showing this look follow the slider.
      const live = [...now.looks].filter(([id, l]) => {
        const present = latest.current.recipeOf(id);
        return present && recipesEqual(present, blendLook(l.base, l.target, now.amount));
      });
      if (live.length === 0) return;
      if (isCommit) {
        commit({ tool, amount, looks: new Map(live) });
        return;
      }
      const currentId = latest.current.currentItem?.id;
      const shown = live.find(([id]) => id === currentId);
      if (shown) latest.current.draftLook(shown[0], blendLook(shown[1].base, shown[1].target, amount));
    },
    [commit],
  );

  const choosePhoto = useCallback((item: ProjectItem) => {
    setReference({ kind: 'photo', id: item.id, name: item.fileName ?? 'Photo', thumbUrl: photoUrl(item) });
    setError(null);
  }, []);

  const chooseFile = useCallback(async (file: File) => {
    setBusy(true);
    setError(null);
    try {
      const bytes = await latest.current.fileBytes(file);
      const stats = await measureRendered(await rendererFor(bytes), createDefaultRecipe());
      if (fileStats.current) URL.revokeObjectURL(fileStats.current.url);
      const url = URL.createObjectURL(new Blob([bytes as BlobPart]));
      const id = crypto.randomUUID();
      fileStats.current = { id, stats, url };
      setReference({ kind: 'file', id, name: file.name, thumbUrl: url });
    } catch (err) {
      console.error('[photogenix-match] reference not readable', err);
      setError('Could not read photo');
    } finally {
      setBusy(false);
    }
  }, []);

  const run = useCallback(async () => {
    const a = latest.current;
    const item = a.currentItem;
    if (!item || !reference) return;
    setBusy(true);
    setError(null);
    try {
      let stats: LookStats;
      if (reference.kind === 'file') {
        if (fileStats.current?.id !== reference.id) throw new Error('Reference file is gone');
        stats = fileStats.current.stats;
      } else {
        const photo = a.items.find((i) => i.id === reference.id);
        if (!photo) {
          setReference(null);
          setError('Reference is gone');
          return;
        }
        stats = await measureRendered(await rendererFor(await a.sourceBytes(photo)), a.recipeOf(photo.id) ?? createDefaultRecipe());
      }
      const before = a.recipeOf(item.id) ?? createDefaultRecipe();
      const matched = await matchLook(await rendererFor(await a.sourceBytes(item)), before, stats);
      // Edits made while it was measuring are kept, and are what undo goes back to.
      const base = latest.current.recipeOf(item.id) ?? before;
      if (matched === before) {
        latest.current.announce('Match look', 'already matches');
        return;
      }
      commit({ tool: 'match', amount: amountsRef.current.match, looks: new Map([[item.id, { base, target: rebaseLook(before, matched, base) }]]) });
      latest.current.announce('Match look', 'applied');
    } catch (err) {
      console.error('[photogenix-match] match failed', err);
      setError('Match failed');
    } finally {
      setBusy(false);
    }
  }, [commit, reference]);

  const choices = useMemo(() => items.filter((i) => isLivePhoto(i) && i.id !== currentItem?.id), [items, currentItem?.id]);

  const pool = useMemo(() => {
    const chosen = new Set(selectedIds);
    return items.filter((i) => isLivePhoto(i) && (selectedIds.length < 2 || chosen.has(i.id)) && isEdited(i.recipe));
  }, [items, selectedIds]);

  const targets = useMemo(() => {
    const chosen = new Set(selectedIds);
    return items.filter((i) => isLivePhoto(i) && chosen.has(i.id));
  }, [items, selectedIds]);

  const learn = useCallback(
    (name: string) => {
      const style = learnStyle(name, pool);
      if (!style) return;
      latest.current.onSaveStyle(style);
      latest.current.announce(style.name, 'saved');
    },
    [pool],
  );

  const apply = useCallback(
    (style: PersonalStyle) => {
      const looks = new Map(
        targets.map((i) => {
          const base = latest.current.recipeOf(i.id) ?? createDefaultRecipe();
          return [i.id, { base, target: applyStyle(base, style, i.exif) }] as const;
        }),
      );
      if (looks.size === 0) return;
      commit({ tool: 'style', amount: amountsRef.current.style, looks });
      latest.current.announce(style.name, 'applied');
    },
    [commit, targets],
  );

  return {
    match: {
      reference,
      choices,
      amount: amounts.match,
      busy,
      error,
      canMatch: Boolean(currentItem && reference && !busy && isLivePhoto(currentItem)),
      choosePhoto,
      chooseFile,
      run,
      setAmount: (v, c) => setAmount('match', v, c),
    },
    personal: {
      styles,
      editedCount: pool.length,
      amount: amounts.style,
      targetCount: targets.length,
      learn,
      apply,
      setAmount: (v, c) => setAmount('style', v, c),
    },
  };
}
