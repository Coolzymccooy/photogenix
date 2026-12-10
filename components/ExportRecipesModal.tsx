import React, { useEffect, useState } from 'react';
import type { EditRecipe } from '../services/generated/EditRecipe';
import { formatExportFilename, type ExportRecipeConfig } from '../services/developPresets';
import type { ExportRecipesState } from '../hooks/useExportRecipes';
import { watermarkBytes, watermarkProblem, type WatermarkKind } from '../services/export/watermark';
import { exportImageUnified } from '../services/engineClient';
import { injectXmpIntoJpeg, sidecarNameFor } from '../services/catalog/xmp';
import { saveFiles } from '../services/saveFile';
import { Button } from './ui/Button';
import { X, Download } from 'lucide-react';

interface ExportRecipesModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceUrl: string | null;
  sourceFilename: string;
  variantLabel: string;
  exportRecipes: ExportRecipesState;
  recipe: EditRecipe;
  getFullResBytes?: () => Promise<{ bytes: Uint8Array; fileExtension?: string } | null>;
  /** XMP packet with the photo's metadata (Export › Metadata), embedded into JPEGs when set. */
  xmpPacket?: string;
  /** Also save an .xmp sidecar next to each export. */
  writeSidecar?: boolean;
  /** Embed the packet into exported JPEGs. */
  embedXmp?: boolean;
}

