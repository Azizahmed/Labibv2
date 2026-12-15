/**
 * The look picker: a face is a body (one of six characters or a shape), a colour, an expression and an eye size, and
 * "Surprise me" draws a new one. Every pick applies at once (`onChange`), through the studio's own operations
 * (`@labib/avatar` `studio`), so a character picked and then tinted becomes its body shape in that colour, as the studio does.
 * Used by the new-bot dialog and the side panel's look popover; its previews are the real faces.
 */
import { useId } from 'react';
import { t } from '@appubot/chat-core';
import {
  CHARACTERS, COLOURS, EXPRESSIONS, EYE_SIZE_MAX, EYE_SIZE_MIN, EYE_SIZE_STEP, LabibAvatar, PAGE_SWATCHES, PICKER_SHAPES,
  characterStyle, shapeStyle, studio, surpriseRandom, swatchOf,
  type AvatarStyle, type Character, type Expression, type Shape,
} from '@labib/avatar';
import './ui.css';

export interface FacePickerProps {
  value: AvatarStyle;
  onChange: (next: AvatarStyle) => void;
  /** a new "Surprise me" roll (a test passes a fixed one) */
  random?: () => number;
}

/** What picking `shape` does: it takes the colour the face shows (the owl is no longer offered: wave 2 item 9). */
export const pickShapeFor = (value: AvatarStyle, shape: Shape): AvatarStyle => studio.pickShape(value, shape);

/** Whether `value` wears this body: a character, or a shape. */
export const wearsCharacter = (value: AvatarStyle, c: Character): boolean => value.character === c;
export const wearsShape = (value: AvatarStyle, s: Shape): boolean => value.character === null && value.shape === s;

export function FacePicker({ value, onChange, random }: FacePickerProps) {
  const uid = useId().replace(/[^\w-]/g, '');
  const swatch = swatchOf(value);
  const surprise = () => onChange(surpriseRandom(value, random));
  return (
    <div className="lb-faces">
      <div className="lb-faces-top">
        <LabibAvatar style={value} size={64} id={`${uid}-now`} animate title={t('labib.face.preview')} />
        <button type="button" className="lb-btn" onClick={surprise}>
          <span aria-hidden>🎲</span>
          {t('labib.face.surprise')}
        </button>
      </div>

      <div>
        <span className="lb-label" id={`${uid}-chars`}>{t('labib.face.characters')}</span>
        <div className="lb-grid" role="radiogroup" aria-labelledby={`${uid}-chars`}>
          {CHARACTERS.map((c) => (
            <button
              key={c} type="button" role="radio" aria-checked={wearsCharacter(value, c)} aria-label={c} title={c} className="lb-tile"
              onClick={() => onChange(studio.pickCharacter(value, c))}
            >
              <LabibAvatar style={characterStyle(c)} size={32} id={`${uid}-c-${c}`} />
            </button>
          ))}
        </div>
      </div>

      <div>
        <span className="lb-label" id={`${uid}-shapes`}>{t('labib.face.shapes')}</span>
        <div className="lb-grid" role="radiogroup" aria-labelledby={`${uid}-shapes`}>
          {PICKER_SHAPES.map((s) => {
            const name = t(`labib.face.shape.${s}`);
            return (
              <button
                key={s} type="button" role="radio" aria-checked={wearsShape(value, s)} aria-label={name} title={name} className="lb-tile"
                onClick={() => onChange(pickShapeFor(value, s))}
              >
                <LabibAvatar style={shapeStyle(s, studio.tint(value))} size={32} id={`${uid}-s-${s}`} />
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <span className="lb-label" id={`${uid}-colour`}>{t('labib.face.colour')}</span>
        <div className="lb-swatches" role="radiogroup" aria-labelledby={`${uid}-colour`}>
          {PAGE_SWATCHES.map((n, i) => {
            // numbered as shown (Labib's sage, swatch 12, is the eleventh), not by the stored swatch
            const name = t('labib.face.colourN', { n: i + 1 });
            return (
              <button
                key={n} type="button" role="radio" aria-checked={swatch === n} aria-label={name} title={name} className="lb-swatch"
                style={{ background: COLOURS[n] }} onClick={() => onChange(studio.pickColour(value, n))}
              />
            );
          })}
        </div>
      </div>

      <div>
        <span className="lb-label" id={`${uid}-expr`}>{t('labib.face.expression')}</span>
        <div className="lb-grid" role="radiogroup" aria-labelledby={`${uid}-expr`}>
          {EXPRESSIONS.map((e: Expression) => {
            const name = t(`labib.face.expr.${e}`);
            return (
              <button
                key={e} type="button" role="radio" aria-checked={value.expression === e} aria-label={name} title={name} className="lb-tile"
                onClick={() => onChange(studio.pickExpression(value, e))}
              >
                <LabibAvatar style={studio.pickExpression(value, e)} size={32} id={`${uid}-e-${e}`} />
              </button>
            );
          })}
        </div>
      </div>

      <div>
        <label className="lb-label" htmlFor={`${uid}-eyes`}>{t('labib.face.eyes')}</label>
        <input
          id={`${uid}-eyes`} className="lb-range" type="range" min={EYE_SIZE_MIN} max={EYE_SIZE_MAX} step={EYE_SIZE_STEP} value={value.eyeSize}
          onChange={(e) => onChange(studio.setEyeSize(value, Number(e.target.value)))}
        />
      </div>
    </div>
  );
}
