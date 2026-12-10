import React from 'react';
import { X, HelpCircle } from 'lucide-react';

interface HelpCornerProps {
  isOpen: boolean;
  onClose: () => void;
}

export const HelpCorner: React.FC<HelpCornerProps> = ({ isOpen, onClose }) => {
  if (!isOpen) return null;

  return (
    <aside
      aria-label="Studio shortcuts and help"
      className="fixed right-4 top-14 w-80 bg-pane border border-line-strong rounded-md z-[110] p-4 space-y-3 text-xs text-pg-text"
    >
      <div className="flex items-center justify-between border-b border-line pb-2">
        <span className="font-semibold flex items-center gap-1.5">
          <HelpCircle size={14} className="text-accent-line" />
          <span>Studio guide</span>
        </span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close help panel"
          className="w-6 h-6 flex items-center justify-center rounded-sm text-pg-text-2 hover:bg-elevated hover:text-pg-text"
        >
          <X size={14} />
        </button>
      </div>

      <div className="space-y-1.5 text-pg-text-2">
        <div className="flex justify-between"><span>Import photos</span><span className="font-mono text-[11px] text-pg-text">Cmd/Ctrl+O</span></div>
        <div className="flex justify-between"><span>Prompt edit bar</span><span className="font-mono text-[11px] text-pg-text">Cmd/Ctrl+K</span></div>
        <div className="flex justify-between"><span>Export recipes</span><span className="font-mono text-[11px] text-pg-text">Cmd/Ctrl+E</span></div>
        <div className="flex justify-between"><span>Undo / Redo</span><span className="font-mono text-[11px] text-pg-text">Cmd/Ctrl+Z</span></div>
      </div>

      <div className="pt-2 border-t border-line text-[11px] text-pg-text-3 space-y-1">
        <p>Develop sliders run locally on the 16-bit linear Rust/WASM engine (0 credits).</p>
        <p>Generative AI tools save outputs as new non-destructive variants.</p>
      </div>
    </aside>
  );
};
