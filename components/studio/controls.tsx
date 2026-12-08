/**
 * Dense studio controls (docs/studio-shell-spec.md §4–5): icon button, slider row, value overlay bus.
 * Rows are 24 px: tight like Capture One, still a 24 px target (WCAG 2.2 target size).
 */
import React, { useEffect, useRef, useState } from 'react';
import type { ParamDef } from '../../services/controls/paramRegistry';
import { clampToParam, formatParam } from '../../services/controls/paramRegistry';

interface IconButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'aria-label'> {
  label: string;
  shortcut?: string;
  active?: boolean;
  children: React.ReactNode;
}

export const IconButton: React.FC<IconButtonProps> = ({ label, shortcut, active, children, className = '', ...rest }) => (
  <button
    type="button"
    aria-label={label}
    aria-pressed={active}
    title={shortcut ? `${label} (${shortcut})` : label}
    className={`pg-icon-btn ${active ? 'is-active' : ''} ${className}`}
    {...rest}
  >
    {children}
  </button>
);

/* ---------- value overlay bus (sliders, keys and hardware all report here) ---------- */

type OverlayListener = (text: string) => void;
const overlayListeners = new Set<OverlayListener>();

export function announceValue(label: string, value: string): void {
  overlayListeners.forEach((fn) => fn(`${label} ${value}`));
}

export const ValueOverlay: React.FC = () => {
  const [text, setText] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => {
    const fn: OverlayListener = (t) => {
      setText(t);
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => setText(null), 1000);
    };
    overlayListeners.add(fn);
    return () => {
      overlayListeners.delete(fn);
      window.clearTimeout(timer.current);
    };
  }, []);
  if (!text) return null;
  return (
    <div className="pg-value-overlay" role="status" aria-live="polite">
      {text}
    </div>
  );
};

/* ---------- slider row ---------- */

interface SliderRowProps {
  def: ParamDef;
  /** Tool name, so the value field's accessible name is unique ("Dehaze amount value"). */
  context?: string;
  value: number;
  disabled?: boolean;
  onInput: (value: number) => void;
  onCommit: (value: number) => void;
}

function wheelSteps(e: React.WheelEvent): number {
  return e.deltaY < 0 ? 1 : -1;
}

export const SliderRow: React.FC<SliderRowProps> = ({ def, context, value, disabled = false, onInput, onCommit }) => {
  const [draft, setDraft] = useState<string | null>(null);
  const cancelled = useRef(false);
  const inputId = `param-${def.id}`;
  const modified = Math.abs(value - def.def) > def.fine / 2;
  const bipolar = def.min < 0 && def.max > 0 && def.def > def.min && def.def < def.max;
  const toPct = (v: number) => ((v - def.min) / (def.max - def.min)) * 100;
  const origin = bipolar ? toPct(def.def) : 0;
  const pos = toPct(value);
  const fillLeft = Math.min(origin, pos);
  const fillWidth = Math.abs(pos - origin);

  const commitAndAnnounce = (v: number) => {
    const next = clampToParam(def, v);
    onCommit(next);
    announceValue(def.label, formatParam(def, next));
  };

  const stepBy = (steps: number, e: { shiftKey: boolean; altKey: boolean }) => {
    const size = e.altKey ? def.fine : e.shiftKey ? def.step * 10 : def.step;
    commitAndAnnounce(value + steps * size);
  };

  return (
    <div className={`pg-slider-row ${disabled ? 'is-disabled' : ''}`} data-param-id={def.id}>
      <label
        htmlFor={inputId}
        className="pg-slider-label"
        title={`${def.label}: double-click to reset`}
        onDoubleClick={() => !disabled && commitAndAnnounce(def.def)}
      >
        {def.label}
      </label>
      <div className="pg-slider-track" onWheel={(e) => !disabled && stepBy(wheelSteps(e), e)}>
        <span className="pg-slider-rail" aria-hidden="true" />
        {bipolar && <span className="pg-slider-origin" style={{ left: `${origin}%` }} aria-hidden="true" />}
        <span className="pg-slider-fill" style={{ left: `${fillLeft}%`, width: `${fillWidth}%` }} aria-hidden="true" />
        <input
          id={inputId}
          type="range"
          min={def.min}
          max={def.max}
          step={def.fine}
          value={value}
          disabled={disabled}
          onChange={(e) => {
            const v = Number(e.target.value);
            onInput(v);
            announceValue(def.label, formatParam(def, v));
          }}
          onPointerUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
          onKeyUp={(e) => onCommit(Number((e.target as HTMLInputElement).value))}
        />
      </div>
      <input
        type="text"
        inputMode="decimal"
        aria-label={context ? `${context} ${def.label.toLowerCase()} value` : `${def.label} value`}
        className={`pg-slider-value ${modified ? 'is-modified' : ''}`}
        value={draft ?? formatParam(def, value)}
        disabled={disabled}
        onFocus={(e) => {
          setDraft(formatParam(def, value));
          e.currentTarget.select();
        }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          if (cancelled.current) {
            cancelled.current = false;
          } else if (draft !== null) {
            const parsed = Number(draft.replace(',', '.'));
            if (Number.isFinite(parsed)) commitAndAnnounce(parsed);
          }
          setDraft(null);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
          if (e.key === 'Escape') {
            e.stopPropagation();
            cancelled.current = true;
            setDraft(null);
            (e.target as HTMLInputElement).blur();
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault();
            setDraft(null);
            stepBy(e.key === 'ArrowUp' ? 1 : -1, e);
          }
        }}
        onWheel={(e) => !disabled && stepBy(wheelSteps(e), e)}
      />
    </div>
  );
};

/* ---------- small segmented control ---------- */

interface SegmentedProps<T extends string> {
  label: string;
  value: T;
  options: readonly { value: T; label: string }[];
  onChange: (value: T) => void;
}

export function Segmented<T extends string>({ label, value, options, onChange }: SegmentedProps<T>) {
  return (
    <div className="pg-segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          aria-pressed={value === o.value}
          className={value === o.value ? 'is-active' : ''}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
