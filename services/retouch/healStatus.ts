/** What healing is doing right now, for the tools that heal to show (a few words, or an error to act on). */
export type HealStatus =
  | { readonly kind: 'idle' }
  | { readonly kind: 'busy'; readonly text: string }
  | { readonly kind: 'error'; readonly text: string };

type Listener = (s: HealStatus) => void;
const listeners = new Set<Listener>();
let current: HealStatus = { kind: 'idle' };

export function setHealStatus(s: HealStatus): void {
  current = s;
  listeners.forEach((fn) => fn(s));
}

export function onHealStatus(fn: Listener): () => void {
  listeners.add(fn);
  fn(current);
  return () => listeners.delete(fn);
}
