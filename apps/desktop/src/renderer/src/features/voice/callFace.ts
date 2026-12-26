// LABIB: the agent's face in its call: the face it wears everywhere else (labib/packages/ui BotAvatar `faceOf`) and
// that face's own colour, which tints the orb, so a call with an agent is in that agent's colour.
import type { Bot } from '@appubot/protocol';
import { hex, resolveStyle, type Activity, type AvatarStyle } from '@labib/avatar';
import { faceOf } from '@labib/ui/BotAvatar';
import type { VoicePhase } from './useVoiceConversation';

export const callFace = (bot: Pick<Bot, 'id' | 'name' | 'shape' | 'color' | 'characterId' | 'avatarStyle'>): AvatarStyle => faceOf({ bot });

/** `#rrggbb`: the colour of the agent's face. */
export const faceColour = (face: AvatarStyle): string => hex(resolveStyle(face).colour);

/** The face's activity for the call's phase: it thinks while the bot thinks, it talks while the bot speaks. */
export function callActivity(phase: VoicePhase): Activity {
  if (phase === 'thinking' || phase === 'transcribing') return { turn: 'thinking' };
  if (phase === 'speaking') return { turn: 'writing' };
  return {};
}
