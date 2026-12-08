import React from 'react';
import { ChevronRight, RotateCcw } from 'lucide-react';
import type { ToolDef } from './toolCatalog';
import { IconButton } from './controls';

interface ToolProps {
  def: ToolDef;
  open: boolean;
  onToggle: (id: string, soloOthers: boolean) => void;
  onReset?: () => void;
  children?: React.ReactNode;
}

/** Collapsible tool: 24 px header with only the icons the tool supports (spec §5). */
export const Tool: React.FC<ToolProps> = ({ def, open, onToggle, onReset, children }) => {
  const planned = def.kind === 'planned';
  const bodyId = `tool-body-${def.id}`;
  return (
    <section
      className={`pg-tool ${open && !planned ? 'is-open' : ''} ${planned ? 'is-planned' : ''}`}
      data-tool-id={def.id}
      data-tool-status={planned ? 'planned' : 'ready'}
    >
      <div className="pg-tool-header">
        <button
          type="button"
          className="pg-tool-toggle"
          aria-expanded={planned ? undefined : open}
          aria-controls={planned ? undefined : bodyId}
          aria-disabled={planned || undefined}
          title={planned ? `${def.label}: Release ${def.release}` : `${def.label} (Alt-click to close others)`}
          onClick={(e) => !planned && onToggle(def.id, e.altKey)}
        >
          <ChevronRight size={14} className="pg-chevron" aria-hidden="true" />
          <span className="truncate">{def.label}</span>
        </button>
        {planned ? (
          <span className="pg-tool-state">Planned</span>
        ) : (
          onReset && (
            <IconButton label={`Reset ${def.label}`} onClick={onReset}>
              <RotateCcw size={13} />
            </IconButton>
          )
        )}
      </div>
      {open && !planned && (
        <div className="pg-tool-body" id={bodyId}>
          {children}
        </div>
      )}
    </section>
  );
};
