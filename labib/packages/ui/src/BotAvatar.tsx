/**
 * The face a bot wears in the window: Labib's (`@labib/avatar`), in the place of AppuBot's robot (a body wearing a visor
 * with two eyes, which is AppuBot's trademark and shows nowhere in Labib). apps/desktop/src/renderer/src/components/ui/
 * BotAvatar.tsx re-exports this, so its ~30 callers keep their props and need no edit.
 *
 * Which face: the bot's saved style (`Bot.avatarStyle`), else the one derived from its id and name (and from the colour it was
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
export type BotFace = Pick<Bot, 'shape' | 'color' | 'characterId'> & Partial<Pick<Bot, 'id' | 'name' | 'avatarStyle' | 'chief'>>;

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
    face = avatarForBot({ id: fromBot.id, name: fromBot.name, avatarStyle: fromBot.avatarStyle, color: color ?? fromBot.color });
  } else {
    const what = figure ?? shape ?? bot?.shape ?? 'circle';
    const slug = `look:${typeof what === 'string' ? what : characterKey(what)}:${(color ?? bot?.color ?? '').toLowerCase()}`;
    face = avatarForBot({ id: slug, color: color ?? bot?.color });
  }
  return happy ? withExpression(face, 'happy') : face;
}

export function BotAvatar({ bot, shape, figure, color, size = 32, presence, mood: moodProp, still, cheerKey, happy, chief, unreadCount, className }: FaceInput & {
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
  /** leader/chief star badge at the avatar's top-right corner (defaults to `bot?.chief`) */
  chief?: boolean;
  /** unread message count shown as a numbered badge at the avatar's bottom-right corner */
  unreadCount?: number;
  className?: string;
}) {
  const face = faceOf({ bot, shape, figure, color, happy });
  const mood = moodProp ?? botMood(presence);
  const winking = useWink(cheerKey);
  const isLeader = chief ?? bot?.chief ?? false;
  const showStar = isLeader && size >= 24;
  const count = unreadCount && unreadCount > 0 ? unreadCount : 0;
  const dot = Math.max(7, Math.round(size * 0.24));
  const starSize = Math.max(15, Math.round(size * 0.4));
  const starOffset = 2;
  const starCenter = starSize / 2 - starOffset;
  const starCut = Math.round(starSize * 0.54);
  const badgeSize = size >= 48 ? 20 : 16;
  const faceStyle = showStar
    ? {
        WebkitMaskImage: `radial-gradient(circle ${starCut}px at calc(100% - ${starCenter}px) ${starCenter}px, transparent 96%, #000 100%)`,
        maskImage: `radial-gradient(circle ${starCut}px at calc(100% - ${starCenter}px) ${starCenter}px, transparent 96%, #000 100%)`,
      }
    : undefined;
  return (
    <span className={['lb-bot', className ?? ''].filter(Boolean).join(' ')} style={{ width: size, height: size }}>
      <span className="lb-bot-face" style={faceStyle}>
        <LabibAvatar
          style={face}
          size={size}
          activity={activityOf(mood)}
          {...(winking ? { state: 'wink' as const } : {})}
          {...(still ? { animate: false } : {})}
        />
      </span>
      {showStar ? (
        <span className="lb-bot-star" style={{ width: starSize, height: starSize, top: -starOffset, right: -starOffset }} aria-hidden>
          <svg viewBox="0 0 24 24" width="84%" height="84%" aria-hidden>
            <defs>
              <linearGradient id="lb-star-gold" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#FFE575" />
                <stop offset="55%" stopColor="#F5B82E" />
                <stop offset="100%" stopColor="#D68608" />
              </linearGradient>
            </defs>
            <path
              fill="url(#lb-star-gold)"
              stroke="#B86D04"
              strokeWidth="0.7"
              strokeLinejoin="round"
              d="M12 2.4l2.82 5.72 6.31.92-4.56 4.45 1.08 6.28L12 16.8l-5.65 2.97 1.08-6.28-4.56-4.45 6.31-.92L12 2.4z"
            />
          </svg>
        </span>
      ) : null}
      {count > 0 ? (
        <span
          className="lb-bot-unread"
          style={{ minWidth: badgeSize, height: badgeSize, fontSize: size >= 48 ? 11 : 10 }}
          aria-label={`${count}`}
        >
          {count > 99 ? '99+' : count}
        </span>
      ) : presence ? (
        <span className="lb-bot-dot" data-presence={presence} style={{ width: dot, height: dot }} />
      ) : null}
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
