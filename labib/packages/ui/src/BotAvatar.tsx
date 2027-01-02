/**
 * The face a bot wears in the window: Labib's (`@labib/avatar`), in the place of AppuBot's robot (a body wearing a visor
 * with two eyes, which is AppuBot's trademark and shows nowhere in Labib). apps/desktop/src/renderer/src/components/ui/
 * BotAvatar.tsx re-exports this, so its ~30 callers keep their props and need no edit.
 *
 * Which face: the bot's saved style (`Bot.avatarStyle`), else the one derived from its id and name (and from the colour it was
 * given, unless that is AppuBot's default orange). Something that is not a bot (the pickers' previews, a bot in an export,
 * the welcome pages) has no id, so its face is derived from what it is given, the same each time.
 *
 * What it does: the bot's mood (chat-core `botWorkMood`) becomes the face's activity (thinking, working, writing, waiting
 * for you, idle), drawn inside the face: the chat says no time at work (the owner, 2027-01-02). `still` stops the motion.
 */
import { useEffect, useRef, useState } from 'react';
import type { Bot, BotShape } from '@appubot/protocol';
import { botMood, characterKey, type BotFigure, type BotMood } from '@appubot/chat-core';
import { LabibAvatar, avatarForBot, live, withExpression, type Activity, type AvatarStyle } from '@labib/avatar';
import './ui.css';

export type BotPresence = 'working' | 'needs-you' | null;

/** A bot, or the part of one the callers have (a look in an export has a shape and a colour and no id). */
export type BotFace = Pick<Bot, 'shape' | 'color' | 'characterId'> & Partial<Pick<Bot, 'id' | 'name' | 'avatarStyle' | 'chief'>>;

/**
 * A mood as the face's activity: listening and thinking think, a tool (or work nobody can name) works, typing writes,
 * needing you waits; rest, and the joy after a turn, are idle.
 */
export function activityOf(mood: BotMood): Activity {
  switch (mood) {
    case 'listening':
    case 'thinking': return { turn: 'thinking' };
    case 'tool':
    case 'working': return { turn: 'working' };
    case 'typing': return { turn: 'writing' };
    case 'needs-you': return { waiting: true };
    default: return {};
  }
}

/** A face stays at one kind of work at least this long, so a tool that takes 200 ms doesn't flash the cog. */
export const STEADY_MS = 900;

/**
 * `value`, held while its `kind` of work changes too soon after the last change: a face (and the word beside it) stays
 * on one kind for STEADY_MS, then takes the newest. No kind (at rest, or waiting for the person) is never held: work
 * starting, ending or needing you shows at once.
 */
export function useSteady<T>(value: T, kind: string | null): T {
  const [held, setHeld] = useState(kind);
  const since = useRef(Date.now());
  const shown = useRef(value);
  const atOnce = held === null || kind === null;
  if (atOnce && held !== kind) setHeld(kind);
  useEffect(() => { since.current = Date.now(); }, [held]);
  useEffect(() => {
    if (atOnce || held === kind) return;
    const t = setTimeout(() => setHeld(kind), since.current + STEADY_MS - Date.now());
    return () => clearTimeout(t);
  }, [held, kind, atOnce]);
  if (atOnce || held === kind) shown.current = value;
  return shown.current;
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
  /** leader/chief star badge at the avatar's top-right corner, the top left while the face shows what it does (defaults to `bot?.chief`) */
  chief?: boolean;
  /** unread message count shown as a numbered badge at the avatar's bottom-right corner */
  unreadCount?: number;
  className?: string;
}) {
  const face = faceOf({ bot, shape, figure, color, happy });
  const mood = moodProp ?? botMood(presence);
  const winking = useWink(cheerKey);
  const doing = activityOf(mood);
  const activity = useSteady(doing, doing.turn ?? null);
  const isLeader = chief ?? bot?.chief ?? false;
  const showStar = isLeader && size >= 24;
  const count = unreadCount && unreadCount > 0 ? unreadCount : 0;
  const dot = Math.max(7, Math.round(size * 0.24));
  const starSize = Math.max(15, Math.round(size * 0.4));
  const starOffset = 2;
  const starCenter = starSize / 2 - starOffset;
  const starCut = Math.round(starSize * 0.54);
  // what the agent does is drawn in the top right corner, so a leader's star steps to the left one meanwhile (the phone's does too)
  const starSide = live(activity).state === 'idle' ? 'right' : 'left';
  const starX = starSide === 'right' ? `calc(100% - ${starCenter}px)` : `${starCenter}px`;
  const badgeSize = size >= 48 ? 20 : 16;
  const faceStyle = showStar
    ? {
        WebkitMaskImage: `radial-gradient(circle ${starCut}px at ${starX} ${starCenter}px, transparent 96%, #000 100%)`,
        maskImage: `radial-gradient(circle ${starCut}px at ${starX} ${starCenter}px, transparent 96%, #000 100%)`,
      }
    : undefined;
  return (
    <span className={['lb-bot', className ?? ''].filter(Boolean).join(' ')} style={{ width: size, height: size }}>
      <span className="lb-bot-face" style={faceStyle}>
        <LabibAvatar
          style={face}
          size={size}
          activity={activity}
          {...(winking ? { state: 'wink' as const } : {})}
          {...(still ? { animate: false } : {})}
        />
      </span>
      {showStar ? (
        <span key={starSide} className="lb-bot-star" style={{ width: starSize, height: starSize, top: -starOffset, [starSide]: -starOffset }} aria-hidden>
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
