/** Style tab tools: Match look and Personal style. */
import React, { useState } from 'react';
import { Trash2 } from 'lucide-react';
import type { StyleToolsState } from '../../hooks/useStyleTools';
import type { ScaleDef } from '../../services/controls/paramRegistry';
import { LIGHTINGS, MIN_PHOTOS, type PersonalStyle } from '../../services/style/personalStyle';
import { IconButton, SliderRow } from './controls';
import { InlineName } from './InlineName';

const amountDef = (id: string): ScaleDef => ({ id, label: 'Amount', min: 0, max: 100, step: 1, fine: 1, def: 100, unit: '' });
const MATCH_AMOUNT = amountDef('style.match_look.amount');
const STYLE_AMOUNT = amountDef('style.personal_style.amount');

export const MatchLookBody: React.FC<{ match: StyleToolsState['match'] }> = ({ match }) => {
  const [picking, setPicking] = useState(false);
  const { reference, choices } = match;

  const chooseFile = () => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*,.cr2,.cr3,.nef,.arw,.raf,.dng,.orf,.rw2,.heic,.heif,.tif,.tiff';
    input.onchange = () => {
      const file = input.files?.[0];
      if (file) void match.chooseFile(file);
    };
    input.click();
  };

  return (
    <div className="space-y-1">
      <div className="pg-row">
        <span className="pg-row-label">Reference</span>
        {reference && <img src={reference.thumbUrl} alt="" className="pg-ref-thumb" />}
        <span className="pg-caption flex-1 truncate" title={reference?.name}>
          {reference?.name ?? 'None'}
        </span>
        <button type="button" className="pg-chip-btn" aria-expanded={picking} disabled={choices.length === 0} onClick={() => setPicking((v) => !v)}>
          Library
        </button>
        <button type="button" className="pg-chip-btn" disabled={match.busy} onClick={chooseFile}>
          File
        </button>
      </div>
      {picking && (
        <div className="pg-ref-grid" role="group" aria-label="Reference photos">
          {choices.map((i) => (
            <button
              key={i.id}
              type="button"
              className={`pg-ref ${reference?.id === i.id ? 'is-active' : ''}`}
              aria-label={i.fileName ?? 'Photo'}
              aria-pressed={reference?.id === i.id}
              title={i.fileName}
              onClick={() => {
                match.choosePhoto(i);
                setPicking(false);
              }}
            >
              <img src={i.processedUrl || i.originalUrl} alt="" loading="lazy" decoding="async" />
            </button>
          ))}
        </div>
      )}
      <SliderRow
        def={MATCH_AMOUNT}
        context="Match look"
        value={match.amount}
        onInput={(v) => match.setAmount(v, false)}
        onCommit={(v) => match.setAmount(v, true)}
      />
      {match.error && (
        <p role="alert" className="pg-caption text-danger-text">
          {match.error}
        </p>
      )}
      <button type="button" className="pg-chip-btn w-full" disabled={!match.canMatch} onClick={() => void match.run()}>
        {match.busy ? 'Matching' : 'Match'}
      </button>
    </div>
  );
};

function describeStyle(s: PersonalStyle): string {
  const lights = LIGHTINGS.flatMap(({ id, label }) => {
    const n = s.byLight[id]?.count;
    return n ? [`${label} ${n}`] : [];
  });
  return [`${s.name}: ${s.all.count} photos`, ...lights].join(' · ');
}

interface PersonalStyleProps {
  personal: StyleToolsState['personal'];
  onDelete: (id: string) => void;
}

export const PersonalStyleBody: React.FC<PersonalStyleProps> = ({ personal, onDelete }) => {
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = personal.styles.find((s) => s.id === activeId) ?? personal.styles[personal.styles.length - 1];
  const tooFew = personal.editedCount < MIN_PHOTOS;
  return (
    <div className="space-y-1">
      {personal.styles.length > 0 && (
        <div role="group" aria-label="Personal styles">
          {personal.styles.map((s) => (
            <div key={s.id} className={`pg-list-row ${s.id === active?.id ? 'is-active' : ''}`}>
              <button type="button" className="pg-list-main" aria-pressed={s.id === active?.id} title={describeStyle(s)} onClick={() => setActiveId(s.id)}>
                <span className="truncate">{s.name}</span>
                <span className="pg-list-count">{s.all.count}</span>
              </button>
              <IconButton label={`Delete ${s.name}`} onClick={() => onDelete(s.id)}>
                <Trash2 size={13} />
              </IconButton>
            </div>
          ))}
        </div>
      )}
      {active && (
        <>
          <SliderRow
            def={STYLE_AMOUNT}
            context="Personal style"
            value={personal.amount}
            onInput={(v) => personal.setAmount(v, false)}
            onCommit={(v) => personal.setAmount(v, true)}
          />
          <button type="button" className="pg-chip-btn w-full" disabled={personal.targetCount === 0} onClick={() => personal.apply(active)}>
            {personal.targetCount > 1 ? `Apply to ${personal.targetCount}` : 'Apply'}
          </button>
        </>
      )}
      <div className="pg-row">
        <InlineName
          label="Style name"
          placeholder="Style name"
          onSave={personal.learn}
          trigger={
            <button
              type="button"
              className="pg-chip-btn"
              disabled={tooFew}
              title={tooFew ? `Needs ${MIN_PHOTOS} edited photos` : 'Learns from your edited photos'}
            >
              Learn from {personal.editedCount}
            </button>
          }
        />
      </div>
    </div>
  );
};
