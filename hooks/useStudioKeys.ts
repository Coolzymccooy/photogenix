/** Studio keyboard map (spec §6–7): cursor tools, rating, tags, pick, navigation, tabs and view toggles. */
import { useEffect, useRef } from 'react';
import { cursorToolForKey, type CursorToolId } from '../components/studio/cursorTools';
import { TABS, type TabId } from '../components/studio/toolCatalog';
import { COLOR_TAGS, type ColorTag, type PickState } from '../services/library';

export interface StudioKeyActions {
  enabled: boolean;
  setCursorTool: (id: CursorToolId) => void;
  rate: (r: number) => void;
  tag: (t: ColorTag) => void;
  pick: (p: PickState | null) => void;
  step: (dir: 1 | -1) => void;
  toggleFit: () => void;
  toggleCompare: () => void;
  setTab: (t: TabId) => void;
  toggleGrid: () => void;
  toggleClipping: () => void;
  cull: () => void;
  trashSelection: () => void;
  reset: () => void;
  rotate: (dir: 1 | -1) => void;
  zoomStep: (dir: 1 | -1) => void;
  fit: () => void;
  toggleTools: () => void;
  toggleBrowser: () => void;
  toggleFocusView: () => void;
  toggleMask: () => void;
  brushSize: (dir: 1 | -1) => void;
  escape: () => boolean;
}

function isTyping(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.closest('input:not([type=range]), textarea, select, [contenteditable="true"]') || el.isContentEditable));
}

export function useStudioKeys(actions: StudioKeyActions): void {
  const ref = useRef(actions);
  ref.current = actions;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const a = ref.current;
      // Esc closes the top dialog or overlay even while typing in it.
      if (e.key === 'Escape' && a.escape()) {
        e.preventDefault();
        return;
      }
      if (!a.enabled || isTyping(e.target)) return;
      const mod = e.metaKey || e.ctrlKey;
      const key = e.key;

      // Tabs: ⌥1–⌥0 (by physical key, since ⌥ changes the typed character on macOS).
      if (e.altKey && !mod && /^Digit[0-9]$/.test(e.code)) {
        e.preventDefault();
        a.setTab(TABS['1234567890'.indexOf(e.code.slice(5))].id);
        return;
      }

      if (mod && e.altKey && (e.code === 'KeyT' || e.code === 'KeyB')) {
        e.preventDefault();
        if (e.code === 'KeyT') a.toggleTools();
        else a.toggleBrowser();
        return;
      }

      if (mod) {
        if (key === '=' || key === '+') {
          e.preventDefault();
          a.zoomStep(1);
        } else if (key === '-' || key === '_') {
          e.preventDefault();
          a.zoomStep(-1);
        } else if (key === '0') {
          e.preventDefault();
          a.fit();
        } else if (key.toLowerCase() === 'g') {
          e.preventDefault();
          a.toggleGrid();
        } else if (key.toLowerCase() === 'e' && e.shiftKey) {
          e.preventDefault();
          a.toggleClipping();
        } else if (key.toLowerCase() === 'l') {
          e.preventDefault();
          a.cull();
        } else if (key.toLowerCase() === 'r' && !e.shiftKey) {
          e.preventDefault();
          a.reset();
        } else if (key === '[' || key === ']') {
          e.preventDefault();
          a.rotate(key === ']' ? 1 : -1);
        }
        return;
      }
      if (e.altKey) return;

      if (/^[0-5]$/.test(key)) {
        a.rate(Number(key));
        return;
      }
      const tag = COLOR_TAGS.find((t) => t.key === key);
      if (tag) {
        a.tag(tag.id);
        return;
      }
      switch (key) {
        case 'f':
        case 'F':
          a.toggleFocusView();
          return;
        case 'm':
        case 'M':
          a.toggleMask();
          return;
        case '[':
        case ']':
          a.brushSize(key === ']' ? 1 : -1);
          return;
        case 'p':
        case 'P':
          a.pick('pick');
          return;
        case 'x':
        case 'X':
          a.pick('reject');
          return;
        case 'u':
        case 'U':
          a.pick(null);
          return;
        case 'ArrowRight':
        case 'ArrowDown':
          if ((e.target as HTMLElement | null)?.closest('input[type=range]')) return;
          e.preventDefault();
          a.step(1);
          return;
        case 'ArrowLeft':
        case 'ArrowUp':
          if ((e.target as HTMLElement | null)?.closest('input[type=range]')) return;
          e.preventDefault();
          a.step(-1);
          return;
        case ' ':
          if ((e.target as HTMLElement | null)?.closest('button')) return;
          e.preventDefault();
          a.toggleFit();
          return;
        case 'Delete':
        case 'Backspace':
          e.preventDefault();
          a.trashSelection();
          return;
        case 'y':
        case 'Y':
          a.toggleCompare();
          return;
        default: {
          const tool = cursorToolForKey(key);
          if (tool) a.setCursorTool(tool.id);
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
}
