import React, { useState } from 'react';
import { ProjectItem } from '../types';
import { Button } from './ui/Button';
import { exportImageUnified } from '../services/engineClient';
import { createDefaultRecipe } from '../services/variantManager';
import { Download, Check, ArrowLeft, Grid3X3, Share2, Loader2, Package } from 'lucide-react';
import JSZip from 'jszip';

interface ReviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  items: ProjectItem[];
  onDownloadAll: () => void;
}

export const ReviewModal: React.FC<ReviewModalProps> = ({
  isOpen,
  onClose,
  items,
}) => {
  const [sharingId, setSharingId] = useState<string | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [copySuccessId, setCopySuccessId] = useState<string | null>(null);
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  if (!isOpen) return null;

  const renderItemJpegBlob = async (item: ProjectItem): Promise<Blob | null> => {
    const url = item.processedUrl || item.originalUrl;
    if (!url) return null;
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const bytes = new Uint8Array(await resp.arrayBuffer());
    const recipe = item.recipe || createDefaultRecipe();
    try {
      const jpgBytes = await exportImageUnified(bytes, recipe, 'jpeg', 92, item.fileExtension);
      return new Blob([jpgBytes], { type: 'image/jpeg' });
    } catch {
      return new Blob([bytes], { type: 'image/jpeg' });
    }
  };

  const handleSingleDownload = async (item: ProjectItem, index: number) => {
    if (downloadingId) return;
    setDownloadingId(item.id);
    setStatusMessage(null);
    try {
      const blob = await renderItemJpegBlob(item);
      if (!blob) throw new Error('Photo source is not ready yet.');
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `photogenix_${String(index + 1).padStart(3, '0')}_${item.id.slice(0, 6)}.jpg`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 5000);
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : 'Download failed.');
    } finally {
      setDownloadingId(null);
    }
  };

  const handleShare = async (item: ProjectItem) => {
    const urlToShare = item.processedUrl || item.originalUrl;
    if (!urlToShare) return;
    setSharingId(item.id);
    try {
      const blob = await renderItemJpegBlob(item);
      if (!blob) return;
      const file = new File([blob], `photogenix-${item.id.slice(-4)}.jpg`, { type: 'image/jpeg' });
      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ title: 'PhotoGenix photo', files: [file] });
      } else {
        await navigator.clipboard.writeText(urlToShare);
        setCopySuccessId(item.id);
        setTimeout(() => setCopySuccessId(null), 2000);
      }
    } catch (err) {
      console.error('Share failed:', err);
    } finally {
      setSharingId(null);
    }
  };

  const handleBatchExport = async () => {
    if (isExporting || items.length === 0) return;
    setIsExporting(true);
    setExportProgress(0);
    setStatusMessage(null);

    try {
      const zip = new JSZip();
      const folder = zip.folder('photogenix-export');
      let exportedCount = 0;

      for (let i = 0; i < items.length; i += 1) {
        const item = items[i];
        try {
          const blob = await renderItemJpegBlob(item);
          if (blob) {
            const name = `${String(i + 1).padStart(3, '0')}_${item.id.slice(0, 6)}.jpg`;
            folder!.file(name, blob);
            exportedCount += 1;
          }
        } catch (e) {
          console.warn(`Skip export for ${item.id}:`, e);
        }
        setExportProgress(Math.round(((i + 1) / items.length) * 85));
      }

      const content = await zip.generateAsync({ type: 'blob' }, (meta) => {
        setExportProgress(85 + Math.round(meta.percent * 0.15));
      });

      const zipUrl = URL.createObjectURL(content);
      const a = document.createElement('a');
      a.href = zipUrl;
      a.download = `photogenix-export-${new Date().toISOString().slice(0, 10)}.zip`;
      a.click();
      window.setTimeout(() => URL.revokeObjectURL(zipUrl), 5000);
      setStatusMessage(`Exported ${exportedCount} developed photo${exportedCount === 1 ? '' : 's'} to ZIP.`);
    } catch (e) {
      console.error('Export failed:', e);
      setStatusMessage('Batch ZIP export failed.');
    } finally {
      setIsExporting(false);
      setExportProgress(0);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[60] bg-ground flex flex-col"
      role="dialog"
      aria-modal="true"
      aria-label="Review session"
    >
      <div className="h-12 border-b border-line flex items-center justify-between px-4 bg-pane shrink-0">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to studio"
            className="w-8 h-8 flex items-center justify-center hover:bg-elevated rounded-sm text-pg-text-2 hover:text-pg-text transition-colors"
          >
            <ArrowLeft size={16} />
          </button>
          <h2 className="text-sm font-semibold text-pg-text flex items-center gap-2">
            <Grid3X3 className="text-accent-line" size={16} />
            <span>Review session ({items.length})</span>
          </h2>
          {statusMessage && (
            <span className="text-xs text-accent-line" role="status">
              {statusMessage}
            </span>
          )}
        </div>
        <Button
          variant="primary"
          size="sm"
          onClick={handleBatchExport}
          isLoading={isExporting}
          disabled={items.length === 0}
          icon={<Package size={14} />}
        >
          {isExporting ? `Exporting ${exportProgress}%` : `Export all (${items.length})`}
        </Button>
      </div>

      <div className="flex-1 overflow-y-auto p-6 bg-viewer">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4 max-w-7xl mx-auto">
          {items.map((item, idx) => (
            <div
              key={item.id}
              className="bg-pane border border-line rounded-sm overflow-hidden flex flex-col"
            >
              <div className="relative aspect-[4/5] bg-ground">
                {item.processedUrl || item.originalUrl ? (
                  <img
                    src={item.processedUrl || item.originalUrl}
                    className="w-full h-full object-cover"
                    alt={`Photo ${idx + 1}`}
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-xs text-pg-text-3">
                    Decoding…
                  </div>
                )}
                {item.isRaw && (
                  <span className="absolute top-2 left-2 px-1.5 py-0.5 rounded-sm bg-ground/90 border border-line text-[11px] font-mono text-pg-text">
                    {item.fileExtension?.toUpperCase() || 'RAW'}
                  </span>
                )}
              </div>
              <div className="px-3 py-2 border-t border-line flex items-center justify-between">
                <span className="text-[11px] font-mono text-pg-text-2 truncate">
                  {item.lastTool || 'Developed'}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    aria-label={`Share photo ${idx + 1}`}
                    onClick={() => handleShare(item)}
                    className="w-7 h-7 flex items-center justify-center text-pg-text-2 hover:text-pg-text bg-sunken hover:bg-elevated rounded-sm border border-line"
                  >
                    {sharingId === item.id ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : copySuccessId === item.id ? (
                      <Check size={12} className="text-ok" />
                    ) : (
                      <Share2 size={12} />
                    )}
                  </button>
                  <button
                    type="button"
                    aria-label={`Download developed photo ${idx + 1}`}
                    onClick={() => handleSingleDownload(item, idx)}
                    disabled={downloadingId === item.id}
                    className="w-7 h-7 flex items-center justify-center text-pg-text-2 hover:text-pg-text bg-sunken hover:bg-elevated rounded-sm border border-line"
                  >
                    {downloadingId === item.id ? (
                      <Loader2 size={12} className="animate-spin" />
                    ) : (
                      <Download size={12} />
                    )}
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
