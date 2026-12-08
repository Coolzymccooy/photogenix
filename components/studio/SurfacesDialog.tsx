/** Settings › Control surfaces (spec §8.4): devices, learn mode, bindings for every parameter and command. */
import React from 'react';
import { X } from 'lucide-react';
import type { ControlSurfacesState } from '../../hooks/useControlSurfaces';
import { PARAMS } from '../../services/controls/paramRegistry';
import { COMMANDS, type CommandId, type ControlBinding } from '../../services/controls/surfaceMapping';
import { TOOLS } from './toolCatalog';
import { IconButton, Segmented } from './controls';

interface Props {
  surfaces: ControlSurfacesState;
  onClose: () => void;
}

function toolLabelFor(paramId: string): string {
  return TOOLS.find((t) => t.params?.includes(paramId))?.label ?? '';
}

function shortControl(control: string): string {
  const [, device, type, channel, number] = control.split(':');
  return `${device} ${type === 'cc' ? 'CC' : 'Note'} ${number} · ch ${channel}`;
}

export const SurfacesDialog: React.FC<Props> = ({ surfaces: s, onClose }) => {
  const bindingFor = (kind: 'param' | 'command', id: string): ControlBinding | undefined =>
    s.bindings.find((b) => b.target.kind === kind && b.target.id === id);

  const row = (kind: 'param' | 'command', id: string, label: string) => {
    const b = bindingFor(kind, id);
    const learning = s.learn?.kind === kind && s.learn.id === id;
    return (
      <tr key={`${kind}-${id}`} data-binding-target={id}>
        <td>{label}</td>
        <td className="text-pg-text-2">{b ? shortControl(b.control) : '—'}</td>
        <td>
          {b && b.target.kind === 'param' && (
            <Segmented
              label={`${label} encoder mode`}
              value={b.target.mode}
              options={[
                { value: 'absolute', label: 'Abs' },
                { value: 'relative', label: 'Rel' },
              ]}
              onChange={(m) => s.setMode(b.control, m)}
            />
          )}
        </td>
        <td className="text-right whitespace-nowrap">
          <button
            type="button"
            className={`pg-chip-btn ${learning ? 'is-active' : ''}`}
            onClick={() => s.setLearn(learning ? null : kind === 'param' ? { kind: 'param', id } : { kind: 'command', id: id as CommandId })}
            title="Then move a control on the device"
          >
            {learning ? 'Move a control' : 'Learn'}
          </button>
          {b && (
            <IconButton label={`Remove ${label} mapping`} onClick={() => s.remove(b.control)}>
              <X size={13} />
            </IconButton>
          )}
        </td>
      </tr>
    );
  };

  return (
    <div className="pg-dialog-backdrop" role="presentation" onClick={onClose}>
      <div className="pg-dialog" role="dialog" aria-modal="true" aria-label="Control surfaces" onClick={(e) => e.stopPropagation()}>
        <div className="pg-dialog-head">
          <span>Control surfaces</span>
          <IconButton label="Close" shortcut="Esc" onClick={onClose}>
            <X size={15} />
          </IconButton>
        </div>
        <div className="pg-dialog-body space-y-2">
          <div className="pg-row">
            <span className="pg-row-label">MIDI</span>
            {s.available ? (
              <button type="button" className="pg-chip-btn" onClick={s.connect}>
                {s.connected ? 'Rescan' : 'Connect'}
              </button>
            ) : (
              <span className="pg-caption text-pg-text-3" title="This runtime has no Web MIDI. The desktop app gets a native driver.">
                Unavailable here
              </span>
            )}
            <span className="pg-caption text-pg-text-2 truncate">
              {s.devices.length > 0 ? s.devices.map((d) => d.name).join(', ') : s.connected ? 'No devices' : ''}
            </span>
          </div>
          {s.error && <p className="pg-caption text-danger-text">{s.error}</p>}
          <div className="pg-row">
            <span className="pg-row-label">Last input</span>
            <span className="pg-caption text-pg-text-2" data-testid="surface-last-input">
              {s.lastControl ? shortControl(s.lastControl) : '—'}
            </span>
          </div>
          <table className="pg-table">
            <thead>
              <tr>
                <th>Parameter</th>
                <th>Control</th>
                <th>Mode</th>
                <th>
                  <span className="pg-sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {PARAMS.map((p) => row('param', p.id, `${toolLabelFor(p.id)} · ${p.label}`))}
              {COMMANDS.map((c) => row('command', c.id, c.label))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};
