/**
 * A new agent's face while its name is typed: a man's name gets a man's character and a woman's a woman's
 * (@labib/avatar gender.ts). It waits for a pause in the typing, since «سار» isn't «سارة» yet. A face the person picks
 * stays as long as the name's gender does.
 */
import { useEffect, useRef } from 'react';
import { followName, genderOfName, sameStyle, type AvatarStyle } from '@labib/avatar';

export const FACE_PAUSE_MS = 350;

/** Returns the face for the name as it stands now, for a button pressed before the pause is over. */
export function useFaceForName(name: string, face: AvatarStyle, setFace: (face: AvatarStyle) => void): () => AvatarStyle {
  /** `chosen`: the face drawn or picked last; `shown`: the one this set; `name`: the last one whose gender was known */
  const at = useRef({ name, chosen: face, shown: face });
  if (!sameStyle(face, at.current.shown)) { at.current.chosen = face; at.current.shown = face; }
  const now = (): AvatarStyle => followName(face, at.current.chosen, at.current.name, name);
  const settle = useRef(() => {});
  settle.current = () => {
    const next = now();
    if (genderOfName(name)) at.current.name = name;
    if (sameStyle(next, face)) return;
    at.current.shown = next;
    setFace(next);
  };
  useEffect(() => {
    const id = setTimeout(() => settle.current(), FACE_PAUSE_MS);
    return () => clearTimeout(id);
  }, [name]);
  return now;
}
