import React from 'react';
import { HistoryItem } from '../types';
import { RotateCcw, Trash2, CheckCircle2, Layers } from 'lucide-react';

interface CheckpointPanelProps {
  checkpoints: HistoryItem[];
  currentUrl: string | null;
  onRestore: (item: HistoryItem) => void;
  onRemove: (id: string) => void;
  onReset: () => void;
}

export const CheckpointPanel: React.FC<CheckpointPanelProps> = ({
  checkpoints,
  currentUrl,
  onRestore,
  onRemove,
  onReset,
}) => {
  return (
    <aside
      aria-label="History and variants"
      className="w-60 bg-pane border-l border-line flex flex-col shrink-0 overflow-hidden"
    >
      <div className="px-3 py-2.5 border-b border-line flex items-center justify-between">
        <h3 className="text-xs font-semibold text-pg-text flex items-center gap-1.5">
          <Layers size={13} className="text-accent-line" />
          <span>Variants</span>
        </h3>
        <span className="text-[11px] font-mono tabular-nums text-pg-text-3">
          {checkpoints.length + 1} total
        </span>
      </div>

      <div className="flex-1 overflow-y-auto p-2.5 space-y-2">
        <button
          type="button"
          onClick={onReset}
          className={`w-full p-2 rounded-sm border transition-colors text-left flex items-center gap-2.5 ${
            !currentUrl
              ? 'border-accent-line bg-accent-tint'
              : 'border-line bg-sunken hover:bg-elevated'
          }`}
        >
          <div className="w-9 h-9 bg-ground border border-line flex items-center justify-center rounded-sm shrink-0">
            <RotateCcw size={14} className="text-pg-text-2" />
          </div>
          <div className="min-w-0">
            <p className="text-xs font-medium text-pg-text truncate">Original</p>
            <p className="text-[11px] text-pg-text-3">Base photo + Develop</p>
          </div>
        </button>

        {checkpoints.length > 0 && <div className="h-px bg-line my-1" />}

        {[...checkpoints].reverse().map((item) => {
          const isActive = currentUrl === item.url;
          return (
            <div
              key={item.id}
              className={`group relative p-2 rounded-sm border transition-colors ${
                isActive
                  ? 'border-accent-line bg-accent-tint'
                  : 'border-line bg-sunken hover:bg-elevated'
              }`}
            >
              <button
                type="button"
                onClick={() => onRestore(item)}
                className="w-full flex items-center gap-2.5 text-left pr-10"
              >
                <div className="w-10 h-10 bg-ground border border-line rounded-sm overflow-hidden shrink-0">
                  <img
                    src={item.url}
                    alt={item.toolLabel}
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="flex-1 min-w-0">
                  <p className={`text-xs font-medium truncate ${isActive ? 'text-accent-line' : 'text-pg-text'}`}>
                    {item.toolLabel}
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-pg-text-3 mt-0.5">
                    {new Date(item.timestamp).toLocaleTimeString([], {
                      hour: '2-digit',
                      minute: '2-digit',
                    })}
                  </p>
                </div>
              </button>

              <div className="absolute top-2 right-2 flex gap-1 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition-opacity">
                <button
                  type="button"
                  onClick={() => onRestore(item)}
                  aria-label={`Restore ${item.toolLabel}`}
                  className="w-6 h-6 flex items-center justify-center bg-ground hover:bg-accent text-pg-text-2 hover:text-white rounded-sm border border-line"
                >
                  <CheckCircle2 size={12} />
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(item.id)}
                  aria-label={`Remove ${item.toolLabel}`}
                  className="w-6 h-6 flex items-center justify-center bg-ground hover:bg-danger text-pg-text-2 hover:text-white rounded-sm border border-line"
                >
                  <Trash2 size={12} />
                </button>
              </div>
            </div>
          );
        })}

        {checkpoints.length === 0 && (
          <div className="py-8 px-2 text-center space-y-1">
            <p className="text-xs text-pg-text-2">No AI variants yet</p>
            <p className="text-[11px] text-pg-text-3 leading-relaxed">
              Develop sliders apply live to the active variant. AI tool runs save here as branches.
            </p>
          </div>
        )}
      </div>

      <div className="px-3 py-2.5 bg-ground border-t border-line text-[11px] text-pg-text-3 leading-relaxed">
        Non-destructive recipes save automatically on every edit.
      </div>
    </aside>
  );
};
