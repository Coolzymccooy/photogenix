/**
 * PHOTOGENIX FRONTEND
 * -----------------------------------------------------------------
 * Desktop + Web photo editing studio with local Sharp processing
 * and AI-powered tools via Gemini.
 * -----------------------------------------------------------------
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { GenerateBody } from './components/studio/GenerateBody';
import { ExportRecipesModal } from './components/ExportRecipesModal';
import { PromptEditBar } from './components/PromptEditBar';
import { VideoWorkspace } from './components/VideoWorkspace';
import { ReviewModal } from './components/ReviewModal';
import { LandingPage } from './components/LandingPage';
import { AuthModal } from './components/AuthModal';
import { HelpCorner } from './components/HelpCorner';
import { CreationModal } from './components/CreationModal';
import { Toolbar } from './components/studio/Toolbar';
import { ToolPanel } from './components/studio/ToolPanel';
import { Browser } from './components/studio/Browser';
import { MaskSurface, type SurfaceTool } from './components/studio/MaskSurface';
import { Viewer, type CompareMode, type CropRect, type ViewerGesture, type ViewerHandle, type ZoomLevel } from './components/studio/Viewer';
import { SurfacesDialog } from './components/studio/SurfacesDialog';
import { ResizeHandle } from './components/studio/ResizeHandle';
import { CullView } from './components/cull/CullView';
import type { ExportMetadataOptions, GridType, R3Props, ViewRect } from './components/studio/r3Bodies';
import { LibraryContext, useLibraryState } from './hooks/useLibrary';
import { applyPortable, toPortable, DEFAULT_PROJECT_ID } from './services/catalog/catalog';
import { readImportMetadata, readSidecars, baseKey, isSidecar, pairKey } from './services/catalog/importMetadata';
import { routeHotFolderFiles } from './services/catalog/hotFolderPairing';
import { analysePhoto } from './services/review/analysePhoto';
import { useDescribe } from './hooks/useDescribe';
import { DeliverContext, useDeliverState } from './hooks/useDeliver';
import type { PhotoSource } from './services/deliver/render';
import { buildXmpSidecar, sidecarNameFor } from './services/catalog/xmp';
import { captureLine } from './services/catalog/exif';
import { indexByFileName, matchPhoto, readLightroomCatalog } from './services/catalog/lrcat';
import { isHotFolderSupported, startHotFolder, type HotFolderHandle } from './services/hotFolder';
import { saveFiles } from './services/saveFile';
import sqlWasmUrl from 'sql.js/dist/sql-wasm.wasm?url';
import { announceValue } from './components/studio/controls';
import { CURSOR_TOOLS, type CursorToolId } from './components/studio/cursorTools';
import { TABS, type TabId } from './components/studio/toolCatalog';
import { loadPixels, readPixel } from './components/studio/pixels';
import { useExportRecipes } from './hooks/useExportRecipes';
import { useStyleTools, type LookChange } from './hooks/useStyleTools';
import { brushRadius, useLayers } from './hooks/useLayers';
import { foldIntoLayer, viewThroughLayer } from './services/layers/layers';
import { solveKeystone, type Guide } from './services/controls/keystoneGuides';
import { useStudioKeys } from './hooks/useStudioKeys';
import { useControlSurfaces } from './hooks/useControlSurfaces';
import { getParam, nudgeParam, setParamNormalized, formatParam, withParam } from './services/controls/paramRegistry';
import { neutralWhiteBalance } from './services/controls/whiteBalancePicker';
import { viewToSource } from './services/refine/viewPoint';
import { setPointer } from './services/refine/pointer';
import { toggleDust } from './services/retouch/dust';
import { DUST_SIZE, dustRadius } from './components/studio/refineBodies';
import { displayToSource } from './services/controls/geometry';
import type { SurfaceEvent } from './services/controls/surfaceMapping';
import {
  setColorTag,
  setPick,
  setRating,
  type ColorTag,
  type PickState,
} from './services/library';

import {
  transformImage,
  superProcess,
  healSpot,
  applyWatermark,
  developRawFile,
  previewRawFile,
  localProcess,
} from './services/geminiService';
import { isTauriRuntime, listenMenuAction } from './services/desktopBridge';
import { appendVariant, createBaseVariant, createDefaultRecipe, findVariantIdForCheckpoint, resolveActiveVariant } from './services/variantManager';
import {
  amendRecipe,
  createRecipeHistory,
  loadPersistedRecipe,
  persistRecipe,
  pushRecipe,
  redoRecipe,
  resetRecipe,
  undoRecipe,
  type RecipeHistory,
} from './services/recipeStore';
import { applyCopiedAdjustments, type AdjustmentGroupId } from './services/developPresets';
import {
  decodePreviewJpegDesktop,
  renderPreviewAndHistogramUnified,
} from './services/engineClient';
import { rgbaToObjectUrl, urlToPreviewData, type PreviewSourceData } from './services/previewRenderer';
import { sanitizeRecipe } from './services/webglPreview';
import { autoAdjust, autoBaseRecipe, type AutoPart } from './services/colour/autoAdjust';
import { healOrOriginal } from './services/retouch/heal';
import type { EditRecipe } from './services/generated/EditRecipe';
import type { HistogramData } from './services/generated/HistogramData';

import { AuthService, SIGN_IN_EVENT, UserProfile } from './services/authService';
import { StorageService } from './services/storageService';
import { Analytics } from './services/analyticsService';
import { PackageOpen } from 'lucide-react';
import { ToolType, ProjectItem, HistoryItem, MediaType } from './types';

type ViewState = 'landing' | 'app';

/**
 * The engine samples src = R(-angle)·out (engine/core/src/image_buf.rs), so a positive rotation_deg turns the
 * picture clockwise on screen. Levelling a line that tilts clockwise by t therefore needs -t.
 */
const STRAIGHTEN_SIGN = -1;

const RAW_EXTENSIONS = [
  'dng', 'cr2', 'cr3', 'crw', 'nef', 'nrw', 'arw', 'sr2', 'srf',
  'raf', 'orf', 'rw2', 'pef', 'srw', '3fr', 'fff', 'iiq', 'mos',
  'gpr', 'erf', 'kdc', 'mrw', 'x3f', 'raw',
];
const NATIVE_PREVIEW_EXTENSIONS = [...RAW_EXTENSIONS, 'heic', 'heif', 'tif', 'tiff'];
const RASTER_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif', 'avif'];
const ALL_PHOTO_EXTENSIONS = new Set([...NATIVE_PREVIEW_EXTENSIONS, ...RASTER_EXTENSIONS]);
const PHOTO_ACCEPT_ATTR = [
  'image/*',
  ...Array.from(ALL_PHOTO_EXTENSIONS).map((ext) => `.${ext}`),
].join(',');

function getFileExtension(name: string): string {
  const parts = name.split('.');
  return parts.length > 1 ? parts[parts.length - 1].toLowerCase() : '';
}

function isSupportedPhotoFile(file: File): boolean {
  if (file.type && file.type.startsWith('video/')) return false;
  if (file.type && file.type.startsWith('image/')) return true;
  const ext = getFileExtension(file.name);
  return ext.length > 0 && ALL_PHOTO_EXTENSIONS.has(ext);
}

// Tools that can be processed locally via Sharp (instant, no AI round-trip)
const LOCAL_TOOLS = new Set<ToolType>([
  'enhance', 'clean', 'sharpness', 'watermark', 'smart-crop',
]);


/** The image the engine develops for a photo: its active variant, or the imported file. */
function developUrlOf(item: ProjectItem): string {
  if (!item.variants || item.variants.length === 0) return item.processedUrl || item.originalUrl;
  return resolveActiveVariant(item.variants, item.activeVariantId, item.originalUrl).url;
}

/**
 * Concurrency limiter for bulk operations.
 * Increased from 2 -> 4 for better throughput on desktop.
 */
async function runWithLimit<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results: R[] = [];
  let idx = 0;

  const runners = Array.from({ length: Math.min(items.length, Math.max(1, limit)) }, async () => {
    while (idx < items.length) {
      const my = idx++;
      try {
        results[my] = await worker(items[my]);
      } catch (e) {
        // Retry once on failure
        try {
          results[my] = await worker(items[my]);
        } catch (retryErr) {
          throw retryErr;
        }
      }
    }
  });

  await Promise.all(runners);
  return results;
}

