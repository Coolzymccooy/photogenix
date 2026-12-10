/**
 * The Deliver tab: client galleries out, client responses in, favourites onto the catalog, print orders. Works offline
 * with no account. Lives in App so an export carries on, and a half-filled form survives, while the tab is closed.
 */
import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { ProjectItem } from '../types';
import type { LibraryState } from './useLibrary';
import { createDefaultRecipe } from '../services/variantManager';
import { sortItems } from '../services/catalog/sort';
import { DEFAULT_FILTER } from '../services/library';
import { saveFiles } from '../services/saveFile';
import { applyMark, catalogIds, handOver, keepMarks, planMark, undoAlbum, undoMark, type Mark } from '../services/deliver/apply';
import { buildGalleryHtml, galleryPhotoId, localDate, orderFileName, photoPath, safeName, thumbPath, validateOptions, type GalleryPage } from '../services/deliver/gallery';
import { EMPTY_PRICE_LIST, loadPriceList, orderTotals, savePriceList, type PriceList } from '../services/deliver/prices';
import { renderFullJpeg, webPictures, type PhotoSource } from '../services/deliver/render';
import { LIMITS, parseResponse, type GalleryRecord } from '../services/deliver/response';
import { photosFor } from '../services/deliver/sources';
import { deleteResponse, loadDeliver, putGallery, putResponse, type AppliedMark, type StoredResponse } from '../services/deliver/store';
import { openFolderTarget, openZipTarget } from '../services/deliver/targets';

const PREVIEW_EDGE = { standard: 2048, low: 1200 } as const;
const THUMB_EDGE = 600;

export interface GalleryDraft {
  /** "selection", "all", "rating:N" or "album:<id>" (services/deliver/sources.ts). */
  readonly source: string;
  readonly title: string;
  readonly client: string;
  readonly expires: string;
  readonly replyEmail: string;
  readonly preview: keyof typeof PREVIEW_EDGE;
  readonly watermark: string;
  readonly accessCode: string;
  readonly orders: boolean;
}

const EMPTY_DRAFT: GalleryDraft = { source: 'selection', title: '', client: '', expires: '', replyEmail: '', preview: 'standard', watermark: '', accessCode: '', orders: true };

/** A response with the gallery it answers. */
export interface ClientEntry {
  readonly stored: StoredResponse;
  readonly gallery: GalleryRecord;
}

export type ApplyChoice = Mark | { readonly kind: 'album' };

export type DeliverTool = 'galleries' | 'favourites' | 'orders';

export interface DeliverState {
  readonly draft: GalleryDraft;
  setDraft: (patch: Partial<GalleryDraft>) => void;
  readonly draftPhotos: readonly ProjectItem[];
  /** Photos done so far while a gallery or order is being made. */
  readonly progress: { readonly tool: DeliverTool; readonly done: number; readonly total: number } | null;
  /** The last result, in a few words, and the tool it belongs to. */
  readonly message: { readonly tool: DeliverTool; readonly text: string } | null;
  exportGallery: (to: 'folder' | 'zip') => Promise<void>;
  cancel: () => void;
  /** Newest first. */
  readonly clients: readonly ClientEntry[];
  importFiles: (files: readonly File[]) => Promise<void>;
  importText: (text: string) => Promise<boolean>;
  applyFavourites: (entry: ClientEntry, choice: ApplyChoice) => Promise<void>;
  undoFavourites: (entry: ClientEntry) => Promise<void>;
  removeClient: (entry: ClientEntry) => Promise<void>;
  /** The catalog photo behind a gallery photo; undefined once deleted. */
  photoOf: (entry: ClientEntry, photoId: string) => ProjectItem | undefined;
  showFavourites: (entry: ClientEntry) => void;
  readonly prices: PriceList;
  setPrices: (list: PriceList) => void;
  exportOrder: (entry: ClientEntry) => Promise<void>;
}

interface Args {
  items: readonly ProjectItem[];
  setItems: React.Dispatch<React.SetStateAction<ProjectItem[]>>;
  lib: LibraryState;
  selectedIds: readonly string[];
  selectPhotos: (ids: string[]) => void;
  /** The bytes an export of this photo starts from. */
  getSource: (item: ProjectItem) => Promise<PhotoSource>;
  onError: (message: string) => void;
}

const newId = (): string => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
const baseName = (item: ProjectItem): string => (item.fileName ?? item.id.slice(0, 8)).replace(/\.[^.]+$/, '');
const clientName = (e: ClientEntry): string => e.stored.response.client.name || e.gallery.client || 'Client';

