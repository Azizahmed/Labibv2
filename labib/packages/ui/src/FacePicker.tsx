/**
 * The look picker: the owner's twenty characters, each shown exactly as it was drawn, and the twelve backgrounds that can
 * stand behind the one picked (his eleven colours and Labib's green). "Surprise me" draws another. Every pick applies
 * at once (`onChange`): a character comes on its own background, and a background keeps the person.
 * Used by the new-agent page, the new-bot dialog and the side panel's look popover; its previews are the real faces.
 */
import { useId } from 'react';
import { t } from '@appubot/chat-core';
import {
  BACKDROPS, COLOURS, LabibAvatar, PORTRAITS, genderOfName, portraitStyle, studio, surpriseRandom, swatchOf, wornStyle,
  type AvatarStyle, type Portrait,
} from '@labib/avatar';
import './ui.css';

export interface FacePickerProps {
  value: AvatarStyle;
  onChange: (next: AvatarStyle) => void;
  /** the agent's name: "Surprise me" draws a man for a man's name and a woman for a woman's */
  name?: string;
  /** a new "Surprise me" roll (a test passes a fixed one) */
  random?: () => number;
}

/** Whether `value` is this character, on any background. */
export const wearsPortrait = (value: AvatarStyle, p: Portrait): boolean => value.character === p;

export function FacePicker({ value, onChange, name: whose = '', random }: FacePickerProps) {
  const uid = useId().replace(/[^\w-]/g, '');
  // a face saved before the characters is shown, and changed, as the character it is drawn as
  const worn = wornStyle(value);
  const swatch = swatchOf(worn);
  return (
    <div className="lb-faces">
      <div className="lb-faces-top">
        <LabibAvatar style={worn} size={72} id={`${uid}-now`} title={t('labib.face.preview')} />
        <button type="button" className="lb-btn" onClick={() => onChange(surpriseRandom(worn, random, genderOfName(whose)))}>
          <span aria-hidden>🎲</span>
          {t('labib.face.surprise')}
        </button>
      </div>

      <div>
        <span className="lb-label" id={`${uid}-chars`}>{t('labib.face.characters')}</span>
        <div className="lb-grid" role="radiogroup" aria-labelledby={`${uid}-chars`}>
          {PORTRAITS.map((p) => {
            const name = t(`labib.face.who.${p}`);
            return (
              <button
                key={p} type="button" role="radio" aria-checked={wearsPortrait(worn, p)} aria-label={name} title={name} className="lb-tile"
                onClick={() => onChange(studio.pickCharacter(worn, p))}
              >
                <LabibAvatar style={portraitStyle(p)} size={48} id={`${uid}-c-${p}`} />
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span className="lb-label" id={`${uid}-colour`}>{t('labib.face.background')}</span>
        <div className="lb-swatches" role="radiogroup" aria-labelledby={`${uid}-colour`}>
          {BACKDROPS.map((n) => {
            const name = t(`labib.face.bg.${n}`);
            return (
              <button
                key={n} type="button" role="radio" aria-checked={swatch === n} aria-label={name} title={name} className="lb-swatch"
                style={{ background: COLOURS[n] }} onClick={() => onChange(studio.pickColour(worn, n))}
              />
            );
          })}
        </div>
      </div>
    </div>
  );
}
