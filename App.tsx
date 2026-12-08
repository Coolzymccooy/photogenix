/**
 * PHOTOGENIX FRONTEND
 * -----------------------------------------------------------------
 * Desktop + Web photo editing studio with local Sharp processing
 * and AI-powered tools via Gemini.
 * -----------------------------------------------------------------
 */

import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { ToolsPanel } from './components/ToolsPanel';
import { DevelopPanel } from './components/DevelopPanel';
import { ExportRecipesModal } from './components/ExportRecipesModal';
import { PromptEditBar } from './components/PromptEditBar';
import { ComparisonSlider } from './components/ComparisonSlider';
import { VideoWorkspace } from './components/VideoWorkspace';
import { GalleryStrip } from './components/GalleryStrip';
import { ReviewModal } from './components/ReviewModal';
import { LandingPage } from './components/LandingPage';
import { AuthModal } from './components/AuthModal';
import { CheckpointPanel } from './components/CheckpointPanel';
import { HelpCorner } from './components/HelpCorner';
import { CreationModal } from './components/CreationModal';
import { AILens } from './components/AILens';
import { Button } from './components/ui/Button';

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
  computeHistogramUnified,
  decodePreviewJpegDesktop,
  renderFramedUnified,
} from './services/engineClient';
import { rgbaToObjectUrl, urlToPreviewData, type PreviewSourceData } from './services/previewRenderer';
import { sanitizeRecipe } from './services/webglPreview';
import type { EditRecipe } from './services/generated/EditRecipe';
import type { HistogramData } from './services/generated/HistogramData';

import { AuthService, UserProfile } from './services/authService';
import { StorageService } from './services/storageService';
import { Analytics } from './services/analyticsService';
import { Scan, Cpu, PackageOpen, HelpCircle, Sparkles, Binary, Sliders, Download, AlertTriangle, Grid3x3 } from 'lucide-react';
import { ToolType, ProjectItem, HistoryItem, MediaType } from './types';

