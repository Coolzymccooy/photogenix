import React, { useEffect, useMemo, useState } from 'react';
import type { EditRecipe } from '../services/generated/EditRecipe';
import {
  applyNaturalLanguageSteps,
  parseNaturalLanguageEdit,
} from '../services/developPresets';
import { Button } from './ui/Button';
import { Sparkles, X } from 'lucide-react';

interface PromptEditBarProps {
  isOpen: boolean;
  recipe: EditRecipe;
  onApply: (next: EditRecipe) => void;
  onClose: () => void;
}

export const PromptEditBar: React.FC<PromptEditBarProps> = ({
  isOpen,
  recipe,
  onApply,
  onClose,
}) => {
  const [prompt, setPrompt] = useState('Warmer by 350K, lift shadows, add contrast, slight vignette');
  const [disabledIds, setDisabledIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (isOpen) {
      setDisabledIds({});
    }
  }, [isOpen]);

  const steps = useMemo(() => {
    const parsed = parseNaturalLanguageEdit(prompt, recipe);
    return parsed.map((step) => ({
      ...step,
      checked: !disabledIds[step.id],
    }));
  }, [prompt, recipe, disabledIds]);

  if (!isOpen) return null;

  const toggleStep = (id: string) => {
    setDisabledIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const selectedCount = steps.filter((s) => s.checked).length;

  const handleApply = () => {
    if (selectedCount === 0) return;
    onApply(applyNaturalLanguageSteps(recipe, steps));
  };

  return (
    <section
      aria-label="Natural-language edit bar"
      className="bg-pane border-t border-line-strong px-4 py-3 space-y-2.5 shrink-0"
    >
      <div className="flex items-center gap-2">
        <Sparkles size={14} className="text-accent-line shrink-0" />
        <input
          type="text"
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleApply();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onClose();
            }
          }}
          aria-label="Describe slider edit"
          placeholder="e.g. Warmer by 400K, lift shadows, recover highlights, slight vignette"
          className="flex-1 h-8 px-3 bg-sunken border border-line-strong rounded-sm text-xs text-pg-text placeholder:text-pg-text-3"
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setDisabledIds({})}
          disabled={Object.values(disabledIds).every((v) => !v)}
        >
          Select all
        </Button>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close prompt edit bar"
          className="w-7 h-7 flex items-center justify-center rounded-sm text-pg-text-2 hover:bg-elevated hover:text-pg-text"
        >
          <X size={14} />
        </button>
      </div>

      {steps.length > 0 ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2">
          {steps.map((step) => (
            <label
              key={step.id}
              className={`px-2.5 py-1.5 rounded-sm border flex items-center justify-between gap-2 text-xs cursor-pointer ${
                step.checked ? 'bg-sunken border-accent-line' : 'bg-sunken border-line opacity-60'
              }`}
            >
              <span className="flex items-center gap-1.5 min-w-0">
                <input
                  type="checkbox"
                  checked={step.checked}
                  onChange={() => toggleStep(step.id)}
                  className="accent-accent"
                />
                <span className="text-pg-text truncate">{step.label}</span>
              </span>
              <span className="font-mono text-[11px] text-accent-line shrink-0">
                {step.deltaText}
              </span>
            </label>
          ))}
        </div>
      ) : (
        <div className="text-xs text-pg-text-3">
          No slider changes detected — try terms like warmer, cooler, brighter, lift shadows, contrast, vibrance, dehaze, B&W, vignette, or grain.
        </div>
      )}

      <div className="flex items-center justify-between">
        <span className="text-[11px] text-pg-text-3">
          {selectedCount} real slider changes · local Rust engine · 0 credits
        </span>
        <div className="flex items-center gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>
            Discard
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={selectedCount === 0}
            onClick={handleApply}
          >
            Apply {selectedCount} changes
          </Button>
        </div>
      </div>
    </section>
  );
};
