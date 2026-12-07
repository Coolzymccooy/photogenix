import React from "react";
import { ProjectItem } from "../types";
import {
  FolderInput,
  Image as ImageIcon,
  Plus,
  Video,
  X,
  Binary,
  Upload,
  Check,
} from "lucide-react";

interface GalleryStripProps {
  items: ProjectItem[];
  selectedIds: string[];
  onSelect: (id: string, isMulti: boolean) => void;
  onAddImage: () => void;
  onAddVideo: () => void;
  onAddFolder: () => void;
  onRemove: (id: string) => void;
}

export const GalleryStrip: React.FC<GalleryStripProps> = ({
  items,
  selectedIds,
  onSelect,
  onAddImage,
  onAddVideo,
  onAddFolder,
  onRemove,
}) => {
  return (
    <div className="w-full shrink-0 border-t border-line bg-pane px-4 py-2.5 relative z-40">
      <div className="flex items-center gap-2.5 overflow-x-auto no-scrollbar">
        <div className="flex items-center gap-2 mr-1">
          <button
            type="button"
            onClick={onAddFolder}
            className="h-14 px-3 rounded-sm border border-line bg-sunken hover:bg-elevated transition-colors flex flex-col items-center justify-center gap-1 text-pg-text-2 hover:text-pg-text"
            aria-label="Add folder"
          >
            <FolderInput size={16} />
            <span className="text-[11px] font-medium">Folder</span>
          </button>

          <button
            type="button"
            onClick={onAddImage}
            className="h-14 px-3 rounded-sm border border-line bg-sunken hover:bg-elevated transition-colors flex flex-col items-center justify-center gap-1 text-pg-text-2 hover:text-pg-text"
            aria-label="Add photos"
          >
            <ImageIcon size={16} />
            <span className="text-[11px] font-medium">Photos</span>
          </button>

          <button
            type="button"
            disabled
            title="Video support is coming soon"
            aria-label="Add video — coming soon"
            className="h-14 px-3 rounded-sm border border-line bg-sunken opacity-50 cursor-not-allowed flex flex-col items-center justify-center gap-1 text-pg-text-3"
          >
            <Video size={16} />
            <span className="text-[11px] font-medium">Video soon</span>
          </button>
        </div>

        <div className="w-px h-12 bg-line mx-1" />

        {/* Gallery items */}
        {items.map((item) => {
          const displayUrl = (item as any).processedUrl || (item as any).originalUrl || "";
          const isSelected = selectedIds.includes(item.id);
          const isVideo = (item as any).mediaType === "video";
          const isRaw = Boolean((item as any).isRaw);
          const status = String((item as any).status || "idle");
          const isDeveloping = status === "developing";
          const isProcessing = status === "processing";

          return (
            <div key={item.id} className="relative group shrink-0">
              <button
                onClick={(e) => onSelect(item.id, (e as any).shiftKey || (e as any).metaKey || (e as any).ctrlKey)}
                className={[
                  "w-16 h-16 rounded-sm overflow-hidden border transition-colors relative",
                  isSelected ? "border-accent-line ring-1 ring-accent-line" : "border-line hover:border-line-strong",
                ].join(" ")}
                title={(item as any).name || (item as any).fileName || "asset"}
              >
                {displayUrl ? (
                  isVideo ? (
                    <div className="w-full h-full bg-black relative">
                      <video
                        src={displayUrl}
                        className="w-full h-full object-cover opacity-80"
                        muted
                        loop
                        playsInline
                      />
                      <div className="absolute top-1 right-1">
                        <Video size={10} className="text-white/70" />
                      </div>
                    </div>
                  ) : (
                    <img src={displayUrl} className="w-full h-full object-cover" alt="" />
                  )
                ) : (
                  <div className="w-full h-full flex items-center justify-center bg-sunken">
                    {isRaw ? <Binary size={18} className="text-pg-text-2" /> : <Upload size={18} className="text-pg-text-2" />}
                  </div>
                )}

                {isRaw && (
                  <div className="absolute bottom-1 left-1 px-1.5 py-0.5 rounded-sm bg-ground/90 border border-line">
                    <span className="text-[11px] font-mono font-medium text-pg-text">RAW</span>
                  </div>
                )}

                {(isProcessing || isDeveloping) && (
                  <div className="absolute inset-0 bg-ground/75 flex items-center justify-center z-10">
                    <span className="text-[11px] font-medium text-pg-text px-1.5 py-0.5 rounded-sm bg-pane border border-line">
                      {isDeveloping ? "RAW…" : "Working"}
                    </span>
                  </div>
                )}

                {status === "done" && (
                  <div className="absolute top-1 left-1">
                    <Check size={12} className="text-ok" />
                  </div>
                )}

                {status === "error" && (
                  <div className="absolute inset-0 bg-danger/40 flex items-center justify-center border border-danger-text z-10">
                    <X size={12} className="text-danger-text" />
                  </div>
                )}
              </button>

              <button
                type="button"
                aria-label="Remove photo"
                onClick={(e) => {
                  e.stopPropagation();
                  onRemove(item.id);
                }}
                className="absolute -top-1 -right-1 w-5 h-5 rounded-full bg-ground border border-line-strong text-pg-text-2 hover:text-pg-text flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity"
              >
                <X size={10} />
              </button>
            </div>
          );
        })}
      </div>

      {selectedIds.length > 1 && (
        <div className="absolute -top-9 left-4 bg-accent px-3 py-1 rounded-pill flex items-center gap-2">
          <span className="text-[11px] font-medium text-white tabular-nums">
            {selectedIds.length} photos selected
          </span>
        </div>
      )}
    </div>
  );
};