const App: React.FC = () => {
  const [viewState, setViewState] = useState<ViewState>('app');
  const [user, setUser] = useState<UserProfile | null>(null);
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  useEffect(() => AuthService.subscribe(setUser), []);
  // An AI call that needs an account opens sign-in (services/geminiService.ts fires the event).
  useEffect(() => {
    const open = () => setIsAuthModalOpen(true);
    window.addEventListener(SIGN_IN_EVENT, open);
    return () => window.removeEventListener(SIGN_IN_EVENT, open);
  }, []);
  const [items, setItems] = useState<ProjectItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const lib = useLibraryState({ items, setItems, selectedIds });
  const activeProjectIdRef = useRef(lib.catalog.activeProjectId);
  activeProjectIdRef.current = lib.catalog.activeProjectId;
  const [activeTool, setActiveTool] = useState<ToolType>('super-engine');
  const [isProcessing, setIsProcessing] = useState(false);
  const [sessionReady, setSessionReady] = useState(false);
  const [activeMediaType, setActiveMediaType] = useState<MediaType>('image');
  const [loadingMessage, setLoadingMessage] = useState("Loading workspace…");
  const [statusError, setStatusError] = useState<string | null>(null);
  const [lastOpTime, setLastOpTime] = useState(0);
  const [spotRadius, setSpotRadius] = useState(15);

  const [isReviewOpen, setIsReviewOpen] = useState(false);
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isPromptBarOpen, setIsPromptBarOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isCreationOpen, setIsCreationOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const [tab, setTab] = useState<TabId>('adjust');
  const [cursorTool, setCursorTool] = useState<CursorToolId>('pan');
  const [compare, setCompare] = useState<CompareMode>('after');
  const [zoom, setZoom] = useState<ZoomLevel>('fit');
  const [imageSize, setImageSize] = useState<{ w: number; h: number } | null>(null);
  const [isSurfacesOpen, setIsSurfacesOpen] = useState(false);
  const [layout, setLayout] = useState<{ panel: number; browser: number }>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('pg.studio.layout.v1') ?? 'null') as { panel?: number; browser?: number } | null;
      return { panel: saved?.panel ?? 320, browser: saved?.browser ?? 168 };
    } catch {
      return { panel: 320, browser: 168 };
    }
  });
  useEffect(() => {
    localStorage.setItem('pg.studio.layout.v1', JSON.stringify(layout));
  }, [layout]);
  const [showExposureWarning, setShowExposureWarning] = useState(false);
  const [dustEditing, setDustEditing] = useState(false);
  const [dustSize, setDustSize] = useState(DUST_SIZE.def);
  const [showGrid, setShowGrid] = useState(false);
  const [gridType, setGridType] = useState<GridType>('thirds');
  const [viewRect, setViewRect] = useState<ViewRect | null>(null);
  const [isCullOpen, setIsCullOpen] = useState(false);
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [hotFolder, setHotFolder] = useState<HotFolderHandle | null>(null);
  const [exportMeta, setExportMeta] = useState<ExportMetadataOptions>(() => {
    try {
      return { embed: true, sidecar: false, ...(JSON.parse(localStorage.getItem('pg.export.meta.v1') ?? '{}') as Partial<ExportMetadataOptions>) };
    } catch {
      return { embed: true, sidecar: false };
    }
  });
  useEffect(() => {
    localStorage.setItem('pg.export.meta.v1', JSON.stringify(exportMeta));
  }, [exportMeta]);
  const [copiedRecipe, setCopiedRecipe] = useState<EditRecipe | null>(null);

  const [recipeHistories, setRecipeHistories] = useState<Record<string, RecipeHistory>>({});
  const [draftRecipes, setDraftRecipes] = useState<Record<string, EditRecipe>>({});
  const [developPreviewUrl, setDevelopPreviewUrl] = useState<string | null>(null);
  const [liveHistogram, setLiveHistogram] = useState<HistogramData | null>(null);
  const [engineRenderMs, setEngineRenderMs] = useState<number | null>(null);
  const [sourceAspect, setSourceAspect] = useState<number | null>(null);

  // Cache compact preview bytes + dimensions per source URL so slider drags never re-fetch
  const previewBytesCacheRef = useRef<Map<string, PreviewSourceData>>(new Map());
  const renderSeqRef = useRef(0);
  const lastPreviewUrlRef = useRef<string | null>(null);
  const lastBaseUrlRef = useRef<string | null>(null);

  // Keep RAW File objects in-memory (cannot persist reliably)
  const rawFileByIdRef = useRef<Map<string, File>>(new Map());

  const loadSession = useCallback(async () => {
    setSessionReady(false);
    try {
      const loadedItems = await StorageService.loadWorkspace();
      if (loadedItems && loadedItems.length > 0) {
        const hydrated = await Promise.all(
          loadedItems.map(async (item) => {
            try {
              const persisted = await loadPersistedRecipe(item.id);
              if (persisted) {
                return { ...item, recipe: sanitizeRecipe(persisted) };
              }
            } catch {
              // Fall back to workspace item recipe
            }
            return item.recipe ? { ...item, recipe: sanitizeRecipe(item.recipe) } : item;
          })
        );
        const seededHistories: Record<string, RecipeHistory> = {};
        for (const it of hydrated) {
          seededHistories[it.id] = createRecipeHistory(it.recipe || createDefaultRecipe());
        }
        setRecipeHistories(seededHistories);
        const ordered = [...hydrated].sort((a, b) => (a.importedAt ?? 0) - (b.importedAt ?? 0));
        const savedSelection = localStorage.getItem('pg.studio.selected.v1');
        setItems(ordered);
        setSelectedIds(prev =>
          prev.length > 0 && ordered.some(li => prev.includes(li.id))
            ? prev
            : [ordered.find(li => li.id === savedSelection)?.id ?? ordered[0].id],
        );
        setViewState('app');
      }
    } catch (err) {
      console.error("Hydration Error:", err);
    } finally {
      setSessionReady(true);
    }
  }, []);

  useEffect(() => {
    loadSession();
  }, [loadSession]);


  const saveTimeout = useRef<any>(null);
  const savedIdsRef = useRef('');
  useEffect(() => {
    if (saveTimeout.current) clearTimeout(saveTimeout.current);
    if (items.length > 0 && sessionReady) {
      // Added or removed photos are saved at once: face finding keeps resetting the delay below on a busy machine,
      // and a reload before it ran lost the import.
      const ids = items.map((i) => i.id).join();
      if (ids !== savedIdsRef.current) {
        savedIdsRef.current = ids;
        void StorageService.saveWorkspace(items);
      }
      saveTimeout.current = setTimeout(() => {
        StorageService.saveWorkspace(items);
      }, 800);
    }
  }, [items, sessionReady]);

  // Flush the workspace when the window is hidden or closed so recent edits survive a reload.
  const itemsForFlushRef = useRef(items);
  itemsForFlushRef.current = items;
  useEffect(() => {
    const flush = () => {
      if (itemsForFlushRef.current.length > 0) void StorageService.saveWorkspace(itemsForFlushRef.current);
    };
    const onVisibility = () => document.visibilityState === 'hidden' && flush();
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, []);

  useEffect(() => {
    if (selectedIds[0]) localStorage.setItem('pg.studio.selected.v1', selectedIds[0]);
  }, [selectedIds]);

  const currentItem = useMemo(() => items.find(i => i.id === selectedIds[0]), [items, selectedIds]);

  const currentHistory = useMemo<RecipeHistory>(() => {
    if (!currentItem) return createRecipeHistory();
    return recipeHistories[currentItem.id] || createRecipeHistory(currentItem.recipe || createDefaultRecipe());
  }, [currentItem, recipeHistories]);

  const currentRecipe = useMemo<EditRecipe>(() => {
    if (!currentItem) return currentHistory.present;
    return draftRecipes[currentItem.id] || currentHistory.present;
  }, [currentItem, draftRecipes, currentHistory]);

  const clearDraftForItem = useCallback((itemId: string) => {
    setDraftRecipes((prev) => {
      if (!(itemId in prev)) return prev;
      const next = { ...prev };
      delete next[itemId];
      return next;
    });
  }, []);

  const updateCurrentRecipe = useCallback(
    (next: EditRecipe, commitHistory: boolean) => {
      if (!currentItem) return;
      const itemId = currentItem.id;
      const cleanNext = sanitizeRecipe(next);
      if (!commitHistory) {
        setDraftRecipes((prev) => ({ ...prev, [itemId]: cleanNext }));
        return;
      }

      clearDraftForItem(itemId);
      const updated = pushRecipe(currentHistory, cleanNext);
      setRecipeHistories((prev) => ({ ...prev, [itemId]: updated }));
      setItems((prev) => prev.map((p) => (p.id === itemId ? { ...p, recipe: updated.present } : p)));
      void persistRecipe(itemId, updated.present).catch(() => {});
    },
    [currentItem, currentHistory, clearDraftForItem]
  );

  // Latest histories and items, for results that arrive after an await (face finding, blemish spots).
  const historiesRef = useRef(recipeHistories);
  historiesRef.current = recipeHistories;
  const itemsRef = useRef(items);
  itemsRef.current = items;

  /**
   * Applies a change to one photo's latest recipe, as its own undo step. Async tools call this when they finish, so
   * edits made meanwhile (on any tab, or on another photo) are kept.
   */
  const updateRecipeOf = useCallback((itemId: string, update: (latest: EditRecipe) => EditRecipe | null) => {
    const item = itemsRef.current.find((i) => i.id === itemId);
    if (!item) return;
    const base = historiesRef.current[itemId] || createRecipeHistory(item.recipe || createDefaultRecipe());
    const next = update(base.present);
    if (!next) return;
    const updated = pushRecipe(base, sanitizeRecipe(next));
    historiesRef.current = { ...historiesRef.current, [itemId]: updated };
    setRecipeHistories((prev) => ({ ...prev, [itemId]: updated }));
    setItems((prev) => prev.map((p) => (p.id === itemId ? { ...p, recipe: updated.present } : p)));
    void persistRecipe(itemId, updated.present).catch(() => {});
  }, []);

  const recipeOf = useCallback((itemId: string): EditRecipe | null => {
    const item = itemsRef.current.find((i) => i.id === itemId);
    if (!item) return null;
    return historiesRef.current[itemId]?.present ?? item.recipe ?? createDefaultRecipe();
  }, []);

  /** Match look and Personal style: each photo's look is one undo step, however often its amount changes. */
  const applyLooks = useCallback((changes: readonly LookChange[]) => {
    const updates = changes.flatMap(({ itemId, base, next }) => {
      const item = itemsRef.current.find((i) => i.id === itemId);
      if (!item) return [];
      const history = historiesRef.current[itemId] || createRecipeHistory(item.recipe || createDefaultRecipe());
      return [[itemId, amendRecipe(history, base, next)] as const];
    });
    const byId = new Map(updates);
    historiesRef.current = { ...historiesRef.current, ...Object.fromEntries(byId) };
    setRecipeHistories((prev) => ({ ...prev, ...Object.fromEntries(byId) }));
    setDraftRecipes((prev) => Object.fromEntries(Object.entries(prev).filter(([id]) => !byId.has(id))));
    setItems((prev) => prev.map((p) => (byId.has(p.id) ? { ...p, recipe: byId.get(p.id)!.present } : p)));
    for (const [id, h] of updates) void persistRecipe(id, h.present).catch(() => {});
  }, []);

  const draftLook = useCallback((itemId: string, next: EditRecipe) => setDraftRecipes((prev) => ({ ...prev, [itemId]: next })), []);
  const updateFacesOf = useCallback(
    (itemId: string, update: (faces: EditRecipe['faces']) => EditRecipe['faces'] | null) =>
      updateRecipeOf(itemId, (latest) => {
        const faces = update(latest.faces);
        return faces && { ...latest, faces };
      }),
    [updateRecipeOf],
  );

  const handleRecipeUndo = useCallback(() => {
    if (!currentItem || currentHistory.past.length === 0) return;
    const itemId = currentItem.id;
    clearDraftForItem(itemId);
    const nextHist = undoRecipe(currentHistory);
    setRecipeHistories((prev) => ({ ...prev, [itemId]: nextHist }));
    setItems((its) => its.map((p) => (p.id === itemId ? { ...p, recipe: nextHist.present } : p)));
    void persistRecipe(itemId, nextHist.present).catch(() => {});
  }, [currentItem, currentHistory, clearDraftForItem]);

  const handleRecipeRedo = useCallback(() => {
    if (!currentItem || currentHistory.future.length === 0) return;
    const itemId = currentItem.id;
    clearDraftForItem(itemId);
    const nextHist = redoRecipe(currentHistory);
    setRecipeHistories((prev) => ({ ...prev, [itemId]: nextHist }));
    setItems((its) => its.map((p) => (p.id === itemId ? { ...p, recipe: nextHist.present } : p)));
    void persistRecipe(itemId, nextHist.present).catch(() => {});
  }, [currentItem, currentHistory, clearDraftForItem]);

  const handleRecipeReset = useCallback(() => {
    if (!currentItem) return;
    const itemId = currentItem.id;
    clearDraftForItem(itemId);
    const nextHist = resetRecipe(currentHistory);
    setRecipeHistories((prev) => ({ ...prev, [itemId]: nextHist }));
    setItems((its) => its.map((p) => (p.id === itemId ? { ...p, recipe: nextHist.present } : p)));
    void persistRecipe(itemId, nextHist.present).catch(() => {});
  }, [currentItem, currentHistory, clearDraftForItem]);

  const handleApplyCopiedAdjustments = useCallback(
    (groups: readonly AdjustmentGroupId[], applyToAll: boolean) => {
      if (!copiedRecipe || !currentItem) return;
      const targetIds = applyToAll ? selectedIds : [currentItem.id];
      const mergedById = new Map<string, EditRecipe>();
      for (const id of targetIds) {
        const item = items.find((i) => i.id === id);
        const base = recipeHistories[id] || createRecipeHistory(item?.recipe || createDefaultRecipe());
        mergedById.set(id, applyCopiedAdjustments(base.present, copiedRecipe, groups));
      }

      setDraftRecipes((prev) => {
        const next = { ...prev };
        for (const id of targetIds) delete next[id];
        return next;
      });
      setRecipeHistories((prev) => {
        const nextMap = { ...prev };
        for (const id of targetIds) {
          const item = items.find((i) => i.id === id);
          const base = prev[id] || createRecipeHistory(item?.recipe || createDefaultRecipe());
          const merged = mergedById.get(id)!;
          nextMap[id] = pushRecipe(base, merged);
        }
        return nextMap;
      });
      setItems((prev) =>
        prev.map((p) => {
          const merged = mergedById.get(p.id);
          return merged ? { ...p, recipe: merged } : p;
        })
      );
      for (const [id, merged] of mergedById.entries()) {
        void persistRecipe(id, merged).catch(() => {});
      }
    },
    [copiedRecipe, currentItem, selectedIds, items, recipeHistories]
  );

  // Live Rust/WASM engine preview + RGB histogram for the active photo
  const activeBaseUrlForDevelop = useMemo(() => {
    if (!currentItem || currentItem.mediaType !== 'image') return null;
    return developUrlOf(currentItem);
  }, [currentItem]);

  const getRawFileForItem = useCallback(async (item: ProjectItem): Promise<File> => {
    const cached = rawFileByIdRef.current.get(item.id);
    if (cached) return cached;

    // Fallback: fetch from the object URL or IndexedDB blob
    const blob = await StorageService.getBlob(item.id, 'orig');
    if (blob) {
      const ext = item.fileExtension || "dng";
      return new File([blob], `upload.${ext}`, { type: blob.type || "application/octet-stream" });
    }

    const resp = await fetch(item.originalUrl);
    const fetchedBlob = await resp.blob();
    const ext = item.fileExtension || "dng";
    return new File([fetchedBlob], `upload.${ext}`, { type: fetchedBlob.type || "application/octet-stream" });
  }, []);

  /** What a gallery or print order renders from: the camera file on desktop, else the active version of the photo. */
  const getDeliverSource = useCallback(async (item: ProjectItem): Promise<PhotoSource> => {
    const isOriginal = !item.activeVariantId || item.activeVariantId === 'v0-original';
    if (isTauriRuntime() && isOriginal && (item.isRaw || NATIVE_PREVIEW_EXTENSIONS.includes(item.fileExtension || ''))) {
      const file = await getRawFileForItem(item);
      return { bytes: new Uint8Array(await file.arrayBuffer()), fileExtension: item.fileExtension };
    }
    const url = item.variants?.length
      ? resolveActiveVariant(item.variants, item.activeVariantId, item.originalUrl).url
      : item.processedUrl || item.originalUrl;
    // An empty URL would fetch the app's own page.
    if (!url) throw new Error('This photo is not ready yet');
    const resp = await fetch(url);
    if (!resp.ok) throw new Error(`Photo fetch failed (${resp.status})`);
    return { bytes: new Uint8Array(await resp.arrayBuffer()) };
  }, [getRawFileForItem]);

  const deliver = useDeliverState({
    items,
    setItems,
    lib,
    selectedIds,
    selectPhotos: setSelectedIds,
    getSource: getDeliverSource,
    onError: setStatusError,
  });

  const nativeRawPreview = isTauriRuntime() && currentItem?.isRaw && activeBaseUrlForDevelop === currentItem.originalUrl
    ? currentItem
    : null;

  const getDevelopPreviewSource = useCallback(async (url: string, baseCurve: EditRecipe['base_curve']) => {
    const key = nativeRawPreview ? `${url}#base-${baseCurve}` : url;
    const cached = previewBytesCacheRef.current.get(key);
    if (cached) return cached;

    let source: PreviewSourceData;
    if (nativeRawPreview) {
      const file = await getRawFileForItem(nativeRawPreview);
      const decoded = await decodePreviewJpegDesktop(new Uint8Array(await file.arrayBuffer()), 1600, nativeRawPreview.fileExtension, baseCurve);
      source = { bytes: decoded.jpegBytes, width: decoded.width, height: decoded.height };
    } else {
      source = await urlToPreviewData(url, 1024);
    }
    previewBytesCacheRef.current.set(key, source);
    return source;
  }, [getRawFileForItem, nativeRawPreview]);

  /** A raw file's preview is too small to judge focus on: the loupe decodes it at full size. */
  const loupeBaseCurve = currentRecipe.base_curve;
  const loadFullRaw = useCallback(async () => {
    if (!nativeRawPreview) throw new Error('no raw file');
    const file = await getRawFileForItem(nativeRawPreview);
    const { jpegBytes } = await decodePreviewJpegDesktop(new Uint8Array(await file.arrayBuffer()), 0, nativeRawPreview.fileExtension, loupeBaseCurve);
    return new Blob([jpegBytes as BlobPart], { type: 'image/jpeg' });
    // Keyed on the photo itself: ratings and edits replace the item object but not the file.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nativeRawPreview?.id, getRawFileForItem, loupeBaseCurve]);
  const previewBytes = useMemo(
    () => (activeBaseUrlForDevelop ? async () => (await getDevelopPreviewSource(activeBaseUrlForDevelop, currentRecipe.base_curve)).bytes : null),
    [activeBaseUrlForDevelop, getDevelopPreviewSource, currentRecipe.base_curve],
  );
  const layers = useLayers({ recipe: currentRecipe, photoId: currentItem?.id, cursorTool, onChange: updateCurrentRecipe, previewBytes });

  // While a layer is selected, the Adjust tools (and hardware controls) show and edit that layer, not the photo.
  const editedLayer = tab === 'adjust' ? layers.selected : null;
  const panelRecipe = useMemo(() => (editedLayer === null ? currentRecipe : viewThroughLayer(currentRecipe, editedLayer)), [currentRecipe, editedLayer]);
  const updatePanelRecipe = useCallback(
    (next: EditRecipe, commit: boolean) => updateCurrentRecipe(editedLayer === null ? next : foldIntoLayer(currentRecipe, editedLayer, next), commit),
    [currentRecipe, editedLayer, updateCurrentRecipe],
  );

  /** Auto adjust: measure the preview with the chosen parts reset, then apply what the histogram calls for. */
  const handleAutoAdjust = useCallback(
    async (parts: readonly AutoPart[]) => {
      if (!activeBaseUrlForDevelop) return;
      try {
        const cached = await getDevelopPreviewSource(activeBaseUrlForDevelop, currentRecipe.base_curve);
        const measured = await renderPreviewAndHistogramUnified(cached.bytes, autoBaseRecipe(currentRecipe, parts));
        updateCurrentRecipe({ ...currentRecipe, ...autoAdjust(measured.histogram, parts) }, true);
        announceValue('Auto adjust', 'applied');
      } catch (err) {
        console.error('[photogenix] auto adjust failed', err);
        announceValue('Auto adjust', 'failed');
      }
    },
    [activeBaseUrlForDevelop, currentRecipe, getDevelopPreviewSource, updateCurrentRecipe],
  );

  /** A library photo as the engine develops it, for measuring its look. Desktop RAW files are decoded like the preview. */
  const lookSourceBytes = useCallback(
    async (item: ProjectItem): Promise<Uint8Array> => {
      const url = developUrlOf(item);
      if (isTauriRuntime() && item.isRaw && url === item.originalUrl) {
        const file = await getRawFileForItem(item);
        const curve = recipeOf(item.id)?.base_curve ?? 'auto';
        return (await decodePreviewJpegDesktop(new Uint8Array(await file.arrayBuffer()), 1600, item.fileExtension, curve)).jpegBytes;
      }
      return (await urlToPreviewData(url, 1024)).bytes;
    },
    [getRawFileForItem, recipeOf],
  );

  const lookFileBytes = useCallback(async (file: File): Promise<Uint8Array> => {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const ext = getFileExtension(file.name);
    if (!isTauriRuntime() || !NATIVE_PREVIEW_EXTENSIONS.includes(ext)) return bytes;
    return (await decodePreviewJpegDesktop(bytes, 1600, ext, 'auto')).jpegBytes;
  }, []);

  const styleTools = useStyleTools({
    items,
    selectedIds,
    currentItem,
    styles: lib.catalog.styles,
    onSaveStyle: lib.saveStyle,
    recipeOf,
    applyLooks,
    draftLook,
    sourceBytes: lookSourceBytes,
    fileBytes: lookFileBytes,
    announce: announceValue,
  });
  const exportRecipes = useExportRecipes();

  const revokeCurrentPreview = useCallback(() => {
    if (lastPreviewUrlRef.current) {
      URL.revokeObjectURL(lastPreviewUrlRef.current);
      lastPreviewUrlRef.current = null;
    }
  }, []);

  useEffect(() => {
    return () => {
      revokeCurrentPreview();
    };
  }, [revokeCurrentPreview]);

  useEffect(() => {
    if (!activeBaseUrlForDevelop || viewState !== 'app') {
      lastBaseUrlRef.current = null;
      revokeCurrentPreview();
      setDevelopPreviewUrl(null);
      setLiveHistogram(null);
      setEngineRenderMs(null);
      setSourceAspect(null);
      return;
    }

    if (lastBaseUrlRef.current !== activeBaseUrlForDevelop) {
      lastBaseUrlRef.current = activeBaseUrlForDevelop;
      revokeCurrentPreview();
      setDevelopPreviewUrl(null);
      setLiveHistogram(null);
      setEngineRenderMs(null);
    }

    const seq = ++renderSeqRef.current;
    const timer = window.setTimeout(async () => {
      const t0 = performance.now();
      try {
        const cached = await getDevelopPreviewSource(activeBaseUrlForDevelop, currentRecipe.base_curve);
        if (renderSeqRef.current !== seq) return;
        if (cached.width > 0 && cached.height > 0) {
          setSourceAspect(cached.width / cached.height);
        }

        const source = await healOrOriginal(cached.bytes, currentRecipe);
        if (renderSeqRef.current !== seq) return;
        const rendered = await renderPreviewAndHistogramUnified(source, currentRecipe);
        if (renderSeqRef.current !== seq) return;

        const nextUrl = await rgbaToObjectUrl(
          rendered.width,
          rendered.height,
          rendered.rgba,
          showExposureWarning
        );
        if (renderSeqRef.current !== seq) {
          URL.revokeObjectURL(nextUrl);
          return;
        }

        revokeCurrentPreview();
        lastPreviewUrlRef.current = nextUrl;
        setDevelopPreviewUrl(nextUrl);
        setLiveHistogram(rendered.histogram);
        setEngineRenderMs(Math.round(performance.now() - t0));
      } catch (err) {
        if (renderSeqRef.current === seq) {
          revokeCurrentPreview();
          setDevelopPreviewUrl(null);
          setLiveHistogram(null);
          setEngineRenderMs(null);
        }
        console.warn('[photogenix-engine] preview render skipped:', err);
      }
    }, 16);

    return () => window.clearTimeout(timer);
  }, [activeBaseUrlForDevelop, currentRecipe, getDevelopPreviewSource, showExposureWarning, viewState, revokeCurrentPreview]);

  const handleSelect = useCallback((id: string, isMulti: boolean) => {
    if (isMulti) {
      setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
    } else {
      setSelectedIds([id]);
    }
  }, []);

  const decodeNativeRawItems = useCallback(async (rawItems: ProjectItem[]) => {
    if (rawItems.length === 0) return;

    setItems(prev => prev.map(p => rawItems.some(r => r.id === p.id) ? { ...p, status: 'developing' } : p));

    // Concurrency 2 keeps peak memory bounded on 30-100 MB Canon CR3 / Sony ARW / Nikon NEF files
    await runWithLimit(rawItems, 2, async (rawItem) => {
      try {
        const file = await getRawFileForItem(rawItem);
        const ext = (rawItem.fileExtension || getFileExtension(file.name) || 'raw').toLowerCase();

        if (isTauriRuntime()) {
          // Native Rust LibRaw 0.21.3 (+ macOS ImageIO fallback for HEIC/newest cameras):
          // 100% local, offline, 0 credits; full-res RAW stays in rawFileByIdRef for Export.
          const rawBytes = new Uint8Array(await file.arrayBuffer());
          const decoded = await decodePreviewJpegDesktop(rawBytes, 1600, ext);
          const previewBlob = new Blob([decoded.jpegBytes], { type: 'image/jpeg' });
          const previewUrl = URL.createObjectURL(previewBlob);

          previewBytesCacheRef.current.set(rawItem.isRaw ? `${previewUrl}#base-linear` : previewUrl, {
            bytes: decoded.jpegBytes,
            width: decoded.width,
            height: decoded.height,
          });
          await StorageService.persistBlob(rawItem.id, 'preview', previewBlob).catch(() => {});

          setItems(prev => prev.map(p => {
            if (p.id !== rawItem.id) return p;
            const updatedVariants = (p.variants && p.variants.length > 0)
              ? p.variants.map((v, idx) => (idx === 0 ? { ...v, url: previewUrl } : v))
              : [createBaseVariant(previewUrl)];
            return {
              ...p,
              originalUrl: previewUrl,
              status: 'done',
              variants: updatedVariants,
              activeVariantId: updatedVariants[0].id,
            };
          }));
          setStatusError(null);
          return;
        }

        // Web fallback: ask backend /api/raw/preview (local server RAW decode, 0 AI credits)
        try {
          const preview = await previewRawFile(file);
          const resp = await fetch(preview.jpegUrl);
          const blob = await resp.blob();
          const previewUrl = URL.createObjectURL(blob);
          await StorageService.persistBlob(rawItem.id, 'preview', blob).catch(() => {});
          setItems(prev => prev.map(p => {
            if (p.id !== rawItem.id) return p;
            const updatedVariants = (p.variants && p.variants.length > 0)
              ? p.variants.map((v, idx) => (idx === 0 ? { ...v, url: previewUrl } : v))
              : [createBaseVariant(previewUrl)];
            return {
              ...p,
              originalUrl: previewUrl,
              status: 'done',
              variants: updatedVariants,
              activeVariantId: updatedVariants[0].id,
            };
          }));
          setStatusError(null);
        } catch {
          throw new Error(
            `Camera RAW (.${ext.toUpperCase()}) requires the PhotoGenix desktop app (built-in LibRaw) or a server with dcraw + ImageMagick.`
          );
        }
      } catch (err) {
        const msg = err instanceof Error ? err.message : "Could not decode RAW image";
        console.error("RAW Decode Failed:", rawItem.id, err);
        setStatusError(msg);
        setItems(prev => prev.map(p => p.id === rawItem.id ? { ...p, status: 'error' } : p));
      }
    });
  }, [getRawFileForItem]);

  /** Core file ingestion — used by file dialog, folder picker, and drag-and-drop */
  const processFiles = useCallback(async (files: File[], type: MediaType) => {
    const sidecars = type === 'image' ? await readSidecars(files) : new Map();
    const validFiles = type === 'image' ? files.filter((f) => isSupportedPhotoFile(f) && !isSidecar(f)) : files;
    if (validFiles.length === 0) {
      if (files.length > 0) {
        setStatusError("No supported photo or camera RAW files found in selection.");
      }
      return;
    }
    setViewState('app');
    setStatusError(null);

    const newItems: ProjectItem[] = [];
    const itemsNeedingNativeDecode: ProjectItem[] = [];

    for (const file of validFiles) {
      const id = crypto.randomUUID ? crypto.randomUUID() : Math.random().toString(36).substring(2, 11);
      const ext = getFileExtension(file.name);
      const isRaw = RAW_EXTENSIONS.includes(ext);
      const needsNativeDecode = isRaw || (isTauriRuntime() && NATIVE_PREVIEW_EXTENSIONS.includes(ext));

      if (needsNativeDecode) rawFileByIdRef.current.set(id, file);

      const originalUrl = needsNativeDecode ? '' : URL.createObjectURL(file);
      const baseVariant = createBaseVariant(originalUrl);
      const item: ProjectItem = {
        id,
        mediaType: type,
        originalUrl,
        processedUrl: null,
        status: needsNativeDecode ? 'developing' : 'idle',
        history: [],
        checkpoints: [],
        variants: [baseVariant],
        activeVariantId: baseVariant.id,
        recipe: createDefaultRecipe(),
        isRaw,
        fileExtension: ext,
        fileName: file.name,
        importedAt: Date.now() + newItems.length,
        projectId: activeProjectIdRef.current,
      };
      newItems.push(item);
      if (needsNativeDecode) itemsNeedingNativeDecode.push(item);
    }

    setItems(prev => [...prev, ...newItems]);
    setSelectedIds([newItems[0].id]);
    setSessionReady(true);

    // EXIF, embedded XMP and sidecars (IMG_0001.xmp next to IMG_0001.CR3) arrive a moment after the photos.
    void Promise.all(validFiles.map((file) => readImportMetadata(file, sidecars.get(pairKey(file))))).then((metas) => {
      const byId = new Map(newItems.map((it, i) => [it.id, metas[i]]));
      setItems((prev) =>
        prev.map((p) => {
          const m = byId.get(p.id);
          if (!m) return p;
          const withExif = m.exif ? { ...p, exif: m.exif } : p;
          return m.meta ? applyPortable(withExif, m.meta) : withExif;
        }),
      );
      const paired = validFiles.filter((f) => sidecars.has(pairKey(f))).length;
      setImportStatus(`${validFiles.length} photos${paired ? `, ${paired} sidecars` : ''}`);
    });

    // Persist original blobs (including full-res RAWs) to IndexedDB in background
    Promise.all(
      validFiles.map((file, i) =>
        StorageService.persistBlob(newItems[i].id, 'orig', file).catch(err =>
          console.warn("Blob persist warning:", newItems[i].id, err)
        )
      )
    ).catch(() => {});

    // Decode camera RAW / HEIC / TIFF locally via native Rust LibRaw (or web server fallback)
    if (itemsNeedingNativeDecode.length > 0) {
      void decodeNativeRawItems(itemsNeedingNativeDecode);
    }
  }, [decodeNativeRawItems]);

  const handleAddFile = useCallback(async (type: MediaType) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = type === 'image' ? PHOTO_ACCEPT_ATTR : 'video/*';
    input.multiple = true;
    input.onchange = (e) => {
      const files = Array.from((e.target as HTMLInputElement).files || []);
      processFiles(files, type);
    };
    input.click();
  }, [processFiles]);

  const handleAddFolder = useCallback(async () => {
    const input = document.createElement('input') as HTMLInputElement & { webkitdirectory?: boolean };
    input.type = 'file';
    input.multiple = true;
    input.webkitdirectory = true;
    input.setAttribute('webkitdirectory', '');
    input.setAttribute('directory', '');
    input.onchange = (e) => {
      const files = Array.from((e.target as HTMLInputElement).files || []);
      processFiles(files, 'image');
    };
    input.click();
  }, [processFiles]);

  // Drag-and-drop handlers
  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
  }, []);

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDragOver(false);
    const dropped = Array.from(e.dataTransfer.files);
    // A client's response file goes to the Deliver tab.
    const responses = dropped.filter((f) => /\.json$/i.test(f.name));
    const files = dropped.filter((f) => !responses.includes(f));
    if (responses.length > 0) {
      setTab('deliver');
      void deliver.importFiles(responses);
    }
    if (files.length > 0) {
      const imageFiles = files.filter((f) => isSupportedPhotoFile(f) || isSidecar(f));
      const hadVideo = files.some(f => f.type.startsWith('video/'));
      if (hadVideo) {
        setStatusError("Video editing is coming soon — only photo and RAW files were imported.");
      }
      if (imageFiles.some((f) => !isSidecar(f))) {
        processFiles(imageFiles, 'image');
      } else if (!hadVideo) {
        setStatusError("Unsupported file type — drop JPEG, PNG, TIFF, WebP, HEIC, or camera RAW files.");
      }
    }
  }, [processFiles, deliver]);

  // Global keyboard shortcuts
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if (viewState !== 'app') return;
      const target = e.target as HTMLElement | null;
      if (target && (target.closest('input, textarea, select, [contenteditable="true"]') || target.isContentEditable)) {
        return;
      }
      const mod = e.ctrlKey || e.metaKey;
      if (!mod) return;

      if (e.key.toLowerCase() === 'z' && e.shiftKey) {
        e.preventDefault();
        handleRecipeRedo();
      } else if (e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        if (currentHistory.past.length > 0) {
          handleRecipeUndo();
        } else if (currentItem && currentItem.checkpoints.length > 1) {
          const prev = currentItem.checkpoints[currentItem.checkpoints.length - 2];
          setItems(its => its.map(p => p.id === currentItem.id ? {
            ...p,
            processedUrl: prev.url,
            checkpoints: p.checkpoints.slice(0, -1),
            activeVariantId: findVariantIdForCheckpoint(p.variants, prev.id, prev.url),
          } : p));
        } else if (currentItem && currentItem.checkpoints.length === 1) {
          setItems(its => its.map(p => p.id === currentItem.id ? {
            ...p,
            processedUrl: null,
            checkpoints: [],
            activeVariantId: 'v0-original',
          } : p));
        }
      } else if (e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (currentItem) setIsPromptBarOpen(v => !v);
      } else if (e.key.toLowerCase() === 'e' && !e.shiftKey) {
        e.preventDefault();
        if (currentItem) setIsExportOpen(true);
      } else if (e.key.toLowerCase() === 'o') {
        e.preventDefault();
        handleAddFile('image');
      } else if (e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (currentItem) setIsExportOpen(true);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [viewState, currentItem, currentHistory.past.length, handleRecipeUndo, handleRecipeRedo, handleAddFile]);

  // Native Tauri / Electron menu listeners
  useEffect(() => {
    let active = true;
    let cleanupImport: (() => void) | undefined;
    let cleanupExport: (() => void) | undefined;

    listenMenuAction('menu-import-images', () => {
      if (active) void handleAddFile('image');
    }).then((fn) => {
      cleanupImport = fn;
    });

    listenMenuAction('menu-export', () => {
      if (!active) return;
      if (currentItem) setIsExportOpen(true);
    }).then((fn) => {
      cleanupExport = fn;
    });

    return () => {
      active = false;
      cleanupImport?.();
      cleanupExport?.();
    };
  }, [currentItem, handleAddFile]);

  const handleProcess = async (instruction: string, toolLabel: string, isBatch: boolean, extra?: any) => {
    const targets = isBatch ? items.filter(i => selectedIds.includes(i.id)) : [currentItem].filter(Boolean) as ProjectItem[];
    if (targets.length === 0 || isProcessing) return;

    setStatusError(null);
    setIsProcessing(true);

    // Determine if this is a local (Sharp) or AI (Gemini) operation
    const isLocal = LOCAL_TOOLS.has(activeTool);
    setLoadingMessage(
      isBatch
        ? `Processing ${targets.length} photos (${toolLabel})…`
        : isLocal
          ? `Applying ${toolLabel} locally…`
          : `Running ${toolLabel}…`
    );

    const startTime = Date.now();
    try {
      const results = await Promise.all(targets.map(async (target) => {
        setItems(prev => prev.map(p => p.id === target.id ? { ...p, status: 'processing' } : p));
        const sourceUrl = target.processedUrl || target.originalUrl;

        try {
          let resultUrl = '';

          if (isLocal) {
            // Route to local Sharp processing (instant)
            resultUrl = await localProcess(sourceUrl, activeTool, {
              text: extra?.watermarkText || instruction.split(':').pop()?.trim(),
            });
          } else if (activeTool === 'watermark' || activeTool === 'logo-gen') {
            resultUrl = await applyWatermark(sourceUrl, instruction.split(':').pop()?.trim() || 'PHOTOGENIX');
          } else if (activeTool === 'aspect-ratio') {
            const ratio = extra?.aspectRatio || instruction.split(':').pop()?.trim();
            resultUrl = await transformImage(
              sourceUrl,
              `Re-crop and intelligently extend this image to a ${ratio} aspect ratio. Fill gaps with context-aware textures. IMAGE ONLY.`,
              ratio
            );
          } else if (target.mediaType === 'image') {
            resultUrl =
              (activeTool === 'super-engine' || activeTool === 'neural-beauty')
                ? await superProcess(sourceUrl)
                : await transformImage(sourceUrl, instruction);
          } else {
            throw new Error("Video processing is coming soon and is currently disabled.");
          }

          const historyItem: HistoryItem = { id: Date.now().toString() + target.id, url: resultUrl, prompt: instruction, timestamp: Date.now(), toolLabel };
          const resp = await fetch(resultUrl);
          const blob = await resp.blob();
          await StorageService.persistBlob(target.id, 'proc', blob);
          await StorageService.persistVariantBlob(target.id, historyItem.id, blob);

          return { id: target.id, resultUrl, historyItem };
        } catch (e) {
          console.error(`Processing failed for ${target.id}:`, e);
          return { id: target.id, error: true as const };
        }
      }));

      setItems(prev => prev.map(item => {
        const res = results.find(r => r.id === item.id);
        if (!res || (res as any).error) return item;
        const r = res as any;
        const nextVariants = appendVariant(item.variants || [], item.originalUrl, {
          id: r.historyItem.id,
          kind: isLocal ? 'local' : 'generative',
          url: r.resultUrl,
          toolLabel,
          prompt: instruction,
          recipe: item.recipe,
        });
        return {
          ...item,
          processedUrl: r.resultUrl,
          status: 'done' as const,
          lastTool: toolLabel,
          history: [...item.history, r.historyItem],
          checkpoints: [...item.checkpoints, r.historyItem],
          variants: nextVariants,
          activeVariantId: r.historyItem.id,
          metadata: { ...item.metadata, lastUsedPrompt: instruction } as any
        };
      }));

      const failed = results.filter((r) => (r as { error?: boolean }).error).length;
      if (failed > 0) {
        setStatusError(failed === results.length ? `${toolLabel} failed` : `${toolLabel} failed on ${failed} of ${results.length}`);
      }
      setLastOpTime(Date.now() - startTime);
      Analytics.trackPerformance('tool_process', Date.now() - startTime);
    } finally {
      setIsProcessing(false);
    }
  };

  const handleCoordinateSelect = useCallback(async (x: number, y: number) => {
    if (!currentItem || activeTool !== 'spot-heal-pro' || isProcessing) return;
    setIsProcessing(true);
    setLoadingMessage("Healing selected area…");
    try {
      const sourceUrl = currentItem.processedUrl || currentItem.originalUrl;
      const result = await healSpot(sourceUrl, x, y, spotRadius);

      const historyItem = { id: Date.now().toString(), url: result, prompt: `Spot heal @ ${x.toFixed(1)}%, ${y.toFixed(1)}%`, timestamp: Date.now(), toolLabel: 'Spot heal' };
      const resp = await fetch(result);
      const blob = await resp.blob();
      await StorageService.persistBlob(currentItem.id, 'proc', blob);
      await StorageService.persistVariantBlob(currentItem.id, historyItem.id, blob);
      setItems(prev => prev.map(p => {
        if (p.id !== currentItem.id) return p;
        const nextVariants = appendVariant(p.variants || [], p.originalUrl, {
          id: historyItem.id,
          kind: 'generative',
          url: result,
          toolLabel: 'Spot heal',
          prompt: historyItem.prompt,
          recipe: p.recipe,
        });
        return {
          ...p,
          processedUrl: result,
          history: [...p.history, historyItem],
          checkpoints: [...p.checkpoints, historyItem],
          variants: nextVariants,
          activeVariantId: historyItem.id,
          status: 'done',
        };
      }));
    } catch (e) {
      console.error("Heal failed", e);
    } finally {
      setIsProcessing(false);
    }
  }, [currentItem, activeTool, isProcessing, spotRadius]);

  /* ---------------- studio shell wiring (docs/studio-shell-spec.md) ---------------- */

  const visibleItems = lib.visible;

  /* ---------------- Release 3: analysis, Lightroom import, hot folder, XMP export ---------------- */

  // Similarity hash, sharpness, exposure and faces for every photo, one at a time in the background (Release 4 adds
  // `review`, so photos measured by Release 3 are measured again once).
  const analysingRef = useRef(false);
  const analysisFailedRef = useRef(new Set<string>());
  const pendingAnalysis = useMemo(
    () => items.filter((i) => i.mediaType === 'image' && (!i.dhash || !i.review) && i.originalUrl && !analysisFailedRef.current.has(i.id)),
    [items],
  );
  useEffect(() => {
    const next = pendingAnalysis[0];
    if (!next || analysingRef.current) return;
    analysingRef.current = true;
    analysePhoto(next.processedUrl || next.originalUrl)
      .then((a) => setItems((prev) => prev.map((p) => (p.id === next.id ? { ...p, dhash: a.dhash, sharpness: a.sharpness, review: a.review } : p))))
      .catch((err) => {
        console.warn('[photogenix-analysis] skipped', next.fileName, err);
        analysisFailedRef.current.add(next.id);
        setItems((prev) => [...prev]);
      })
      .finally(() => {
        analysingRef.current = false;
      });
  }, [pendingAnalysis]);

  const handleImportLightroom = useCallback(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = '.lrcat';
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      try {
        const cat = await readLightroomCatalog(new Uint8Array(await file.arrayBuffer()), { locateWasm: () => sqlWasmUrl });
        const index = indexByFileName(cat);
        const hits = new Map(
          itemsForFlushRef.current
            .filter((p) => (p.projectId ?? DEFAULT_PROJECT_ID) === activeProjectIdRef.current && p.fileName)
            .flatMap((p) => {
              const hit = matchPhoto(index, p.fileName ?? '');
              return hit ? [[p.id, hit.meta] as const] : [];
            }),
        );
        setItems((prev) => prev.map((p) => (hits.has(p.id) ? applyPortable(p, hits.get(p.id) ?? {}) : p)));
        setImportStatus(`Lightroom ${hits.size} of ${cat.photos.length}`);
      } catch (err) {
        console.error('[photogenix-lrcat] import failed', err);
        setStatusError(err instanceof Error && err.message === 'Not a Lightroom catalog' ? 'Not a Lightroom catalog' : 'Could not read that catalog');
      }
    };
    input.click();
  }, []);

  const pendingSidecarsRef = useRef<ReadonlyMap<string, File>>(new Map());
  const handleHotFiles = useCallback(
    async (files: File[]) => {
      const project = itemsForFlushRef.current.filter((p) => (p.projectId ?? DEFAULT_PROJECT_ID) === activeProjectIdRef.current);
      const imported = new Set(project.map((p) => baseKey(p.fileName ?? '')));
      const route = routeHotFolderFiles(files, pendingSidecarsRef.current, imported);
      pendingSidecarsRef.current = route.pending;
      if (route.lateSidecars.length) {
        const metas = await readSidecars(route.lateSidecars.map((f) => f));
        const byBase = new Map([...metas.entries()].map(([k, v]) => [k.slice(k.lastIndexOf('/') + 1), v]));
        setItems((prev) =>
          prev.map((p) => {
            const meta = byBase.get(baseKey(p.fileName ?? ''));
            return meta && (p.projectId ?? DEFAULT_PROJECT_ID) === activeProjectIdRef.current ? applyPortable(p, meta) : p;
          }),
        );
      }
      if (route.toImport.length) await processFiles([...route.toImport], 'image');
    },
    [processFiles],
  );

  const startHot = useCallback(async () => {
    const handle = await startHotFolder(
      (files) => void handleHotFiles(files),
      (message) => setStatusError(message),
    );
    if (handle) setHotFolder(handle);
  }, [handleHotFiles]);

  const stopHot = useCallback(() => {
    hotFolder?.stop();
    setHotFolder(null);
  }, [hotFolder]);

  useEffect(() => () => hotFolder?.stop(), [hotFolder]);

  const handleExportXmp = useCallback(async () => {
    const baseCounts = lib.selected.reduce((m, it) => {
      const k = sidecarNameFor(it.fileName ?? it.id).toLowerCase();
      return m.set(k, (m.get(k) ?? 0) + 1);
    }, new Map<string, number>());
    const files = lib.selected.map((it) => ({
      // RAW+JPEG pairs share a base name; those use the full-name convention (IMG_0001.JPG.xmp) so neither is lost.
      name: (baseCounts.get(sidecarNameFor(it.fileName ?? it.id).toLowerCase()) ?? 0) > 1 ? `${it.fileName ?? it.id}.xmp` : sidecarNameFor(it.fileName ?? `${it.id}.jpg`),
      blob: new Blob([buildXmpSidecar(toPortable(it), it.recipe)], { type: 'application/rdf+xml' }),
    }));
    try {
      await saveFiles(files, 'PhotoGenix_sidecars.zip');
    } catch (err) {
      console.error('[photogenix-xmp] export failed', err);
      setStatusError('Could not save sidecars');
    }
  }, [lib.selected]);

  // When a filter hides the photo being edited (e.g. flagging it under "Unflagged"), move on to the photo that came
  // after it, so culling continues in order; fall back to the one before it.
  const prevVisibleRef = useRef<readonly ProjectItem[]>([]);
  useEffect(() => {
    const prev = prevVisibleRef.current;
    prevVisibleRef.current = visibleItems;
    if (visibleItems.length === 0) {
      if (selectedIds.length > 0) setSelectedIds([]);
      return;
    }
    if (visibleItems.some((i) => i.id === selectedIds[0])) return;
    const shown = new Set(visibleItems.map((i) => i.id));
    const at = prev.findIndex((i) => i.id === selectedIds[0]);
    const after = at >= 0 ? prev.slice(at + 1).find((i) => shown.has(i.id)) : undefined;
    const before = at >= 0 ? [...prev.slice(0, at)].reverse().find((i) => shown.has(i.id)) : undefined;
    setSelectedIds([(after ?? before ?? visibleItems[0]).id]);
  }, [visibleItems, selectedIds]);

  const updateItem = useCallback((id: string, fn: (p: ProjectItem) => ProjectItem) => {
    setItems((prev) => prev.map((p) => (p.id === id ? fn(p) : p)));
  }, []);

  const updateSelected = useCallback(
    (fn: (p: ProjectItem) => ProjectItem) => {
      const ids = new Set(selectedIds);
      setItems((prev) => prev.map((p) => (ids.has(p.id) ? fn(p) : p)));
    },
    [selectedIds],
  );

  const stepSelection = useCallback(
    (dir: 1 | -1) => {
      if (visibleItems.length === 0) return;
      const idx = visibleItems.findIndex((i) => i.id === selectedIds[0]);
      const next = visibleItems[Math.min(visibleItems.length - 1, Math.max(0, idx + dir))];
      if (next) setSelectedIds([next.id]);
    },
    [visibleItems, selectedIds],
  );

  const selectCursorTool = useCallback((id: CursorToolId) => {
    setCursorTool(id);
    setDustEditing(false);
    const def = CURSOR_TOOLS.find((t) => t.id === id);
    if (def?.tab) setTab(def.tab);
    if (id === 'heal') setActiveTool('spot-heal-pro');
  }, []);

  const viewerRef = useRef<ViewerHandle>(null);
  const [showTools, setShowTools] = useState(true);
  const [showBrowser, setShowBrowser] = useState(true);
  const [focusView, setFocusView] = useState(false);

  const viewerGesture: ViewerGesture = cursorTool === 'zoom' ? 'zoom' : cursorTool === 'crop' ? 'crop' : cursorTool === 'straighten' ? 'straighten' : 'none';

  /** A box drawn on the displayed image narrows the current crop (crop is applied after 90° turns and flips). */
  const handleViewerCrop = useCallback(
    (r: CropRect) => {
      const cw = currentRecipe.crop_w;
      const ch = currentRecipe.crop_h;
      updateCurrentRecipe(
        {
          ...currentRecipe,
          crop_x: currentRecipe.crop_x + r.x0 * cw,
          crop_y: currentRecipe.crop_y + r.y0 * ch,
          crop_w: Math.max(0.02, (r.x1 - r.x0) * cw),
          crop_h: Math.max(0.02, (r.y1 - r.y0) * ch),
        },
        true,
      );
      announceValue('Crop', `${Math.round((r.x1 - r.x0) * 100)} × ${Math.round((r.y1 - r.y0) * 100)} %`);
    },
    [currentRecipe, updateCurrentRecipe],
  );

  /** A line drawn along a horizon or edge levels it. */
  const handleViewerStraighten = useCallback(
    (tilt: number) => {
      const def = getParam('shape.rotation.angle');
      const next = withParam(currentRecipe, def, currentRecipe.rotation_deg + STRAIGHTEN_SIGN * tilt);
      updateCurrentRecipe(next, true);
      announceValue('Angle', formatParam(def, next.rotation_deg));
    },
    [currentRecipe, updateCurrentRecipe],
  );

  // Hardware sends bursts faster than React re-renders: accumulate on a ref, show as a draft, commit once settled.
  const surfaceDraftRef = useRef<{ target: string; recipe: EditRecipe } | null>(null);
  const surfaceCommitTimer = useRef<number | undefined>(undefined);
  const updateRecipeRef = useRef(updatePanelRecipe);
  updateRecipeRef.current = updatePanelRecipe;
  // What the hardware edits: the photo, or one of its layers.
  const surfaceTarget = currentItem ? `${currentItem.id}|${editedLayer}` : undefined;
  const surfaceTargetRef = useRef<string | undefined>(undefined);
  surfaceTargetRef.current = surfaceTarget;

  const handleSurfaceEvent = useCallback(
    (e: SurfaceEvent) => {
      if (e.kind === 'param-absolute' || e.kind === 'param-relative') {
        if (!surfaceTarget) return;
        const def = getParam(e.id);
        const pending = surfaceDraftRef.current;
        const base = pending && pending.target === surfaceTarget ? pending.recipe : panelRecipe;
        const next = e.kind === 'param-absolute' ? setParamNormalized(base, def, e.t) : nudgeParam(base, def, e.steps);
        surfaceDraftRef.current = { target: surfaceTarget, recipe: next };
        updatePanelRecipe(next, false);
        announceValue(def.label, formatParam(def, next[def.key]));
        window.clearTimeout(surfaceCommitTimer.current);
        surfaceCommitTimer.current = window.setTimeout(() => {
          const settled = surfaceDraftRef.current;
          surfaceDraftRef.current = null;
          // Switching photo or layer within the window drops the draft rather than writing it to the wrong one.
          if (settled && settled.target === surfaceTargetRef.current) updateRecipeRef.current(settled.recipe, true);
        }, 300);
        return;
      }
      const tabIdx = TABS.findIndex((t) => t.id === tab);
      switch (e.id) {
        case 'edit.undo':
          handleRecipeUndo();
          break;
        case 'edit.redo':
          handleRecipeRedo();
          break;
        case 'browser.next':
          stepSelection(1);
          break;
        case 'browser.prev':
          stepSelection(-1);
          break;
        case 'browser.pick':
          updateSelected((p) => setPick(p, 'pick'));
          break;
        case 'browser.reject':
          updateSelected((p) => setPick(p, 'reject'));
          break;
        case 'tab.next':
          setTab(TABS[(tabIdx + 1) % TABS.length].id);
          break;
        case 'tab.prev':
          setTab(TABS[(tabIdx + TABS.length - 1) % TABS.length].id);
          break;
        case 'view.compare':
          setCompare((c) => (c === 'after' ? 'split' : 'after'));
          break;
        case 'view.fit':
          setZoom((z) => (z === 'fit' ? 1 : 'fit'));
          break;
        default: {
          const rating = Number(e.id.split('.').pop());
          updateSelected((p) => ({ ...p, rating }));
        }
      }
    },
    [surfaceTarget, panelRecipe, updatePanelRecipe, handleRecipeUndo, handleRecipeRedo, stepSelection, updateSelected, tab],
  );

  const surfaces = useControlSurfaces(panelRecipe, handleSurfaceEvent);

  // Real pixel size of the original (the viewer shows a downscaled preview).
  const originalUrlForSize = currentItem?.originalUrl ?? '';
  useEffect(() => {
    setImageSize(null);
    if (!originalUrlForSize) return undefined;
    let alive = true;
    const img = new Image();
    img.onload = () => alive && setImageSize({ w: img.naturalWidth, h: img.naturalHeight });
    img.src = originalUrlForSize;
    return () => {
      alive = false;
    };
  }, [originalUrlForSize]);

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    const w = window as unknown as { __pgSurface?: { simulate: typeof surfaces.simulate } };
    w.__pgSurface = { simulate: surfaces.simulate };
    return () => {
      delete w.__pgSurface;
    };
  }, [surfaces.simulate]);

  useStudioKeys({
    enabled: viewState === 'app' && !isExportOpen && !isReviewOpen && !isSurfacesOpen && !isCullOpen,
    setCursorTool: selectCursorTool,
    rate: (r) => updateSelected((p) => (r === 0 ? { ...p, rating: 0 } : setRating(p, r))),
    tag: (t: ColorTag) => updateSelected((p) => setColorTag(p, t)),
    pick: (pk: PickState | null) => updateSelected((p) => setPick(p, pk)),
    step: stepSelection,
    toggleFit: () => setZoom((z) => (z === 'fit' ? 1 : 'fit')),
    toggleCompare: () => setCompare((c) => (c === 'after' ? 'split' : 'after')),
    setTab,
    toggleGrid: () => setShowGrid((v) => !v),
    toggleClipping: () => setShowExposureWarning((v) => !v),
    cull: () => setIsCullOpen(true),
    trashSelection: () => (lib.scope.kind === 'trash' ? lib.restoreSelection() : lib.trashSelection()),
    reset: handleRecipeReset,
    rotate: (dir) => updateCurrentRecipe({ ...currentRecipe, rotate_90_steps: (currentRecipe.rotate_90_steps + (dir > 0 ? 1 : 3)) % 4 }, true),
    zoomStep: (dir) => viewerRef.current?.zoomStep(dir),
    fit: () => setZoom('fit'),
    toggleTools: () => setShowTools((v) => !v),
    toggleBrowser: () => setShowBrowser((v) => !v),
    toggleFocusView: () => setFocusView((v) => !v),
    toggleMask: () => layers.layer && layers.toggleOverlay(),
    brushSize: layers.stepBrush,
    escape: () => {
      if (isSurfacesOpen) setIsSurfacesOpen(false);
      else if (isExportOpen) setIsExportOpen(false);
      else if (isReviewOpen) setIsReviewOpen(false);
      else if (isPromptBarOpen) setIsPromptBarOpen(false);
      else if (isHelpOpen) setIsHelpOpen(false);
      else if (focusView) setFocusView(false);
      else return false;
      return true;
    },
  });

  const handleViewerPick = useCallback(
    async (fx: number, fy: number) => {
      const sourceUrl = activeBaseUrlForDevelop;
      if (!currentItem || !sourceUrl) return;
      try {
        // The click is on the transformed preview; sample the same spot in the untransformed active source.
        const at = displayToSource(currentRecipe, { x: fx, y: fy }, sourceAspect ?? undefined);
        if (cursorTool === 'colour' && previewBytes) {
          // The bytes the engine starts from, so a colour mask made from the sample matches what the engine sees.
          const url = URL.createObjectURL(new Blob([(await previewBytes()) as BlobPart]));
          try {
            const rgb = readPixel(await loadPixels(url), at.x, at.y);
            layers.setSample([rgb[0], rgb[1], rgb[2]]);
            announceValue('Colour', rgb.join(' '));
          } finally {
            URL.revokeObjectURL(url);
          }
          return;
        }
        const src = await loadPixels(sourceUrl);
        const wb = neutralWhiteBalance(readPixel(src, at.x, at.y));
        if (!wb) {
          setStatusError('Pick a mid-tone grey, not black or white');
          return;
        }
        updateCurrentRecipe({ ...currentRecipe, ...wb }, true);
        announceValue('White balance', `${wb.temperature_k} K · ${wb.tint > 0 ? '+' : ''}${wb.tint}`);
      } catch (err) {
        console.error('White balance pick failed', err);
        setStatusError('Could not read that pixel');
      }
    },
    [currentItem, currentRecipe, updateCurrentRecipe, activeBaseUrlForDevelop, cursorTool, previewBytes, sourceAspect, layers.setSample],
  );

  /** Dust and spots: a click on the photo adds a spot, or removes the one under it. */
  const handleDustClick = useCallback(
    (fx: number, fy: number) => {
      const aspect = sourceAspect ?? 1.5;
      const at = viewToSource(currentRecipe, { x: fx, y: fy }, aspect);
      updateCurrentRecipe({ ...currentRecipe, dust_spots: toggleDust(currentRecipe.dust_spots, at, dustRadius(dustSize), aspect) }, true);
    },
    [currentRecipe, updateCurrentRecipe, sourceAspect, dustSize],
  );
  const dustMode = dustEditing && tab === 'refine';
  const handleSampleNeutral = () => {
    const wb = layers.sample && neutralWhiteBalance(layers.sample);
    if (!wb) {
      setStatusError('Pick a mid-tone grey, not black or white');
      return;
    }
    updateCurrentRecipe({ ...currentRecipe, ...wb }, true);
    announceValue('White balance', `${wb.temperature_k} K · ${wb.tint > 0 ? '+' : ''}${wb.tint}`);
  };

  const handleKeystone = (guides: readonly [Guide, Guide]) => {
    const fix = sourceAspect ? solveKeystone(currentRecipe, sourceAspect, guides) : null;
    if (!fix) {
      announceValue('Keystone', 'no match');
      return;
    }
    updateCurrentRecipe({ ...currentRecipe, ...fix }, true);
    announceValue('Keystone', String(fix.keystone_v ?? fix.keystone_h));
  };

  const SURFACE_TOOLS: readonly SurfaceTool[] = ['brush', 'eraser', 'linear', 'radial', 'keystone'];
  const surfaceTool = SURFACE_TOOLS.find((t) => t === cursorTool) ?? null;

  const hasVariants = Boolean(currentItem?.variants && currentItem.variants.length > 0);
  const activeVariant =
    currentItem && hasVariants ? resolveActiveVariant(currentItem.variants, currentItem.activeVariantId, currentItem.originalUrl) : null;
  const baseAfter = currentItem ? (activeVariant ? activeVariant.url : currentItem.processedUrl || currentItem.originalUrl) : '';
  const healMode = cursorTool === 'heal';
  const afterUrl = healMode ? baseAfter : developPreviewUrl || baseAfter;
  const isDevelopingRaw = currentItem?.status === 'developing';
  const busyText = isDevelopingRaw ? `Decoding ${currentItem?.fileExtension?.toUpperCase() ?? 'RAW'}` : isProcessing ? loadingMessage : null;
  const footer = currentItem
    ? [
        currentItem.fileName ?? currentItem.id.slice(0, 8),
        (currentItem.fileExtension ?? '').toUpperCase(),
        imageSize ? `${imageSize.w} × ${imageSize.h}` : '',
        ...captureLine(currentItem.exif),
        `${currentItem.rating ?? 0}★`,
      ].filter(Boolean)
    : ['No photo'];
  const captureInfo = currentItem ? captureLine(currentItem.exif).slice(0, 3) : [];
  // Describes the multi-selection, else exactly what the browser shows (album, filter, search), never the whole project.
  const describe = useDescribe(lib.selected.length > 1 ? lib.selected : lib.visible, setItems);
  const r3Props: R3Props = {
    onAddImage: () => handleAddFile('image'),
    onAddFolder: handleAddFolder,
    onAddVideo: () => handleAddFile('video'),
    onImportLightroom: handleImportLightroom,
    importStatus,
    hotFolder: { supported: isHotFolderSupported(), folderName: hotFolder?.folderName ?? null, start: () => void startHot(), stop: stopHot },
    grid: { type: gridType, onType: setGridType, shown: showGrid, onShown: setShowGrid },
    navigator: { imageUrl: afterUrl, view: viewRect, onCenter: (fx, fy) => viewerRef.current?.centerOn(fx, fy) },
    exportMeta: { value: exportMeta, onChange: setExportMeta },
    describe,
  };

  const emptyState = lib.projectItems.some((i) => !i.trashedAt) ? (
    <div className="flex flex-col items-center gap-2">
      <span className="pg-caption text-pg-text-2">No matches</span>
      <button type="button" className="pg-chip-btn" onClick={() => lib.setFilter({ minRating: 0, pick: 'all', tags: [], search: '' })}>
        Clear filters
      </button>
    </div>
  ) : (
    <button
      type="button"
      className="flex flex-col items-center gap-2 px-12 py-10 border border-dashed border-line-strong rounded-md bg-pane hover:bg-elevated"
      onClick={() => handleAddFile('image')}
    >
      <PackageOpen size={32} className="text-pg-text-3" />
      <span className="text-sm text-pg-text">Import photos</span>
    </button>
  );

  const generateTools = (
    <GenerateBody
      activeTool={activeTool}
      onSelectTool={(id) => {
        setActiveTool(id);
        setCursorTool(id === 'spot-heal-pro' ? 'heal' : cursorTool === 'heal' ? 'pan' : cursorTool);
      }}
      isProcessing={isProcessing}
      selectedCount={selectedIds.length}
      healRadius={spotRadius}
      onHealRadius={setSpotRadius}
      onProcess={handleProcess}
    />
  );

  const removeItem = (id: string) => {
    const removed = items.find((i) => i.id === id);
    if (removed) {
      previewBytesCacheRef.current.delete(removed.originalUrl);
      previewBytesCacheRef.current.delete(`${removed.originalUrl}#base-auto`);
      previewBytesCacheRef.current.delete(`${removed.originalUrl}#base-linear`);
      if (removed.processedUrl) previewBytesCacheRef.current.delete(removed.processedUrl);
      removed.variants?.forEach((v) => previewBytesCacheRef.current.delete(v.url));
    }
    StorageService.removeItem(id);
    rawFileByIdRef.current.delete(id);
    clearDraftForItem(id);
    setRecipeHistories((prev) => {
      if (!(id in prev)) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
    setItems((prev) => prev.filter((i) => i.id !== id));
    setSelectedIds((prev) => prev.filter((x) => x !== id));
  };

  if (viewState === 'landing') {
    return (
      <>
        <LandingPage onGetStarted={() => setIsAuthModalOpen(true)} isAuthenticated={!!user} onReturnToApp={() => setViewState('app')} />
        {isAuthModalOpen && (
          <AuthModal
            isOpen={isAuthModalOpen}
            user={user}
            onClose={() => setIsAuthModalOpen(false)}
            onSuccess={(u) => {
              setUser(u);
              setIsAuthModalOpen(false);
              setViewState('app');
            }}
          />
        )}
      </>
    );
  }

  return (
    <LibraryContext.Provider value={lib}>
    <DeliverContext.Provider value={deliver}>
    <div
      className={`pg-shell ${focusView ? 'is-focus' : ''}`}
      style={{ '--pg-panel-w': `${layout.panel}px`, '--pg-browser-w': `${layout.browser}px` } as React.CSSProperties}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {!focusView && (
        <Toolbar
          cursorTool={cursorTool}
          onCursorTool={selectCursorTool}
          canUndo={currentHistory.past.length > 0}
          canRedo={currentHistory.future.length > 0}
          hasPhoto={Boolean(currentItem)}
          showGrid={showGrid}
          showClipping={showExposureWarning}
          promptOpen={isPromptBarOpen}
          onImport={() => handleAddFile('image')}
          onExport={() => setIsExportOpen(true)}
          onCull={() => setIsCullOpen(true)}
          onUndo={handleRecipeUndo}
          onRedo={handleRecipeRedo}
          onReset={handleRecipeReset}
          onToggleGrid={() => setShowGrid((v) => !v)}
          onToggleClipping={() => setShowExposureWarning((v) => !v)}
          onTogglePrompt={() => setIsPromptBarOpen((v) => !v)}
          onSurfaces={() => setIsSurfacesOpen(true)}
          onHelp={() => setIsHelpOpen((v) => !v)}
          signedIn={Boolean(user)}
          onAccount={() => setIsAuthModalOpen(true)}
        />
      )}
      <div className="pg-shell-body">
        {showTools && !focusView && (
          <ToolPanel
            tab={tab}
            onTabChange={setTab}
            recipe={panelRecipe}
            histogram={liveHistogram}
            captureInfo={captureInfo}
            sourceAspect={sourceAspect}
            currentItem={currentItem ?? null}
            imageSize={imageSize}
            itemCount={lib.projectItems.filter((i) => !i.trashedAt).length}
            selectedCount={selectedIds.length}
            hasCopied={copiedRecipe !== null}
            onChangeRecipe={updatePanelRecipe}
            layers={layers}
            layerList={currentRecipe.layers}
            cursorTool={cursorTool}
            onNeutral={handleSampleNeutral}
            onArmBrush={(b) => {
              setCursorTool('brush');
              layers.arm(b);
            }}
            onCopy={() => setCopiedRecipe({ ...currentRecipe })}
            onApplyCopied={handleApplyCopiedAdjustments}
            onOpenExport={() => setIsExportOpen(true)}
            onExportXmp={() => void handleExportXmp()}
            r3={r3Props}
            generateTools={generateTools}
            styleTools={styleTools}
            onDeleteStyle={lib.deleteStyle}
            exportRecipes={exportRecipes}
            onAutoAdjust={handleAutoAdjust}
            photoUrl={activeBaseUrlForDevelop}
            onUpdateFaces={updateFacesOf}
            refine={{
              dust: {
                editing: dustMode,
                onEditing: (v) => {
                  if (v && cursorTool === 'heal') setCursorTool('pan');
                  setDustEditing(v);
                },
                size: dustSize,
                onSize: setDustSize,
              },
              onUpdateRecipe: updateRecipeOf,
              loadFull: nativeRawPreview ? loadFullRaw : undefined,
            }}
          />
        )}
        <main className="pg-main flex flex-col flex-1 relative" aria-label="Photo">
          <h1 className="pg-sr-only">PhotoGenix studio</h1>
          {showTools && !focusView && (
            <ResizeHandle
              label="Tool panel width"
              side="left"
              value={layout.panel}
              min={280}
              max={440}
              defaultValue={320}
              direction={1}
              onChange={(panel) => setLayout((l) => ({ ...l, panel }))}
            />
          )}
          {showBrowser && !focusView && (
            <ResizeHandle
              label="Browser width"
              side="right"
              value={layout.browser}
              min={120}
              max={360}
              defaultValue={168}
              direction={-1}
              onChange={(browser) => setLayout((l) => ({ ...l, browser }))}
            />
          )}
          {statusError && (
            <div role="alert" className="pg-viewer-bar is-top text-danger-text">
              <span className="flex-1 truncate">{statusError}</span>
              <button type="button" className="pg-chip-btn" onClick={() => setStatusError(null)}>
                Dismiss
              </button>
            </div>
          )}
          {currentItem?.mediaType === 'video' ? (
            <VideoWorkspace item={currentItem} isProcessing={isProcessing} />
          ) : (
            <Viewer
              beforeUrl={currentItem?.originalUrl ?? ''}
              afterUrl={afterUrl}
              compare={compare}
              onCompareChange={setCompare}
              zoom={zoom}
              onZoomChange={setZoom}
              panEnabled={cursorTool === 'pan'}
              showGrid={showGrid}
              gridType={gridType}
              onViewChange={setViewRect}
              showClipping={showExposureWarning}
              healMode={healMode}
              healRadius={spotRadius}
              onHeal={handleCoordinateSelect}
              ref={viewerRef}
              pickMode={dustMode || cursorTool === 'wb' || cursorTool === 'colour'}
              onPick={dustMode ? handleDustClick : handleViewerPick}
              onPointer={setPointer}
              gesture={viewerGesture}
              onCrop={handleViewerCrop}
              onStraighten={handleViewerStraighten}
              renderOver={
                sourceAspect
                  ? (box) => (
                      <MaskSurface
                        box={box}
                        tool={surfaceTool}
                        recipe={currentRecipe}
                        aspect={sourceAspect}
                        radius={brushRadius(layers.brush)}
                        hardness={layers.brush.hardness}
                        mask={layers.layer?.mask ?? null}
                        overlayUrl={layers.overlayUrl}
                        renderedUrl={afterUrl}
                        onStroke={layers.paint}
                        onLinear={(linear) => layers.setGradient({ linear })}
                        onRadial={(radial) => layers.setGradient({ radial })}
                        onKeystone={handleKeystone}
                      />
                    )
                  : undefined
              }
              busyText={busyText}
              footer={footer}
              empty={sessionReady ? emptyState : <span className="pg-caption text-pg-text-3">Loading</span>}
            />
          )}
          <PromptEditBar
            isOpen={isPromptBarOpen}
            recipe={currentRecipe}
            onApply={(next) => {
              updateCurrentRecipe(next, true);
              setTab('adjust');
            }}
            onClose={() => setIsPromptBarOpen(false)}
          />
          <HelpCorner isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
          <AuthModal
            isOpen={isAuthModalOpen}
            user={user}
            onClose={() => setIsAuthModalOpen(false)}
            onSuccess={(u) => {
              setUser(u);
              setIsAuthModalOpen(false);
            }}
          />
        </main>
        {showBrowser && !focusView && (
          <Browser
            items={lib.projectItems.filter((i) => (lib.scope.kind === 'trash' ? Boolean(i.trashedAt) : !i.trashedAt))}
            visible={visibleItems}
            selectedIds={selectedIds}
            filter={lib.filter}
            onFilterChange={lib.setFilter}
            onSelect={handleSelect}
            onRate={(id, r) => updateItem(id, (p) => setRating(p, r))}
            onRemove={(id) => updateItem(id, (p) => (p.trashedAt ? { ...p, trashedAt: undefined } : { ...p, trashedAt: Date.now() }))}
            onAdd={() => handleAddFile('image')}
            inTrash={lib.scope.kind === 'trash'}
            trashCount={lib.projectItems.filter((i) => i.trashedAt).length}
            onEmptyTrash={() => {
              const ids = lib.projectItems.filter((i) => i.trashedAt).map((i) => i.id);
              ids.forEach(removeItem);
              lib.forgetItems(ids);
            }}
          />
        )}
      </div>

      {isDragOver && (
        <div className="pg-dialog-backdrop pointer-events-none">
          <span className="pg-chip-btn">Drop photos to import</span>
        </div>
      )}
      {isSurfacesOpen && <SurfacesDialog surfaces={surfaces} onClose={() => setIsSurfacesOpen(false)} />}
      {isCullOpen && (
        <CullView
          items={visibleItems}
          selectedId={selectedIds[0]}
          pending={pendingAnalysis.length}
          onSelect={(id) => setSelectedIds([id])}
          onRate={(id, r) => updateItem(id, (p) => (r === 0 ? { ...p, rating: 0 } : setRating(p, r)))}
          onPick={(id, pk) => updateItem(id, (p) => setPick(p, pk))}
          onTag={(id, t) => updateItem(id, (p) => setColorTag(p, t))}
          onPickBest={(ids) => {
            const best = new Set(ids);
            setItems((prev) => prev.map((it) => (best.has(it.id) && it.pick !== 'pick' ? setPick(it, 'pick') : it)));
          }}
          onClose={() => setIsCullOpen(false)}
        />
      )}
      {isReviewOpen && <ReviewModal isOpen={isReviewOpen} onClose={() => setIsReviewOpen(false)} items={items} onDownloadAll={() => {}} />}
      <ExportRecipesModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        sourceUrl={activeBaseUrlForDevelop}
        sourceFilename={currentItem?.fileName ?? (currentItem ? `photo_${currentItem.id.slice(0, 6)}.${currentItem.fileExtension || 'jpg'}` : 'photo.jpg')}
        variantLabel={currentItem?.variants?.find((v) => v.id === currentItem.activeVariantId)?.label || 'V1'}
        exportRecipes={exportRecipes}
        recipe={currentRecipe}
        xmpPacket={currentItem && (exportMeta.embed || exportMeta.sidecar) ? buildXmpSidecar(toPortable(currentItem), currentRecipe) : undefined}
        writeSidecar={exportMeta.sidecar}
        embedXmp={exportMeta.embed}
        getFullResBytes={
          currentItem &&
          isTauriRuntime() &&
          (!currentItem.activeVariantId || currentItem.activeVariantId === 'v0-original') &&
          (currentItem.isRaw || NATIVE_PREVIEW_EXTENSIONS.includes(currentItem.fileExtension || ''))
            ? async () => {
                const file = await getRawFileForItem(currentItem);
                return { bytes: new Uint8Array(await file.arrayBuffer()), fileExtension: currentItem.fileExtension };
              }
            : undefined
        }
      />
      {isCreationOpen && (
        <CreationModal isOpen={isCreationOpen} onClose={() => setIsCreationOpen(false)} onCreate={() => {}} isProcessing={isProcessing} imageCount={selectedIds.length} />
      )}
    </div>
    </DeliverContext.Provider>
    </LibraryContext.Provider>
  );
};

export default App;
