/**
 * The face a bot wears in the window: Labib's (`@labib/avatar`), in the place of AppuBot's robot (a body wearing a visor
 * with two eyes, which is AppuBot's trademark and shows nowhere in Labib). apps/desktop/src/renderer/src/components/ui/
 * BotAvatar.tsx re-exports this, so its ~30 callers keep their props and need no edit.
 *
 * Which face: the bot's saved style (`Bot.avatarStyle`), else the one derived from its id (and from the colour it was
 * given, unless that is AppuBot's default orange). Something that is not a bot (the pickers' previews, a bot in an export,
 * the welcome pages) has no id, so its face is derived from what it is given, the same each time.
 *
 * What it does: AppuBot's mood (working, needs you, rest) becomes the face's activity (thinking, waiting, idle), and
 * `still` stops the motion.
 */
import { useEffect, useState } from 'react';
import type { Bot, BotShape } from '@appubot/protocol';
import { botMood, characterKey, type BotFigure, type BotMood } from '@appubot/chat-core';
import { LabibAvatar, avatarForBot, withExpression, type Activity, type AvatarStyle } from '@labib/avatar';
import './ui.css';

export type BotPresence = 'working' | 'needs-you' | null;

/** A bot, or the part of one the callers have (a look in an export has a shape and a colour and no id). */
export type BotFace = Pick<Bot, 'shape' | 'color' | 'characterId'> & Partial<Pick<Bot, 'id' | 'avatarStyle'>>;

/** AppuBot's mood as the face's activity: working thinks, needing you waits, rest is idle. */
export function activityOf(mood: BotMood): Activity {
  if (mood === 'working') return { turn: 'thinking' };
  if (mood === 'needs-you') return { waiting: true };
  return {};
}

export interface FaceInput {
  bot?: BotFace | null;
  shape?: BotShape;
  figure?: BotFigure;
  color?: string;
  happy?: boolean;
}

/** The face to draw for what a caller gave: see the file's comment. */
export function faceOf({ bot, shape, figure, color, happy }: FaceInput): AvatarStyle {
  // a bot that is not the thing drawn but the one it stands in front of (`figure`, `shape` over `bot`) has no say
  const fromBot = bot && !figure && !shape ? bot : null;
  let face: AvatarStyle;
  if (fromBot?.id) {
    face = avatarForBot({ id: fromBot.id, avatarStyle: fromBot.avatarStyle, color: color ?? fromBot.color });
  } else {
    const what = figure ?? shape ?? bot?.shape ?? 'circle';
    const slug = `look:${typeof what === 'string' ? what : characterKey(what)}:${(color ?? bot?.color ?? '').toLowerCase()}`;
    face = avatarForBot({ id: slug, color: color ?? bot?.color });
  }
  return happy ? withExpression(face, 'happy') : face;
}

export function BotAvatar({ bot, shape, figure, color, size = 32, presence, mood: moodProp, still, cheerKey, happy, className }: FaceInput & {
  /** px */
  size?: number;
  /** the corner badge; also sets the mood unless `mood` is given */
  presence?: BotPresence;
  mood?: BotMood;
  /** no motion at all */
  still?: boolean;
  /** AppuBot's happy bounce is the face's wink here, and it is always on */
  cheer?: boolean;
  /** wink once now, and again whenever this changes (a picker's pick) */
  cheerKey?: number;
  /** AppuBot's: a small place (a sidebar row, the chat header). Labib's face reads the same at any size, so it is accepted and has no effect */
  compact?: boolean;
  /** AppuBot's chief's badge on its robot. Labib's face wears none, so it is accepted and has no effect */
  chief?: boolean;
  className?: string;
}) {
  const face = faceOf({ bot, shape, figure, color, happy });
  const mood = moodProp ?? botMood(presence);
  const winking = useWink(cheerKey);
  const dot = Math.max(7, Math.round(size * 0.24));
  return (
    <span className={['lb-bot', className ?? ''].filter(Boolean).join(' ')} style={{ width: size, height: size }}>
      <LabibAvatar
        style={face}
        size={size}
        activity={activityOf(mood)}
        {...(winking ? { state: 'wink' as const } : {})}
        {...(still ? { animate: false } : {})}
      />
      {presence ? <span className="lb-bot-dot" data-presence={presence} style={{ width: dot, height: dot }} /> : null}
    </span>
  );
}

/** True for a moment after `key` changes (not when it first has a value on mount). */
function useWink(key: number | undefined): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    if (!key) return;
    setOn(true);
    const t = setTimeout(() => setOn(false), 900);
    return () => { clearTimeout(t); setOn(false); };
  }, [key]);
  return on;
}
