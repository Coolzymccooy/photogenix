/** An ⓘ button with the explanation a label leaves out: hover or focus shows it, a click pins it, Escape closes it. */
import React, { useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Info } from 'lucide-react';

export const InfoTip: React.FC<{ label: string; children: string }> = ({ label, children }) => {
  const id = useId();
  const button = useRef<HTMLButtonElement>(null);
  const [shown, setShown] = useState(false);
  const [pinned, setPinned] = useState(false);
  const open = shown || pinned;
  const box = open ? button.current?.getBoundingClientRect() : undefined;
  const close = () => {
    setShown(false);
    setPinned(false);
  };
  return (
    <>
      <button
        ref={button}
        type="button"
        className="pg-info"
        aria-label={`About ${label}`}
        aria-expanded={open}
        aria-describedby={open ? id : undefined}
        onMouseEnter={() => setShown(true)}
        onMouseLeave={() => setShown(false)}
        onFocus={() => setShown(true)}
        onBlur={close}
        onClick={() => setPinned((p) => !p)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && open) {
            e.stopPropagation();
            close();
          }
        }}
      >
        <Info size={13} aria-hidden="true" />
      </button>
      {box &&
        createPortal(
          <div id={id} role="tooltip" className="pg-tip" style={{ left: Math.max(8, Math.min(box.left, window.innerWidth - 268)), top: box.bottom + 4 }}>
            {children}
          </div>,
          document.body,
        )}
    </>
  );
};