export const ExportRecipesModal: React.FC<ExportRecipesModalProps> = ({
  isOpen,
  onClose,
  sourceUrl,
  sourceFilename,
  variantLabel,
  exportRecipes,
  recipe,
  getFullResBytes,
  xmpPacket,
  writeSidecar = false,
  embedXmp = false,
}) => {
  const [jobName, setJobName] = useState('PhotoGenix_Shoot');
  const [isExporting, setIsExporting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  useEffect(() => {
    setStatusMessage(null);
  }, [isOpen, sourceUrl]);

  if (!isOpen) return null;

  const { recipes, active, setActive: setActiveId } = exportRecipes;
  const enabledRecipes = recipes.filter((r) => r.enabled);

  const updateActive = (patch: Partial<ExportRecipeConfig>) => {
    exportRecipes.update(active.id, patch);
  };

  const handleRunExport = async () => {
    if (!sourceUrl || enabledRecipes.length === 0 || isExporting) return;
    setIsExporting(true);
    setStatusMessage(null);
    try {
      // Every watermark is made before anything is saved, so a missing logo never leaves a half-finished export.
      const marks = new Map<string, Uint8Array | undefined>();
      for (const rec of enabledRecipes) {
        marks.set(rec.id, await watermarkBytes(rec.watermark));
      }

      let imageBytes: Uint8Array | null = null;
      let fileExtension: string | undefined;
      if (getFullResBytes) {
        const fullRes = await getFullResBytes();
        if (fullRes) {
          imageBytes = fullRes.bytes;
          fileExtension = fullRes.fileExtension;
        }
      }
      if (!imageBytes) {
        const resp = await fetch(sourceUrl);
        if (!resp.ok) {
          throw new Error('Could not read the source photo for export.');
        }
        imageBytes = new Uint8Array(await resp.arrayBuffer());
      }

      for (let i = 0; i < enabledRecipes.length; i += 1) {
        const rec = enabledRecipes[i];
        const exported = await exportImageUnified(
          imageBytes,
          recipe,
          rec.format,
          rec.quality,
          fileExtension,
          marks.get(rec.id)
        );
        const mime = rec.format === 'tiff16' ? 'image/tiff' : 'image/jpeg';
        const withMeta = embedXmp && xmpPacket && rec.format !== 'tiff16' ? injectXmpIntoJpeg(exported, xmpPacket) : exported;
        const name = formatExportFilename(
          rec.namingPattern,
          { job: jobName, filename: sourceFilename, variant: variantLabel, seq: i + 1 },
          rec.format
        );
        const files = [{ name, blob: new Blob([withMeta as Uint8Array<ArrayBuffer>], { type: mime }) }];
        if (writeSidecar && xmpPacket) files.push({ name: sidecarNameFor(name), blob: new Blob([xmpPacket], { type: 'application/rdf+xml' }) });
        const saved = await saveFiles(files, name.replace(/\.[^.]+$/, '.zip'));
        if (!saved) {
          setStatusMessage('Export cancelled');
          return;
        }
      }

      setStatusMessage(`Exported ${enabledRecipes.length} file${enabledRecipes.length === 1 ? '' : 's'}`);
    } catch (err) {
      const rawMsg = err instanceof Error ? err.message : '';
      if (rawMsg.includes('WASM_ENGINE_ERROR')) {
        setStatusMessage(
          'Could not decode this file in the browser engine. Develop RAW files first or export from the desktop app.'
        );
      } else {
        setStatusMessage(rawMsg || 'Export failed.');
      }
    } finally {
      setIsExporting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-ground/80 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="export-recipes-title"
    >
      <div className="w-full max-w-[780px] bg-pane border border-line-strong rounded-md overflow-hidden flex flex-col">
        <div className="px-4 py-3 border-b border-line flex items-center justify-between">
          <h2 id="export-recipes-title" className="text-base font-semibold text-pg-text">
            Export recipes
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close export dialog"
            className="w-7 h-7 flex items-center justify-center rounded-sm text-pg-text-2 hover:bg-elevated hover:text-pg-text"
          >
            <X size={15} />
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] min-h-[320px]">
          <div className="p-3 border-b md:border-b-0 md:border-r border-line space-y-2">
            <div className="flex items-center justify-between text-xs text-pg-text-2">
              <span className="font-semibold">Recipes</span>
              <span className="font-mono text-[11px] text-pg-text-3">{enabledRecipes.length} active</span>
            </div>
            {recipes.map((r) => (
              <div
                key={r.id}
                className={`p-2 rounded-sm border flex items-center justify-between gap-2 ${
                  r.id === active.id
                    ? 'bg-accent-tint border-accent-line'
                    : 'bg-sunken border-line hover:bg-elevated'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0 flex-1">
                  <input
                    type="checkbox"
                    aria-label={`Enable ${r.name}`}
                    checked={r.enabled}
                    onChange={(e) => exportRecipes.update(r.id, { enabled: e.target.checked })}
                    className="accent-accent shrink-0"
                  />
                  <button
                    type="button"
                    onClick={() => setActiveId(r.id)}
                    aria-pressed={r.id === active.id}
                    className="text-left text-xs text-pg-text truncate flex-1 hover:text-accent-line"
                  >
                    {r.name}
                  </button>
                </div>
                <span className="text-[11px] font-mono px-1.5 py-0.5 rounded-sm bg-ground border border-line text-pg-text-2 shrink-0">
                  {r.format === 'tiff16' ? 'TIFF' : 'JPEG'}
                </span>
              </div>
            ))}
          </div>

          <div className="p-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="exp-format" className="text-[11px] font-medium text-pg-text-2 block">
                  Format
                </label>
                <select
                  id="exp-format"
                  value={active.format}
                  onChange={(e) => updateActive({ format: e.target.value as 'jpeg' | 'tiff16' })}
                  className="w-full h-8 px-2 bg-sunken border border-line-strong rounded-sm text-xs text-pg-text"
                >
                  <option value="jpeg">JPEG (8-bit sRGB)</option>
                  <option value="tiff16">TIFF (16-bit full-res)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="exp-quality" className="text-[11px] font-medium text-pg-text-2 block">
                  Quality
                </label>
                <input
                  id="exp-quality"
                  type="number"
                  min={1}
                  max={100}
                  disabled={active.format === 'tiff16'}
                  value={active.quality}
                  onChange={(e) => updateActive({ quality: Number(e.target.value) })}
                  className="w-full h-8 px-2 bg-sunken border border-line-strong rounded-sm text-xs font-mono text-pg-text disabled:opacity-50"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="exp-job" className="text-[11px] font-medium text-pg-text-2 block">
                  Job name
                </label>
                <input
                  id="exp-job"
                  type="text"
                  value={jobName}
                  onChange={(e) => setJobName(e.target.value)}
                  className="w-full h-8 px-2 bg-sunken border border-line-strong rounded-sm text-xs text-pg-text"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="exp-tokens" className="text-[11px] font-medium text-pg-text-2 block">
                  Naming tokens
                </label>
                <input
                  id="exp-tokens"
                  type="text"
                  value={active.namingPattern}
                  onChange={(e) => updateActive({ namingPattern: e.target.value })}
                  className="w-full h-8 px-2 bg-sunken border border-line-strong rounded-sm text-xs font-mono text-pg-text"
                />
              </div>
            </div>

            <div className="px-2.5 py-1.5 bg-ground border border-line rounded-sm text-[11px] font-mono text-pg-text-2">
              Preview:{' '}
              {formatExportFilename(
                active.namingPattern,
                { job: jobName, filename: sourceFilename, variant: variantLabel, seq: 1 },
                active.format
              )}
            </div>

            <div className="flex items-center justify-between gap-3">
              <label htmlFor="exp-watermark" className="text-[11px] font-medium text-pg-text-2">
                Watermark
              </label>
              <select
                id="exp-watermark"
                value={active.watermark.kind}
                onChange={(e) => updateActive({ watermark: { ...active.watermark, kind: e.target.value as WatermarkKind } })}
                className="h-8 px-2 bg-sunken border border-line-strong rounded-sm text-xs text-pg-text"
              >
                <option value="off">Off</option>
                <option value="text" disabled={watermarkProblem({ ...active.watermark, kind: 'text' }) !== null}>Text</option>
                <option value="image" disabled={watermarkProblem({ ...active.watermark, kind: 'image' }) !== null}>Image</option>
              </select>
            </div>

            <label className="flex items-center justify-between p-2.5 bg-sunken border border-line rounded-sm opacity-75 text-xs">
              <span className="flex items-center gap-2 text-pg-text-2">
                <input
                  type="checkbox"
                  checked={false}
                  disabled
                  onChange={() => {}}
                  className="accent-accent"
                />
                <span title="C2PA signing arrives in Release 6">Content credentials</span>
              </span>
              <span className="text-[11px] text-pg-text-3">
                Unavailable
              </span>
            </label>

            {statusMessage && (
              <div className="text-xs text-accent-line" role="status">
                {statusMessage}
              </div>
            )}
          </div>
        </div>

        <div className="px-4 py-3 bg-ground border-t border-line flex items-center justify-between">
          <span className="text-[11px] font-mono text-pg-text-3">
            Full resolution
          </span>
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" onClick={onClose}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              icon={<Download size={13} />}
              isLoading={isExporting}
              disabled={!sourceUrl || enabledRecipes.length === 0}
              onClick={handleRunExport}
            >
              Export {enabledRecipes.length} {enabledRecipes.length === 1 ? 'recipe' : 'recipes'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
};
