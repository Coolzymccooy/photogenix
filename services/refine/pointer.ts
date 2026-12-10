/**
 * Where the pointer is on the photo in the viewer, in view fractions (0..1). Kept outside React state so that moving
 * the mouse redraws only the focus loupe, not the whole studio.
 */
import type { Point } from '../controls/geometry';

type Listener = (at: Point | null) => void;
const listeners = new Set<Listener>();
let hover: Point | null = null;
let clicked: Point | null = null;

/** The point under the pointer, else the last one clicked. */
const current = (): Point | null => hover ?? clicked;
const notify = () => listeners.forEach((fn) => fn(current()));

export function setPointer(at: Point | null, pressed: boolean): void {
  hover = at;
  if (at && pressed) clicked = at;
  notify();
}

/** Forget the clicked point, when another photo is shown. */
export function resetPointer(): void {
  hover = null;
  clicked = null;
  notify();
}

export function onPointerMoved(fn: Listener): () => void {
  listeners.add(fn);
  fn(current());
  return () => {
    listeners.delete(fn);
  };
}