type ViewState = 'landing' | 'app';
type SidebarMode = 'develop' | 'ai-tools';
type ViewerSurround = 'dark' | 'mid' | '50';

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
  const [user, setUser] = useState<UserProfile | null>(AuthService.getCurrentUser());
  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [items, setItems] = useState<ProjectItem[]>([]);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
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
  const [isLensOpen, setIsLensOpen] = useState(false);
  const [isHelpOpen, setIsHelpOpen] = useState(false);
  const [isCreationOpen, setIsCreationOpen] = useState(false);
  const [isDragOver, setIsDragOver] = useState(false);

  const [sidebarMode, setSidebarMode] = useState<SidebarMode>('develop');
  const [viewerSurround, setViewerSurround] = useState<ViewerSurround>('dark');
  const [showExposureWarning, setShowExposureWarning] = useState(false);
  const [showGrid, setShowGrid] = useState(false);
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
        setItems(hydrated);
        setSelectedIds(prev => (prev.length > 0 && hydrated.some(li => prev.includes(li.id))) ? prev : [hydrated[0].id]);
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
  useEffect(() => {
    if (saveTimeout.current) clearTimeout(saveTimeout.current);
    if (items.length > 0 && sessionReady) {
      saveTimeout.current = setTimeout(() => {
        StorageService.saveWorkspace(items);
      }, 5000);
    }
  }, [items, sessionReady]);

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
    const hasVariants = Boolean(currentItem.variants && currentItem.variants.length > 0);
    if (!hasVariants) return currentItem.processedUrl || currentItem.originalUrl;
    return resolveActiveVariant(currentItem.variants, currentItem.activeVariantId, currentItem.originalUrl).url;
  }, [currentItem]);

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
        let cached = previewBytesCacheRef.current.get(activeBaseUrlForDevelop);
        if (!cached) {
          cached = await urlToPreviewData(activeBaseUrlForDevelop, 1024);
          previewBytesCacheRef.current.set(activeBaseUrlForDevelop, cached);
        }
        if (renderSeqRef.current !== seq) return;
        if (cached.width > 0 && cached.height > 0) {
          setSourceAspect(cached.width / cached.height);
        }

        const [framed, hist] = await Promise.all([
          renderFramedUnified(cached.bytes, currentRecipe),
          computeHistogramUnified(cached.bytes, currentRecipe),
        ]);
        if (renderSeqRef.current !== seq) return;

        const nextUrl = await rgbaToObjectUrl(
          framed.width,
          framed.height,
          framed.rgba,
          showExposureWarning
        );
        if (renderSeqRef.current !== seq) {
          URL.revokeObjectURL(nextUrl);
          return;
        }

        revokeCurrentPreview();
        lastPreviewUrlRef.current = nextUrl;
        setDevelopPreviewUrl(nextUrl);
        setLiveHistogram(hist);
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
    }, 35);

    return () => window.clearTimeout(timer);
  }, [activeBaseUrlForDevelop, currentRecipe, showExposureWarning, viewState, revokeCurrentPreview]);

  const handleSelect = useCallback((id: string, isMulti: boolean) => {
    if (isMulti) {
      setSelectedIds(prev => prev.includes(id) ? prev.filter(i => i !== id) : [...prev, id]);
    } else {
      setSelectedIds([id]);
    }
  }, []);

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

          previewBytesCacheRef.current.set(previewUrl, {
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
    const validFiles = type === 'image' ? files.filter(isSupportedPhotoFile) : files;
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
      };
      newItems.push(item);
      if (needsNativeDecode) itemsNeedingNativeDecode.push(item);
    }

    setItems(prev => [...prev, ...newItems]);
    setSelectedIds([newItems[0].id]);
    setSessionReady(true);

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
    const files = Array.from(e.dataTransfer.files);
    if (files.length > 0) {
      const imageFiles = files.filter(isSupportedPhotoFile);
      const hadVideo = files.some(f => f.type.startsWith('video/'));
      if (hadVideo) {
        setStatusError("Video editing is coming soon — only photo and RAW files were imported.");
      }
      if (imageFiles.length > 0) {
        processFiles(imageFiles, 'image');
      } else if (!hadVideo) {
        setStatusError("Unsupported file type — drop JPEG, PNG, TIFF, WebP, HEIC, or camera RAW files.");
      }
    }
  }, [processFiles]);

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
        setIsPromptBarOpen(v => !v);
      } else if (e.key.toLowerCase() === 'e') {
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

  const RenderWorkspace = () => {
    if (!sessionReady) return (
      <div className="flex flex-col items-center gap-3 font-sans">
        <Binary size={32} className="text-accent-line" />
        <span className="text-pg-text-2 text-xs">Loading workspace…</span>
      </div>
    );

    if (!currentItem) return (
      <div className="flex flex-col items-center justify-center p-12 text-center">
        <button
          type="button"
          className="px-16 py-12 border border-dashed border-line-strong bg-pane rounded-md flex flex-col items-center gap-3 hover:bg-elevated transition-colors"
          onClick={() => handleAddFile('image')}
        >
          <PackageOpen size={40} className="text-pg-text-3" />
          <span className="text-sm font-medium text-pg-text">Import photos</span>
          <span className="text-xs text-pg-text-3">JPEG, PNG, TIFF, or camera RAW</span>
        </button>
      </div>
    );

    const hasVariants = Boolean(currentItem.variants && currentItem.variants.length > 0);
    const activeVariant = hasVariants
      ? resolveActiveVariant(currentItem.variants, currentItem.activeVariantId, currentItem.originalUrl)
      : null;
    const baseAfter = activeVariant
      ? activeVariant.url
      : currentItem.processedUrl || currentItem.originalUrl;
    const isCoordinateMode = sidebarMode === 'ai-tools' && activeTool === 'spot-heal-pro';
    const afterImage = isCoordinateMode ? baseAfter : (developPreviewUrl || baseAfter);
    const isDevelopingRaw = currentItem.status === 'developing';
    return currentItem.mediaType === 'image' ? (
      <div className="w-full h-full p-6">
        <ComparisonSlider
          itemId={currentItem.id}
          beforeImage={currentItem.originalUrl}
          afterImage={afterImage}
          isProcessing={isProcessing || isDevelopingRaw}
          processingMessage={isDevelopingRaw ? `Decoding ${currentItem.fileExtension?.toUpperCase() || 'RAW'} in 16-bit Rust engine…` : loadingMessage}
          isCoordinateMode={isCoordinateMode}
          onCoordinateSelect={handleCoordinateSelect}
          spotRadius={spotRadius}
          onRefresh={loadSession}
          showGrid={showGrid}
        />
      </div>
    ) : (
      <VideoWorkspace item={currentItem} isProcessing={isProcessing} />
    );
  };

  return (
    <div
      className="flex flex-col h-screen bg-base overflow-hidden relative"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {isDragOver && (
        <div className="absolute inset-0 z-[200] bg-ground/90 flex items-center justify-center pointer-events-none">
          <div className="border-2 border-dashed border-accent-line rounded-md p-12 text-center bg-pane">
            <PackageOpen size={44} className="text-accent-line mx-auto mb-3" />
            <span className="text-pg-text text-sm font-medium">Drop photos to import</span>
          </div>
        </div>
      )}
      {viewState === 'landing' ? (
        <LandingPage
          onGetStarted={() => setIsAuthModalOpen(true)}
          isAuthenticated={!!user}
          onReturnToApp={() => setViewState('app')}
        />
      ) : (
        <div className="flex flex-1 overflow-hidden">
          <div className="flex flex-col w-full md:w-[280px] shrink-0 border-r border-line bg-pane overflow-hidden">
            <div className="grid grid-cols-2 border-b border-line shrink-0">
              <button
                type="button"
                aria-pressed={sidebarMode === 'develop'}
                onClick={() => setSidebarMode('develop')}
                className={`h-9 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  sidebarMode === 'develop'
                    ? 'bg-sunken text-pg-text border-b-2 border-accent-line'
                    : 'bg-pane text-pg-text-2 hover:text-pg-text'
                }`}
              >
                <Sliders size={13} />
                <span>Develop</span>
              </button>
              <button
                type="button"
                aria-pressed={sidebarMode === 'ai-tools'}
                onClick={() => setSidebarMode('ai-tools')}
                className={`h-9 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors ${
                  sidebarMode === 'ai-tools'
                    ? 'bg-sunken text-pg-text border-b-2 border-accent-line'
                    : 'bg-pane text-pg-text-2 hover:text-pg-text'
                }`}
              >
                <Sparkles size={13} />
                <span>AI tools</span>
              </button>
            </div>
            <div className="flex-1 min-h-0 overflow-hidden">
              {sidebarMode === 'develop' ? (
                <DevelopPanel
                  recipe={currentRecipe}
                  histogram={liveHistogram}
                  canUndo={currentHistory.past.length > 0}
                  canRedo={currentHistory.future.length > 0}
                  hasCopiedAdjustments={copiedRecipe !== null}
                  selectedCount={selectedIds.length}
                  engineMs={engineRenderMs}
                  sourceAspect={sourceAspect}
                  onChangeRecipe={updateCurrentRecipe}
                  onUndo={handleRecipeUndo}
                  onRedo={handleRecipeRedo}
                  onReset={handleRecipeReset}
                  onCopyAdjustments={() => setCopiedRecipe({ ...currentRecipe })}
                  onApplyAdjustments={handleApplyCopiedAdjustments}
                />
              ) : (
                <ToolsPanel
                  onProcess={handleProcess}
                  isProcessing={isProcessing}
                  activeTool={activeTool}
                  setActiveTool={setActiveTool}
                  projectCount={items.length}
                  onGoHome={() => setViewState('landing')}
                  activeMediaType={activeMediaType}
                  onSwitchMediaType={setActiveMediaType}
                  rangeValue={spotRadius}
                  onRangeChange={setSpotRadius}
                  selectedCount={selectedIds.length}
                />
              )}
            </div>
          </div>

          <main className="flex-1 flex flex-col min-w-0 bg-viewer relative">
            <header className="h-10 bg-ground border-b border-line flex items-center justify-between px-4 shrink-0 z-40 gap-2">
              <div className="flex items-center gap-2">
                <Button variant="secondary" size="sm" onClick={() => setIsReviewOpen(true)} disabled={items.length === 0}>
                  Review
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setIsPromptBarOpen(v => !v)}
                  icon={<Sparkles size={13} className="text-accent-line" />}
                >
                  Prompt edit
                </Button>
                {currentItem?.variants && currentItem.variants.length > 1 && (
                  <select
                    aria-label="Select image variant"
                    value={currentItem.activeVariantId || currentItem.variants[currentItem.variants.length - 1].id}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setItems(prev => prev.map(p => {
                        if (p.id !== currentItem.id) return p;
                        const chosen = p.variants?.find(v => v.id === nextId);
                        return {
                          ...p,
                          activeVariantId: nextId,
                          processedUrl: chosen && chosen.kind !== 'original' ? chosen.url : null,
                        };
                      }));
                    }}
                    className="h-7 px-2 bg-sunken border border-line-strong rounded-sm text-xs text-pg-text"
                  >
                    {currentItem.variants.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.label}
                      </option>
                    ))}
                  </select>
                )}
              </div>
              <div className="flex items-center gap-2">
                <div className="hidden md:flex items-center bg-sunken border border-line rounded-sm p-0.5 text-[11px]" role="group" aria-label="Viewer surround">
                  {(['dark', 'mid', '50'] as ViewerSurround[]).map((s) => (
                    <button
                      key={s}
                      type="button"
                      aria-pressed={viewerSurround === s}
                      onClick={() => setViewerSurround(s)}
                      className={`h-6 px-2 rounded-sm ${viewerSurround === s ? 'bg-elevated text-pg-text' : 'text-pg-text-2 hover:text-pg-text'}`}
                    >
                      {s === 'dark' ? 'Dark' : s === 'mid' ? 'Mid' : '50%'}
                    </button>
                  ))}
                </div>
                <div className="flex gap-1">
                  <button
                    type="button"
                    aria-label="Toggle exposure clipping warning"
                    aria-pressed={showExposureWarning}
                    onClick={() => setShowExposureWarning(v => !v)}
                    className={`w-7 h-7 flex items-center justify-center rounded-sm border transition-colors ${showExposureWarning ? 'bg-accent-tint text-warn border-accent-line' : 'bg-pane text-pg-text-2 border-line hover:text-pg-text hover:bg-elevated'}`}
                  >
                    <AlertTriangle size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Toggle composition grid"
                    aria-pressed={showGrid}
                    onClick={() => setShowGrid(v => !v)}
                    className={`w-7 h-7 flex items-center justify-center rounded-sm border transition-colors ${showGrid ? 'bg-accent-tint text-accent-line border-accent-line' : 'bg-pane text-pg-text-2 border-line hover:text-pg-text hover:bg-elevated'}`}
                  >
                    <Grid3x3 size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Toggle AI lens inspection"
                    aria-pressed={isLensOpen}
                    onClick={() => setIsLensOpen(!isLensOpen)}
                    className={`w-7 h-7 flex items-center justify-center rounded-sm border transition-colors ${isLensOpen ? 'bg-accent-tint text-accent-line border-accent-line' : 'bg-pane text-pg-text-2 border-line hover:text-pg-text hover:bg-elevated'}`}
                  >
                    <Scan size={14} />
                  </button>
                  <button
                    type="button"
                    aria-label="Open help panel"
                    aria-pressed={isHelpOpen}
                    onClick={() => setIsHelpOpen(!isHelpOpen)}
                    className="w-7 h-7 flex items-center justify-center rounded-sm border bg-pane text-pg-text-2 border-line hover:text-pg-text hover:bg-elevated transition-colors"
                  >
                    <HelpCircle size={14} />
                  </button>
                </div>
                <Button
                  variant="primary"
                  size="sm"
                  icon={<Download size={13} />}
                  disabled={!currentItem}
                  onClick={() => setIsExportOpen(true)}
                >
                  Export
                </Button>
              </div>
            </header>

            {statusError && (
              <div role="alert" className="px-4 py-2 bg-pane border-b border-line flex items-center justify-between gap-3 text-xs text-danger-text">
                <span>{statusError}</span>
                <button type="button" onClick={() => setStatusError(null)} className="text-pg-text-2 hover:text-pg-text underline">
                  Dismiss
                </button>
              </div>
            )}

            <div
              className="flex-1 relative flex items-center justify-center overflow-hidden"
              style={{
                backgroundColor:
                  viewerSurround === 'mid' ? '#4D4D4D' : viewerSurround === '50' ? '#808080' : 'var(--pg-viewer)',
              }}
            >
              {RenderWorkspace()}
              {isLensOpen && currentItem?.mediaType === 'image' && (
                <AILens imageUrl={developPreviewUrl || currentItem.processedUrl || currentItem.originalUrl} isOpen={isLensOpen} onClose={() => setIsLensOpen(false)} />
              )}
            </div>

            <PromptEditBar
              isOpen={isPromptBarOpen}
              recipe={currentRecipe}
              onApply={(next) => {
                updateCurrentRecipe(next, true);
                setSidebarMode('develop');
              }}
              onClose={() => setIsPromptBarOpen(false)}
            />

            <HelpCorner isOpen={isHelpOpen} onClose={() => setIsHelpOpen(false)} />
          </main>

          <CheckpointPanel
            checkpoints={currentItem?.checkpoints || []}
            currentUrl={currentItem?.processedUrl || null}
            onRestore={(item) => setItems(prev => prev.map(p => p.id === currentItem?.id ? {
              ...p,
              processedUrl: item.url,
              activeVariantId: findVariantIdForCheckpoint(p.variants, item.id, item.url),
            } : p))}
            onRemove={(id) => setItems(prev => prev.map(p => {
              if (p.id !== currentItem?.id) return p;
              const remaining = p.checkpoints.filter(c => c.id !== id);
              const removedActive = p.activeVariantId === id;
              const fallback = remaining[remaining.length - 1] || null;
              return {
                ...p,
                checkpoints: remaining,
                processedUrl: removedActive ? (fallback ? fallback.url : null) : p.processedUrl,
                activeVariantId: removedActive
                  ? findVariantIdForCheckpoint(p.variants, fallback?.id ?? null, fallback?.url ?? null)
                  : p.activeVariantId,
              };
            }))}
            onReset={() => setItems(prev => prev.map(p => p.id === currentItem?.id ? {
              ...p,
              processedUrl: null,
              activeVariantId: 'v0-original',
            } : p))}
          />
        </div>
      )}

      {viewState !== 'landing' && (
        <GalleryStrip
          items={items}
          selectedIds={selectedIds}
          onSelect={handleSelect}
          onAddImage={() => handleAddFile('image')}
          onAddVideo={() => handleAddFile('video')}
          onAddFolder={handleAddFolder}
          onRemove={(id) => {
            const removed = items.find((i) => i.id === id);
            if (removed) {
              previewBytesCacheRef.current.delete(removed.originalUrl);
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
            setItems(prev => prev.filter(i => i.id !== id));
          }}
        />
      )}

      {isAuthModalOpen && (
        <AuthModal
          isOpen={isAuthModalOpen}
          onClose={() => setIsAuthModalOpen(false)}
          onSuccess={(u) => { setUser(u); setIsAuthModalOpen(false); setViewState('app'); }}
        />
      )}

      {isReviewOpen && <ReviewModal isOpen={isReviewOpen} onClose={() => setIsReviewOpen(false)} items={items} onDownloadAll={() => { }} />}

      <ExportRecipesModal
        isOpen={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        sourceUrl={activeBaseUrlForDevelop}
        sourceFilename={currentItem ? `photo_${currentItem.id.slice(0, 6)}.${currentItem.fileExtension || 'jpg'}` : 'photo.jpg'}
        variantLabel={currentItem?.variants?.find((v) => v.id === currentItem.activeVariantId)?.label || 'V1'}
        recipe={currentRecipe}
        getFullResBytes={
          currentItem &&
          isTauriRuntime() &&
          (!currentItem.activeVariantId || currentItem.activeVariantId === 'v0-original') &&
          (currentItem.isRaw || NATIVE_PREVIEW_EXTENSIONS.includes(currentItem.fileExtension || ''))
            ? async () => {
                const file = await getRawFileForItem(currentItem);
                return {
                  bytes: new Uint8Array(await file.arrayBuffer()),
                  fileExtension: currentItem.fileExtension,
                };
              }
            : undefined
        }
      />

      {isCreationOpen && <CreationModal isOpen={isCreationOpen} onClose={() => setIsCreationOpen(false)} onCreate={() => { }} isProcessing={isProcessing} imageCount={selectedIds.length} />}
    </div>
  );
};

export default App;
