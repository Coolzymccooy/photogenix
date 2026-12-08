/** A "+" button that turns into a one-line name field: Enter saves, Esc cancels. */
import React, { useState } from 'react';
import { Plus } from 'lucide-react';
import { IconButton } from './controls';

interface InlineNameProps {
  label: string;
  placeholder: string;
  onSave: (name: string) => void;
  initial?: string;
  /** Render as an icon button (default) or keep a text trigger. */
  trigger?: React.ReactNode;
}

export const InlineName: React.FC<InlineNameProps> = ({ label, placeholder, onSave, initial = '', trigger }) => {
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(initial);
  if (!editing) {
    return trigger ? (
      <span
        onClick={() => {
          setValue(initial);
          setEditing(true);
        }}
      >
        {trigger}
      </span>
    ) : (
      <IconButton label={label} onClick={() => { setValue(initial); setEditing(true); }}>
        <Plus size={14} />
      </IconButton>
    );
  }
  return (
    <input
      autoFocus
      aria-label={label}
      placeholder={placeholder}
      className="pg-select flex-1 min-w-0"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => setEditing(false)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && value.trim()) {
          onSave(value.trim());
          setEditing(false);
        }
        if (e.key === 'Escape') {
          e.stopPropagation();
          setEditing(false);
        }
      }}
    />
  );
};
