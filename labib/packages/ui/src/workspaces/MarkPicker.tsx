/**
 * The mark picker: the twelve colours, the twelve patterns drawn in the chosen colour, and Shuffle (a free pair at
 * random). A pattern another workspace already wears in this colour is shown unavailable; picking a colour keeps the
 * pattern when it is free there, else moves to the first free one. New workspace and Settings › Workspace share it;
 * Settings adds Upload logo beside Shuffle.
 */
import { t } from '@appubot/chat-core';
import type { ReactNode } from 'react';
import { MARK_COLOURS, MARK_PATTERNS, freeMark, markTaken, type Mark } from '@labib/workspaces/marks';
import { WorkspaceMark } from './Mark';
import { Shuffle } from './icons';
import type { WorkspacesKit } from './host';

type Others = readonly { id: string; mark: Pick<Mark, 'colour' | 'pattern'> }[];


/** the pattern a colour keeps: this one when it is free there, else the first free one (null: the colour is full) */
export function patternFor(colour: number, pattern: number, others: Others, exceptId?: string): number | null {
  if (!markTaken(others, { colour, pattern }, exceptId)) return pattern;
  for (let p = 0; p < MARK_PATTERNS.length; p++) if (!markTaken(others, { colour, pattern: p }, exceptId)) return p;
  return null;
}

export function MarkPicker({ kit, value, onChange, others, exceptId, extra }: {
  kit: WorkspacesKit;
  value: Mark;
  onChange: (m: Mark) => void;
  /** the workspaces on this computer (the one being edited is skipped by `exceptId`) */
  others: Others;
  exceptId?: string;
  /** more buttons beside Shuffle (Upload logo) */
  extra?: ReactNode;
}) {
  const choose = (m: Mark) => onChange({ ...m, ...(value.logo ? { logo: value.logo } : {}) });
  const shuffle = () => {
    // a free pair other than the one showing, so Shuffle always changes something
    const free = freeMark([...others.filter((o) => o.id !== exceptId), { id: '\u0000shown', mark: value }]);
    if (free) choose(free);
  };
  return (
    <div className="lb-ws-picker">
      <div className="lb-ws-field">
        <span className="lb-ws-label">{t('labib.workspaces.mark.colour')}</span>
        <div role="radiogroup" aria-label={t('labib.workspaces.mark.colour')} className="lb-ws-swatches">
          {MARK_COLOURS.map((c, i) => {
            const keep = patternFor(i, value.pattern, others, exceptId);
            const on = value.colour === i;
            return (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={t(`labib.workspaces.colour.${c.id}`)}
                title={keep === null ? t('labib.workspaces.mark.taken') : t(`labib.workspaces.colour.${c.id}`)}
                disabled={keep === null}
                onClick={() => keep !== null && choose({ colour: i, pattern: keep })}
                className="lb-ws-option lb-ws-swatch"
                style={{ background: c.fill }}
              />
            );
          })}
        </div>
      </div>
      <div className="lb-ws-field">
        <span className="lb-ws-label">{t('labib.workspaces.mark.pattern')}</span>
        <div role="radiogroup" aria-label={t('labib.workspaces.mark.pattern')} className="lb-ws-patterns">
          {MARK_PATTERNS.map((p, i) => {
            const taken = markTaken(others, { colour: value.colour, pattern: i }, exceptId);
            const on = value.pattern === i;
            const name = t(`labib.workspaces.pattern.${p.id}`);
            return (
              <button
                key={p.id}
                type="button"
                role="radio"
                aria-checked={on}
                aria-label={taken ? `${name}: ${t('labib.workspaces.mark.taken')}` : name}
                title={taken ? t('labib.workspaces.mark.taken') : name}
                disabled={taken}
                onClick={() => choose({ colour: value.colour, pattern: i })}
                className="lb-ws-option lb-ws-pattern"
              >
                <span><WorkspaceMark mark={{ colour: value.colour, pattern: i }} size={28} label="" /></span>
                {/* unavailable: struck through, the way a sold-out option reads */}
                {taken ? <span aria-hidden className="lb-ws-strike" /> : null}
              </button>
            );
          })}
        </div>
      </div>
      <div className="lb-ws-actions">
        <kit.Button variant="secondary" size="sm" onClick={shuffle}><Shuffle size={14} />{t('labib.workspaces.shuffle')}</kit.Button>
        {extra}
      </div>
    </div>
  );
}
