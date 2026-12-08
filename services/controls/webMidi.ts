/**
 * Web MIDI driver (Chromium browsers, WebView2 on Windows). macOS WKWebView has no Web MIDI; the Tauri app will
 * get a native `midir` driver behind the same callbacks (spec §8).
 */
import { parseMidi, type MidiInput } from './surfaceMapping';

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
  return typeof navigator !== 'undefined' && 'requestMIDIAccess' in navigator;
}

export async function connectMidi(onMessage: (m: MidiInput) => void, onDevicesChanged: (d: readonly MidiDeviceInfo[]) => void): Promise<MidiConnection> {
  if (!isWebMidiAvailable()) throw new Error('Web MIDI is not available in this runtime');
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