/** Both lists, with the second's entry where an id is in both. */
const mergeById = <T extends { readonly id: string }>(a: readonly T[], b: readonly T[]): readonly T[] => [...new Map([...a, ...b].map((x) => [x.id, x])).values()];

/** An error whose message is already written for the photographer. */
class Shown extends Error {}

export function useDeliverState({ items, setItems, lib, selectedIds, selectPhotos, getSource, onError }: Args): DeliverState {
  const [draft, setDraftState] = useState<GalleryDraft>(EMPTY_DRAFT);
  const [progress, setProgress] = useState<DeliverState['progress']>(null);
  const [message, setMessage] = useState<DeliverState['message']>(null);
  const [galleries, setGalleries] = useState<readonly GalleryRecord[]>([]);
  const [responses, setResponses] = useState<readonly StoredResponse[]>([]);
  const [prices, setPriceState] = useState<PriceList>(loadPriceList);
  const cancelled = useRef(false);
  const busy = useRef(false);
  const itemsRef = useRef(items);
  itemsRef.current = items;
  // For imports that arrive one after another, before React has drawn the first.
  const responsesRef = useRef(responses);
  responsesRef.current = responses;
  const loaded = useRef<Promise<{ galleries: readonly GalleryRecord[]; responses: readonly StoredResponse[] }> | null>(null);

  const fail = useCallback(
    (what: string, err: unknown) => {
      console.error('[photogenix-deliver]', what, err);
      onError(err instanceof Shown ? err.message : what);
    },
    [onError],
  );

  useEffect(() => {
    loaded.current ??= loadDeliver();
    loaded.current
      .then((d) => {
        setGalleries((prev) => mergeById(d.galleries, prev));
        setResponses((prev) => mergeById(d.responses, prev));
      })
      .catch((err) => fail('Could not load galleries', err));
    // Once, on start.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const draftPhotos = useMemo(
    () => sortItems(photosFor(draft.source, items, lib.catalog, selectedIds), lib.sort.key, lib.sort.descending),
    [draft.source, items, lib.catalog, lib.sort, selectedIds],
  );

  const clients = useMemo<readonly ClientEntry[]>(() => {
    const byId = new Map(galleries.map((g) => [g.id, g]));
    return responses
      .flatMap((stored) => {
        const gallery = byId.get(stored.response.galleryId);
        return gallery ? [{ stored, gallery }] : [];
      })
      .sort((a, b) => b.stored.importedAt - a.stored.importedAt);
  }, [galleries, responses]);

  /** Renders one photo with its edits at full size. */
  const render = useCallback(
    async (item: ProjectItem): Promise<Blob> => {
      try {
        return await renderFullJpeg(await getSource(item), item.recipe ?? createDefaultRecipe());
      } catch (err) {
        console.error('[photogenix-deliver] render', err);
        throw new Shown(`Could not render ${item.fileName ?? 'a photo'}`);
      }
    },
    [getSource],
  );

  /** Runs one long job at a time, with progress and Cancel. */
  const runJob = useCallback(
    async (tool: DeliverTool, what: string, total: number, job: (step: (done: number) => Promise<boolean>) => Promise<string>) => {
      if (busy.current) return;
      busy.current = true;
      cancelled.current = false;
      setMessage(null);
      setProgress({ tool, done: 0, total });
      try {
        const text = await job(async (done) => {
          setProgress({ tool, done, total });
          await new Promise((r) => window.setTimeout(r, 0));
          return cancelled.current;
        });
        setMessage({ tool, text });
      } catch (err) {
        fail(what, err);
      } finally {
        busy.current = false;
        setProgress(null);
      }
    },
    [fail],
  );

  const exportGallery = async (to: 'folder' | 'zip'): Promise<void> => {
    if (busy.current) return;
    const problem = validateOptions({ ...draft, photos: draftPhotos.length }, localDate());
    if (problem) {
      onError(problem);
      return;
    }
    const photos = draftPhotos;
    await runJob('galleries', 'Could not save the gallery', photos.length, async (step) => {
      const name = safeName(draft.title);
      const target = to === 'folder' ? await openFolderTarget(name) : await openZipTarget(name);
      if (!target) return 'Cancelled';
      const rendered: GalleryPage['photos'][number][] = [];
      for (const [i, item] of photos.entries()) {
        if (await step(i)) return 'Cancelled';
        const full = await render(item);
        const [web, thumb] = await webPictures(full, [PREVIEW_EDGE[draft.preview], THUMB_EDGE], draft.watermark.trim());
        await target.write(photoPath(i), web.blob);
        await target.write(thumbPath(i), thumb.blob);
        rendered.push({ id: galleryPhotoId(i), name: baseName(item), width: web.width, height: web.height });
      }
      if (await step(photos.length)) return 'Cancelled';
      const page: GalleryPage = {
        id: newId(),
        title: draft.title.trim(),
        client: draft.client.trim(),
        expires: draft.expires,
        replyEmail: draft.replyEmail.trim(),
        accessCode: draft.accessCode,
        photos: rendered,
        prices: draft.orders ? prices : { ...EMPTY_PRICE_LIST, currency: prices.currency },
      };
      const record: GalleryRecord = {
        id: page.id,
        title: page.title,
        client: page.client,
        projectId: lib.catalog.activeProjectId,
        createdAt: Date.now(),
        expires: page.expires,
        photos: rendered.map((p, i) => ({ id: p.id, itemId: photos[i].id, name: p.name })),
        prices: page.prices,
      };
      // The page goes last, so a gallery cut short never looks finished. It is remembered before it is handed over:
      // a gallery the app does not know could never have its responses read.
      await putGallery(record);
      setGalleries((prev) => [...prev, record]);
      await target.write('index.html', new Blob([buildGalleryHtml(page)], { type: 'text/html' }));
      return (await target.finish()) ? 'Gallery saved' : 'Cancelled';
    });
  };

  const importText = useCallback(
    async (text: string): Promise<boolean> => {
      const known = [...((await loaded.current?.catch(() => null))?.galleries ?? []), ...galleries];
      const parsed = parseResponse(text, known);
      if (parsed.ok === false) {
        onError(parsed.error);
        return false;
      }
      const { response, gallery } = parsed;
      const id = `${gallery.id}:${response.responseId}`;
      const previous = responsesRef.current.find((r) => r.id === id);
      if (previous && Date.parse(previous.response.createdAt) > Date.parse(response.createdAt)) {
        onError('Newer response already imported');
        return false;
      }
      const stored: StoredResponse = { id, response, importedAt: Date.now(), ...(previous?.applied ? { applied: previous.applied } : {}) };
      try {
        await putResponse(stored);
      } catch (err) {
        fail('Could not save the response', err);
        return false;
      }
      responsesRef.current = [...responsesRef.current.filter((r) => r.id !== id), stored];
      setResponses((prev) => [...prev.filter((r) => r.id !== id), stored]);
      setMessage({ tool: 'favourites', text: `${clientName({ stored, gallery })} imported` });
      return true;
    },
    [fail, galleries, onError],
  );

  const importFiles = async (files: readonly File[]): Promise<void> => {
    for (const file of files) {
      // Checked before reading: a UTF-8 file is never shorter in bytes than in characters.
      if (file.size > LIMITS.fileChars * 3) onError('Response file too large');
      else {
        try {
          await importText(await file.text());
        } catch (err) {
          fail('Could not read that file', err);
        }
      }
    }
  };

  const setApplied = async (entry: ClientEntry, applied: AppliedMark | undefined): Promise<void> => {
    const { applied: _, ...rest } = entry.stored;
    const next: StoredResponse = applied ? { ...rest, applied } : rest;
    setResponses((prev) => prev.map((r) => (r.id === next.id ? next : r)));
    try {
      await putResponse(next);
    } catch (err) {
      fail('Could not save the response', err);
    }
  };

  const favouriteIds = (e: ClientEntry): readonly string[] => catalogIds(itemsRef.current, e.gallery, e.stored.response.favourites);

  const applyFavourites = async (entry: ClientEntry, choice: ApplyChoice): Promise<void> => {
    if (entry.stored.applied) return;
    const { favourites } = entry.stored.response;
    const missing = favourites.length - favouriteIds(entry).length;
    const suffix = missing ? `, ${missing} missing` : '';
    if (choice.kind === 'album') {
      const album = { id: newId(), name: `${clientName(entry)} favourites`, projectId: entry.gallery.projectId, kind: 'album' as const, itemIds: favouriteIds(entry) };
      lib.updateCatalog((c) => ({ ...c, collections: [...c.collections, album] }));
      await setApplied(entry, { kind: 'album', albumId: album.id, itemIds: album.itemIds, favourites });
    } else {
      const plan = planMark(itemsRef.current, entry.gallery, favourites, choice);
      setItems((prev) => applyMark(prev, plan));
      await setApplied(entry, { kind: 'mark', plan, favourites });
    }
    setMessage({ tool: 'favourites', text: `Applied${suffix}` });
  };

  /** Other clients' favourites that are applied as stars or tags. */
  const otherMarks = (entry: ClientEntry) =>
    clients.flatMap((e) => (e.stored.id !== entry.stored.id && e.stored.applied?.kind === 'mark' ? [{ entry: e, applied: e.stored.applied }] : []));

  const undoFavourites = async (entry: ClientEntry): Promise<void> => {
    const { applied } = entry.stored;
    if (!applied) return;
    if (applied.kind === 'album') lib.updateCatalog((c) => undoAlbum(c, applied.albumId, applied.itemIds));
    else {
      const others = otherMarks(entry);
      const plans = others.map((o) => o.applied.plan);
      setItems((prev) => undoMark(prev, applied.plan, plans));
      for (const o of others) {
        const plan = handOver(applied.plan, o.applied.plan, plans);
        if (plan !== o.applied.plan) await setApplied(o.entry, { ...o.applied, plan });
      }
    }
    await setApplied(entry, undefined);
    setMessage({ tool: 'favourites', text: 'Undone' });
  };

  const removeClient = async (entry: ClientEntry): Promise<void> => {
    const { applied } = entry.stored;
    if (applied?.kind === 'mark') {
      for (const o of otherMarks(entry)) {
        const plan = keepMarks(applied.plan, o.applied.plan);
        if (plan !== o.applied.plan) await setApplied(o.entry, { ...o.applied, plan });
      }
    }
    try {
      await deleteResponse(entry.stored.id);
      setResponses((prev) => prev.filter((r) => r.id !== entry.stored.id));
    } catch (err) {
      fail('Could not delete the response', err);
    }
  };

  const photoOf = (entry: ClientEntry, photoId: string): ProjectItem | undefined => {
    const itemId = entry.gallery.photos.find((p) => p.id === photoId)?.itemId;
    return items.find((i) => i.id === itemId && !i.trashedAt);
  };

  const exportOrder = async (entry: ClientEntry): Promise<void> => {
    const { lines } = orderTotals(entry.stored.response.order, entry.gallery.prices);
    await runJob('orders', 'Could not save the order', lines.length, async (step) => {
      const rendered = new Map<string, Blob>();
      const files: { name: string; blob: Blob }[] = [];
      let missing = 0;
      for (const [i, line] of lines.entries()) {
        if (await step(i)) return 'Cancelled';
        const item = photoOf(entry, line.photo);
        if (!item) {
          missing += 1;
          continue;
        }
        const blob = rendered.get(item.id) ?? (await render(item));
        rendered.set(item.id, blob);
        files.push({ name: orderFileName(i + 1, item.fileName ?? item.id, line.item, line.quantity), blob });
      }
      if (files.length === 0) throw new Shown('Ordered photos are missing');
      const saved = await saveFiles(files, `${safeName(`${clientName(entry)} order`)}.zip`);
      if (!saved) return 'Cancelled';
      return `${files.length} files saved${missing ? `, ${missing} missing` : ''}`;
    });
  };

  return {
    draft,
    setDraft: (patch) => setDraftState((d) => ({ ...d, ...patch })),
    draftPhotos,
    progress,
    message,
    exportGallery,
    cancel: () => {
      cancelled.current = true;
    },
    clients,
    importFiles,
    importText,
    applyFavourites,
    undoFavourites,
    removeClient,
    photoOf,
    showFavourites: (entry) => {
      const ids = favouriteIds(entry);
      if (ids.length === 0) return;
      if (entry.gallery.projectId !== lib.catalog.activeProjectId) lib.openProject(entry.gallery.projectId);
      lib.setFilter(DEFAULT_FILTER);
      lib.setScope({ kind: 'all' });
      selectPhotos([...ids]);
    },
    prices,
    setPrices: (list) => {
      setPriceState(list);
      try {
        savePriceList(list);
      } catch (err) {
        fail('Could not save prices', err);
      }
    },
    exportOrder,
  };
}

export const DeliverContext = createContext<DeliverState | null>(null);

export function useDeliver(): DeliverState {
  const ctx = useContext(DeliverContext);
  if (!ctx) throw new Error('useDeliver must be used inside DeliverContext');
  return ctx;
}
