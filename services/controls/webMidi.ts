/**
 * MIDI drivers behind one interface (spec §8): native `midir` in the Tauri app (src-tauri/src/midi.rs), Web MIDI in
 * Chromium browsers. macOS WKWebView has no Web MIDI, so the desktop app always uses the native driver.
 */
import { parseMidi, type MidiInput } from './surfaceMapping';
import { invokeTauri, isTauriRuntime } from '../desktopBridge';

export interface MidiDeviceInfo {
  readonly id: string;
  readonly name: string;
}

export interface MidiConnection {
  readonly inputs: readonly MidiDeviceInfo[];
  /** Sends a CC value back (motorised faders, LED rings). Silently skips devices without an output. */
  sendCc: (device: string, channel: number, cc: number, value: number) => void;
  close: () => void;
}

type MidiAccessLike = {
  inputs: Map<string, { id: string; name?: string | null; onmidimessage: ((e: { data: Uint8Array }) => void) | null }>;
  outputs: Map<string, { name?: string | null; send: (data: number[]) => void }>;
  onstatechange: (() => void) | null;
};

export function isWebMidiAvailable(): boolean {
  return isTauriRuntime() || (typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator);
}

async function connectNative(onMessage: (m: MidiInput) => void, onDevicesChanged: (d: readonly MidiDeviceInfo[]) => void): Promise<MidiConnection> {
  const { listen } = await import('@tauri-apps/api/event');
  const unlisten = await listen<{ device: string; data: number[] }>('midi-message', (e) => {
    const m = parseMidi(e.payload.device, e.payload.data);
    if (m) onMessage(m);
  });
  const names = await invokeTauri<string[]>('midi_connect');
  const inputs = names.map((n) => ({ id: n, name: n }));
  onDevicesChanged(inputs);
  return {
    inputs,
    sendCc: (device, channel, cc, value) => {
      const data = [0xb0 | ((channel - 1) & 0x0f), cc & 0x7f, Math.max(0, Math.min(127, Math.round(value)))];
      invokeTauri('midi_send', { device, data }).catch((err) => console.warn('[midi] feedback failed', err));
    },
    close: unlisten,
  };
}

export async function connectMidi(onMessage: (m: MidiInput) => void, onDevicesChanged: (d: readonly MidiDeviceInfo[]) => void): Promise<MidiConnection> {
  if (isTauriRuntime()) return connectNative(onMessage, onDevicesChanged);
  return connectWebMidi(onMessage, onDevicesChanged);
}

async function connectWebMidi(onMessage: (m: MidiInput) => void, onDevicesChanged: (d: readonly MidiDeviceInfo[]) => void): Promise<MidiConnection> {
  if (!('requestMIDIAccess' in navigator)) throw new Error('Web MIDI is not available in this runtime');
  const request = (navigator as unknown as { requestMIDIAccess: (o: { sysex: boolean }) => Promise<MidiAccessLike> }).requestMIDIAccess;
  const access = await request.call(navigator, { sysex: false });

  const list = (): MidiDeviceInfo[] => [...access.inputs.values()].map((i) => ({ id: i.id, name: i.name || i.id }));
  const attach = () => {
    access.inputs.forEach((input) => {
      const name = input.name || input.id;
      input.onmidimessage = (e) => {
        const m = parseMidi(name, e.data);
        if (m) onMessage(m);
      };
    });
    onDevicesChanged(list());
  };
  attach();
  access.onstatechange = attach;

  return {
    inputs: list(),
    sendCc: (device, channel, cc, value) => {
      access.outputs.forEach((out) => {
        if ((out.name || '') === device) out.send([0xb0 | ((channel - 1) & 0x0f), cc & 0x7f, Math.max(0, Math.min(127, Math.round(value)))]);
      });
    },
    close: () => {
      access.onstatechange = null;
      access.inputs.forEach((i) => (i.onmidimessage = null));
    },
  };
}
