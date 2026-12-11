/** Main toolbar (spec §3, §6): commands left, cursor tools centre, view toggles right. */
import React from 'react';
import {
  CircleUser,
  AlertTriangle,
  Brush,
  Crop,
  Download,
  Eraser,
  Grid3x3,
  Hand,
  HelpCircle,
  Import,
  LayoutGrid,
  MessageSquarePlus,
  Pipette,
  Redo2,
  RotateCcw,
  Ruler,
  Spline,
  Stamp,
  Sun,
  Sparkles,
  SquareDashed,
  Undo2,
  Bandage,
  Circle,
  ZoomIn,
  Gauge,
} from 'lucide-react';
import type { CursorToolId } from './cursorTools';
import { CURSOR_TOOLS } from './cursorTools';
import { IconButton } from './controls';

const CURSOR_ICONS: Record<CursorToolId, React.ComponentType<{ size?: number }>> = {
  pan: Hand,
  zoom: ZoomIn,
  crop: Crop,
  straighten: Ruler,
  keystone: SquareDashed,
  brush: Brush,
  eraser: Eraser,
  linear: Spline,
  radial: Circle,
  heal: Bandage,
  clone: Stamp,
  wb: Pipette,
  colour: Sun,
  annotate: MessageSquarePlus,
};

interface CmdProps {
  label: string;
  shortcut?: string;
  disabled?: boolean;
  active?: boolean;
  onClick: () => void;
  children: React.ReactNode;
}

const Cmd: React.FC<CmdProps> = ({ label, shortcut, disabled, active, onClick, children }) => (
  <button
    type="button"
    className={`pg-toolbar-cmd ${active ? 'is-active' : ''}`}
    title={shortcut ? `${label} (${shortcut})` : label}
    aria-pressed={active}
    disabled={disabled}
    onClick={onClick}
  >
    {children}
    <span>{label}</span>
  </button>
);

export interface ToolbarProps {
  cursorTool: CursorToolId;
  onCursorTool: (id: CursorToolId) => void;
  canUndo: boolean;
  canRedo: boolean;
  hasPhoto: boolean;
  showGrid: boolean;
  showClipping: boolean;
  promptOpen: boolean;
  onImport: () => void;
  onExport: () => void;
  onCull: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onReset: () => void;
  onToggleGrid: () => void;
  onToggleClipping: () => void;
  onTogglePrompt: () => void;
  onSurfaces: () => void;
  onHelp: () => void;
  /** Signed in: shows the account. Signed out: opens sign-in (needed for AI on the website). */
  signedIn: boolean;
  onAccount: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = (p) => (
  <header className="pg-toolbar" aria-label="Toolbar">
    <div className="pg-toolbar-group">
      <Cmd label="Import" shortcut="⌘O" onClick={p.onImport}>
        <Import size={16} />
      </Cmd>
      <Cmd label="Export" shortcut="⌘E" onClick={p.onExport} disabled={!p.hasPhoto}>
        <Download size={16} />
      </Cmd>
      <Cmd label="Cull" shortcut="⌘L" onClick={p.onCull} disabled={!p.hasPhoto}>
        <LayoutGrid size={16} />
      </Cmd>
      <span className="pg-toolbar-sep" />
      <Cmd label="Undo" shortcut="⌘Z" onClick={p.onUndo} disabled={!p.canUndo}>
        <Undo2 size={16} />
      </Cmd>
      <Cmd label="Redo" shortcut="⇧⌘Z" onClick={p.onRedo} disabled={!p.canRedo}>
        <Redo2 size={16} />
      </Cmd>
      <Cmd label="Reset" shortcut="⌘R" onClick={p.onReset} disabled={!p.hasPhoto}>
        <RotateCcw size={16} />
      </Cmd>
    </div>
    <span className="pg-toolbar-spacer" />
    <div className="pg-cursor-tools" role="toolbar" aria-label="Cursor tools">
      {CURSOR_TOOLS.map((t) => {
        const Icon = CURSOR_ICONS[t.id];
        const planned = t.release !== undefined;
        return (
          <IconButton
            key={t.id}
            label={planned ? `${t.label}: planned, Release ${t.release}` : t.label}
            shortcut={t.key.toUpperCase()}
            active={p.cursorTool === t.id}
            disabled={planned}
            onClick={() => p.onCursorTool(t.id)}
            data-cursor-tool={t.id}
          >
            <Icon size={15} />
          </IconButton>
        );
      })}
    </div>
    <span className="pg-toolbar-spacer" />
    <div className="pg-toolbar-group">
      <Cmd label="Grid" shortcut="⌘G" active={p.showGrid} onClick={p.onToggleGrid}>
        <Grid3x3 size={16} />
      </Cmd>
      <Cmd label="Clipping" shortcut="⌘⇧E" active={p.showClipping} onClick={p.onToggleClipping}>
        <AlertTriangle size={16} />
      </Cmd>
      <Cmd label="Prompt" shortcut="⌘K" active={p.promptOpen} onClick={p.onTogglePrompt} disabled={!p.hasPhoto}>
        <Sparkles size={16} />
      </Cmd>
      <span className="pg-toolbar-sep" />
      <Cmd label="Surfaces" onClick={p.onSurfaces}>
        <Gauge size={16} />
      </Cmd>
      <Cmd label="Help" shortcut="?" onClick={p.onHelp}>
        <HelpCircle size={16} />
      </Cmd>
      <Cmd label={p.signedIn ? 'Account' : 'Sign in'} active={p.signedIn} onClick={p.onAccount}>
        <CircleUser size={16} />
      </Cmd>
    </div>
  </header>
);
