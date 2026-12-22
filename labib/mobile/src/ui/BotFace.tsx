/**
 * A bot's face. @labib/avatar makes the SVG (the same faces as the desktop: `avatarForBot` chooses the face a bot
 * wears, `styleSvg` draws it); the phone draws that markup with react-native-svg. The faces' motion on the desktop is
 * CSS, which a phone does not run, so here the state (working, waiting, unread...) shows as the face's own state drawing.
 * The markup goes through `nativeSafeSvg` first: react-native-svg aborts the app on a filter it can't draw.
 */
import { useMemo } from 'react';
import { View, type ViewStyle } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { avatarForBot, hex, live, resolveStyle, safeId, styleSvg, type Activity } from '@labib/avatar';
import type { Bot } from '@appubot/protocol';
import { nativeSafeSvg } from '../core/nativeSvg';

/** The face a bot wears: its saved one (`avatarStyle`, as on the desktop), else the one derived from its id and colour. */
export const faceStyleOf = (bot: Pick<Bot, 'id' | 'color'> & { avatarStyle?: unknown }) => avatarForBot({ id: bot.id, color: bot.color, avatarStyle: bot.avatarStyle as never });

/** `#rrggbb`: the colour of the bot's face (a call's ring and canvas are tinted with it). */
export const faceColourOf = (bot: Pick<Bot, 'id' | 'color'> & { avatarStyle?: unknown }) => hex(resolveStyle(faceStyleOf(bot)).colour);

/**
 * The faces while the phone isn't connected: darker and without a state, in either theme. Dimmed by `filter`, not by
 * see-through: on a light page that would make them paler, not darker.
 */
const DIMMED: ViewStyle = { filter: [{ brightness: 0.5 }] };

export function BotFace({ bot, size = 48, activity, dimmed }: { bot: Pick<Bot, 'id' | 'color'> & { avatarStyle?: unknown }; size?: number; activity?: Activity; dimmed?: boolean }) {
  const state = live(dimmed ? {} : activity ?? {}).state;
  const xml = useMemo(() => nativeSafeSvg(styleSvg(faceStyleOf(bot), { id: safeId(`f-${bot.id}-${state}`), state, framed: false })), [bot.id, bot.color, bot.avatarStyle, state]); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <View style={[{ width: size, height: size }, dimmed && DIMMED]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  );
}
