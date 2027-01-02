/**
 * What agents are doing, on screen (core/doing.ts): read from the model and held a moment so nothing flashes, drawn as
 * the agent's face with a short word beside it, and said once to a screen reader.
 */
import { useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { AccessibilityInfo, Platform, Text, View } from 'react-native';
import type { Bot } from '@appubot/protocol';
import { CHAT_SIDES as side } from '../core/chatSides';
import { activityOf, doingWords, holdNows, newLines, type Now, type Shown } from '../core/doing';
import type { Model } from '../platform/app';
import { BotFace } from './BotFace';
import { useApp, useWords } from './hooks';
import { AppText } from './kit';
import { space } from './theme';

/** What each agent `select` names is doing (by whatever key it gives them), each state held a moment (`holdNows`). */
export function useNows(select: (m: Model) => Record<string, Now>): Readonly<Record<string, Now>> {
  // as text, so a screen is drawn again only when what is shown changes, not on every word of a reply
  const json = useApp((m) => JSON.stringify(select(m)));
  const shown = useRef<Shown>({});
  const [tick, again] = useReducer((n: number) => n + 1, 0);
  const held = useMemo(() => holdNows(shown.current, JSON.parse(json) as Record<string, Now>, Date.now()), [json, tick]);
  shown.current = held.shown;
  useEffect(() => {
    if (!held.wake) return;
    const timer = setTimeout(again, held.wake);
    return () => clearTimeout(timer);
  }, [held]);
  return useMemo(() => Object.fromEntries(Object.entries(held.shown).map(([who, s]) => [who, s.now])), [held]);
}

/** Beside the reply being written: the agent's face showing what it does, its name when given, and the word. */
export function NowLine({ bot, name, color, leader, now }: { bot?: Pick<Bot, 'id' | 'color'>; name?: string; color?: string; leader?: boolean; now: Now }) {
  const { lang } = useWords();
  return (
    <View style={{ flexDirection: side.row, alignItems: 'center', gap: space.sm, minHeight: 32, maxWidth: '100%' }}>
      {bot ? <BotFace bot={bot} size={32} activity={activityOf(now.doing)} {...(leader === undefined ? {} : { leader })} /> : null}
      {name ? <AppText size="small" weight="semibold" numberOfLines={1} auto style={[{ flexShrink: 1 }, color ? { color } : null]}>{name}</AppText> : null}
      <AppText size="small" tone="muted" numberOfLines={1} auto style={{ flexShrink: 1 }}>{doingWords(now, lang)}</AppText>
    </View>
  );
}

/**
 * Says each change to a screen reader once, politely: Android by its live region, iOS by an announcement. Always on the
 * screen (empty while nothing runs), so the first change is heard too.
 */
export function Announce({ lines }: { lines: readonly string[] }) {
  const before = useRef<readonly string[]>([]);
  const [news, setNews] = useState('');
  const all = lines.join('\n');
  useEffect(() => {
    const said = newLines(before.current, lines);
    before.current = lines;
    if (!lines.length) setNews('');
    if (!said) return;
    setNews(said);
    if (Platform.OS === 'ios') AccessibilityInfo.announceForAccessibilityWithOptions(said, { queue: true });
  }, [all]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View accessibilityLiveRegion="polite" style={{ position: 'absolute', width: 1, height: 1, overflow: 'hidden' }}>
      <Text style={{ color: 'transparent' }}>{news}</Text>
    </View>
  );
}
