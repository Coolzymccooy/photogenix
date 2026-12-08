/** Generate tab body: the existing local and cloud generative tools as dense 24 px rows (spec §5–6). */
import React, { useState } from 'react';
import type { ToolConfig, ToolType } from '../../types';
import { STUDIO_TOOLS, TOOL_CATEGORIES } from '../../services/generativeTools';

interface GenerateBodyProps {
  activeTool: ToolType;
  onSelectTool: (id: ToolType) => void;
  isProcessing: boolean;
  selectedCount: number;
  healRadius: number;
  onHealRadius: (v: number) => void;
  onProcess: (instruction: string, label: string, isBatch: boolean, extra?: Record<string, unknown>) => void;
}

function where(t: ToolConfig): string {
  if (t.isCoordinateBased) return 'Click';
  if (t.isMultiImage) return 'Multi';
  return t.description === 'Local' ? 'Local' : 'Cloud';
}

export const GenerateBody: React.FC<GenerateBodyProps> = (p) => {
  const [input, setInput] = useState('');
  const [preset, setPreset] = useState('');
  const categories = TOOL_CATEGORIES.filter((c) => (STUDIO_TOOLS[c.id] ?? []).length > 0);
  const current = Object.values(STUDIO_TOOLS)
    .flat()
    .find((t) => t.id === p.activeTool);

  const apply = (t: ToolConfig) =>
    p.onProcess(`${t.promptPrefix ?? ''}${preset ? ` : ${preset}` : ''}${input ? ` : ${input}` : ''}`, t.label, p.selectedCount > 1, {
      aspectRatio: preset,
      preset,
      watermarkText: input,
    });

  const options = (t: ToolConfig) => (
    <div className="pl-4 pb-1 space-y-1" data-testid="generate-options">
      {t.hasRange && (
        <div className="pg-row">
          <label htmlFor="gen-range" className="pg-row-label">
            {t.rangeLabel ?? 'Radius'}
          </label>
          <input id="gen-range" type="range" min={5} max={60} value={p.healRadius} onChange={(e) => p.onHealRadius(Number(e.target.value))} className="flex-1 accent-accent" />
          <span className="pg-caption tabular-nums w-10 text-right">{p.healRadius} px</span>
        </div>
      )}
      {t.presets && (
        <div className="flex flex-wrap gap-1">
          {t.presets.map((pr) => (
            <button key={pr} type="button" aria-pressed={preset === pr} className={`pg-chip-btn ${preset === pr ? 'is-active' : ''}`} onClick={() => setPreset(pr)}>
              {pr}
            </button>
          ))}
        </div>
      )}
      {t.requiresInput && (
        <input
          type="text"
          aria-label={t.inputPlaceholder ?? 'Instruction'}
          placeholder={t.inputPlaceholder}
          className="pg-select w-full"
          value={input}
          onChange={(e) => setInput(e.target.value)}
        />
      )}
      {!t.isCoordinateBased && (
        <button
          type="button"
          className="pg-chip-btn is-primary w-full"
          disabled={p.isProcessing || (Boolean(t.requiresInput) && !input.trim()) || (Boolean(t.presets) && !preset)}
          onClick={() => apply(t)}
          title={t.description === 'Local' ? 'Runs on this computer' : 'Uses cloud AI credits; result saved as a new variant'}
        >
          {p.isProcessing ? 'Working' : p.selectedCount > 1 ? `Apply to ${p.selectedCount}` : 'Apply'}
        </button>
      )}
    </div>
  );

  return (
    <div>
      {categories.map((c) => (
        <div key={c.id}>
          <div className="pg-caption text-pg-text-3 h-6 flex items-center">{c.label}</div>
          {(STUDIO_TOOLS[c.id] ?? []).map((t) => {
            const active = t.id === p.activeTool;
            return (
              <div key={t.id}>
                <button
                  type="button"
                  aria-pressed={active}
                  className={`w-full h-6 flex items-center justify-between px-1 rounded-sm text-left ${active ? 'bg-accent-tint text-pg-text' : 'text-pg-text-2 hover:bg-elevated hover:text-pg-text'}`}
                  onClick={() => {
                    p.onSelectTool(t.id);
                    setInput('');
                    setPreset('');
                  }}
                  title={t.description}
                >
                  <span className="pg-caption truncate">{t.label}</span>
                  <span className="pg-caption text-pg-text-3">{where(t)}</span>
                </button>
                {active && current && options(current)}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
};
