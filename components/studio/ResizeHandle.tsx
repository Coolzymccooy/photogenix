/** Drag handle on a panel edge (spec §3). Keyboard: arrow keys resize by 8 px, Home resets. */
import React, { useRef } from 'react';

interface ResizeHandleProps {
  label: string;
  value: number;
  min: number;
  max: number;
  defaultValue: number;
  /** +1 when dragging right grows the panel (left panel), -1 when it shrinks it (right panel). */
  direction: 1 | -1;
  side: 'left' | 'right';
  onChange: (px: number) => void;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({ label, value, min, max, defaultValue, direction, side, onChange }) => {
  const start = useRef<{ x: number; w: number } | null>(null);
  const clamp = (v: number) => Math.round(Math.min(max, Math.max(min, v)));
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={value}
      tabIndex={0}
      className={`pg-resize-handle is-${side}`}
      title={`${label} (double-click to reset)`}
      onPointerDown={(e) => {
        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        start.current = { x: e.clientX, w: value };
      }}
      onPointerMove={(e) => {
        if (start.current) onChange(clamp(start.current.w + direction * (e.clientX - start.current.x)));
      }}
      onPointerUp={() => (start.current = null)}
      onDoubleClick={() => onChange(defaultValue)}
      onKeyDown={(e) => {
        if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
          e.preventDefault();
          e.stopPropagation();
          onChange(clamp(value + (e.key === 'ArrowRight' ? 8 : -8) * direction));
        } else if (e.key === 'Home') {
          onChange(defaultValue);
        }
      }}
    />
  );
};
