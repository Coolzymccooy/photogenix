/** Connects hardware surfaces to the action registry: learn mode, bindings, dispatch and value feedback. */
import { useCallback, useEffect, useRef, useState } from 'react';
import type { EditRecipe } from '../services/generated/EditRecipe';
import { getParam, normalizedValue } from '../services/controls/paramRegistry';
import {
  bind,
  controlAddress,
  loadBindings,
  resolveEvent,
  saveBindings,
  unbind,
  type ControlBinding,
  type CommandId,
  type EncoderMode,
  type MidiInput,
  type SurfaceEvent,
} from '../services/controls/surfaceMapping';
import { connectMidi, isWebMidiAvailable, type MidiConnection, type MidiDeviceInfo } from '../services/controls/webMidi';

export type LearnTarget = { kind: 'param'; id: string } | { kind: 'command'; id: CommandId } | null;

export interface ControlSurfacesState {
  available: boolean;
  connected: boolean;
  devices: readonly MidiDeviceInfo[];
  bindings: readonly ControlBinding[];
  learn: LearnTarget;
  lastControl: string | null;
  error: string | null;
  connect: () => void;
  setLearn: (t: LearnTarget) => void;
  remove: (control: string) => void;
  setMode: (control: string, mode: EncoderMode) => void;
  /** Feeds a raw MIDI message as if it came from a device (tests and the virtual surface). */
  simulate: (device: string, data: readonly number[]) => void;
}

export function useControlSurfaces(recipe: EditRecipe, onEvent: (e: SurfaceEvent) => void): ControlSurfacesState {
  const [bindings, setBindings] = useState<readonly ControlBinding[]>(loadBindings);
  const [devices, setDevices] = useState<readonly MidiDeviceInfo[]>([]);
  const [connected, setConnected] = useState(false);
  const [learn, setLearn] = useState<LearnTarget>(null);
  const [lastControl, setLastControl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const conn = useRef<MidiConnection | null>(null);
  const state = useRef({ bindings, learn, onEvent });
  state.current = { bindings, learn, onEvent };

  useEffect(() => {
    saveBindings(bindings);
  }, [bindings]);

  const handle = useCallback((m: MidiInput) => {
    const address = controlAddress(m);
    setLastControl(address);
    const { learn: target, bindings: current, onEvent: emit } = state.current;
    if (target) {
      const binding: ControlBinding =
        target.kind === 'param'
          ? { control: address, target: { kind: 'param', id: target.id, mode: 'absolute' } }
          : { control: address, target: { kind: 'command', id: target.id } };
      setBindings(bind(current, binding));
      setLearn(null);
      return;
    }
    const ev = resolveEvent(current, m);
    if (ev) emit(ev);
  }, []);

  const connect = useCallback(() => {
    setError(null);
    connectMidi(handle, setDevices)
      .then((c) => {
        conn.current?.close();
        conn.current = c;
        setConnected(true);
      })
      .catch((e: unknown) => {
        setConnected(false);
        setError(e instanceof Error ? e.message : 'MIDI connection failed');
      });
  }, [handle]);

  useEffect(() => () => conn.current?.close(), []);

  // Value feedback for absolute CC controls (motor faders, LED rings) whenever the recipe changes.
  useEffect(() => {
    const c = conn.current;
    if (!c) return;
    bindings.forEach((b) => {
      if (b.target.kind !== 'param' || b.target.mode !== 'absolute') return;
      const [, device, type, channel, number] = b.control.split(':');
      if (type !== 'cc') return;
      c.sendCc(device, Number(channel), Number(number), normalizedValue(recipe, getParam(b.target.id)) * 127);
    });
  }, [recipe, bindings]);

  const simulate = useCallback(
    (device: string, data: readonly number[]) => {
      const status = data[0] & 0xf0;
      const channel = (data[0] & 0x0f) + 1;
      if (status === 0xb0) handle({ device, type: 'cc', channel, number: data[1], value: data[2] });
      else if (status === 0x90 && data[2] > 0) handle({ device, type: 'note', channel, number: data[1], value: data[2] });
    },
    [handle],
  );

  return {
    available: isWebMidiAvailable(),
    connected,
    devices,
    bindings,
    learn,
    lastControl,
    error,
    connect,
    setLearn,
    remove: (control) => setBindings((b) => unbind(b, control)),
    setMode: (control, mode) =>
      setBindings((list) => list.map((b) => (b.control === control && b.target.kind === 'param' ? { ...b, target: { ...b.target, mode } } : b))),
    simulate,
  };
}
