/**
 * Control-surface mapping (spec §8). Device-independent: a MIDI message, a Stream Deck key or a Tangent control
 * resolves to a parameter change or a command through these pure functions.
 */
import { hasParam } from './paramRegistry';

export type CommandId =
  | 'edit.undo'
  | 'edit.redo'
  | 'browser.next'
  | 'browser.prev'
  | 'browser.pick'
  | 'browser.reject'
  | 'browser.rate.0'
  | 'browser.rate.1'
  | 'browser.rate.2'
  | 'browser.rate.3'
  | 'browser.rate.4'
  | 'browser.rate.5'
  | 'tab.next'
  | 'tab.prev'
  | 'view.compare'
  | 'view.fit';

export const COMMANDS: readonly { id: CommandId; label: string }[] = Object.freeze([
  { id: 'edit.undo', label: 'Undo' },
  { id: 'edit.redo', label: 'Redo' },
  { id: 'browser.next', label: 'Next photo' },
  { id: 'browser.prev', label: 'Previous photo' },
  { id: 'browser.pick', label: 'Pick' },
  { id: 'browser.reject', label: 'Reject' },
  { id: 'browser.rate.0', label: 'Clear rating' },
  { id: 'browser.rate.1', label: 'Rate 1' },
  { id: 'browser.rate.2', label: 'Rate 2' },
  { id: 'browser.rate.3', label: 'Rate 3' },
  { id: 'browser.rate.4', label: 'Rate 4' },
  { id: 'browser.rate.5', label: 'Rate 5' },
  { id: 'tab.next', label: 'Next tab' },
  { id: 'tab.prev', label: 'Previous tab' },
  { id: 'view.compare', label: 'Before/after' },
  { id: 'view.fit', label: 'Fit or 100%' },
]);

export type EncoderMode = 'absolute' | 'relative';

export interface ControlBinding {
  /** Stable control address, e.g. "midi:X-TOUCH MINI:cc:1:16" or "midi:...:note:1:40". */
  readonly control: string;
  readonly target: { readonly kind: 'param'; readonly id: string; readonly mode: EncoderMode } | { readonly kind: 'command'; readonly id: CommandId };
}

export type SurfaceEvent =
  | { readonly kind: 'param-absolute'; readonly id: string; readonly t: number }
  | { readonly kind: 'param-relative'; readonly id: string; readonly steps: number }
  | { readonly kind: 'command'; readonly id: CommandId };

/** A parsed MIDI message. */
export interface MidiInput {
  readonly device: string;
  readonly type: 'cc' | 'note';
  readonly channel: number;
  readonly number: number;
  readonly value: number;
}

export function parseMidi(device: string, data: ArrayLike<number>): MidiInput | null {
  if (data.length < 3) return null;
  const status = data[0] & 0xf0;
  const channel = (data[0] & 0x0f) + 1;
  if (status === 0xb0) return { device, type: 'cc', channel, number: data[1], value: data[2] };
  // Note-on with velocity 0 is a note-off: ignore it so buttons fire once.
  if (status === 0x90 && data[2] > 0) return { device, type: 'note', channel, number: data[1], value: data[2] };
  return null;
}

export function controlAddress(m: Pick<MidiInput, 'device' | 'type' | 'channel' | 'number'>): string {
  return `midi:${m.device}:${m.type}:${m.channel}:${m.number}`;
}

/** Relative encoders send two's-complement deltas: 1..63 = up, 65..127 = down. */
export function relativeSteps(value: number): number {
  if (value === 0 || value === 64) return 0;
  return value < 64 ? value : value - 128;
}

export function resolveEvent(bindings: readonly ControlBinding[], m: MidiInput): SurfaceEvent | null {
  const address = controlAddress(m);
  const b = bindings.find((x) => x.control === address);
  if (!b) return null;
  if (b.target.kind === 'command') return { kind: 'command', id: b.target.id };
  if (!hasParam(b.target.id)) return null;
  if (b.target.mode === 'relative') {
    const steps = relativeSteps(m.value);
    return steps === 0 ? null : { kind: 'param-relative', id: b.target.id, steps };
  }
  return { kind: 'param-absolute', id: b.target.id, t: m.value / 127 };
}

/** Replaces any binding on the same control or the same target, returning a new list. */
export function bind(bindings: readonly ControlBinding[], next: ControlBinding): readonly ControlBinding[] {
  const sameTarget = (b: ControlBinding) => b.target.kind === next.target.kind && b.target.id === next.target.id;
  return [...bindings.filter((b) => b.control !== next.control && !sameTarget(b)), next];
}

export function unbind(bindings: readonly ControlBinding[], control: string): readonly ControlBinding[] {
  return bindings.filter((b) => b.control !== control);
}

const STORE_KEY = 'pg.controlSurfaces.bindings.v1';

export function loadBindings(): readonly ControlBinding[] {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as ControlBinding[]).filter((b) => typeof b?.control === 'string' && b.target) : [];
  } catch {
    return [];
  }
}

export function saveBindings(bindings: readonly ControlBinding[]): void {
  localStorage.setItem(STORE_KEY, JSON.stringify(bindings));
}
