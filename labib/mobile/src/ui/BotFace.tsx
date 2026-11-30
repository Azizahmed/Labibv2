/**
 * A bot's face. @labib/avatar makes the SVG (the same faces as the desktop: `avatarForBot` chooses the face a bot
 * wears, `styleSvg` draws it); the phone draws that markup with react-native-svg. The faces' motion on the desktop is
 * CSS, which a phone does not run, so here the state (working, waiting, unread...) shows as the face's own state drawing.
 * The markup goes through `nativeSafeSvg` first: react-native-svg aborts the app on a filter it can't draw.
 */
import { useMemo } from 'react';
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { avatarForBot, live, safeId, styleSvg, type Activity } from '@labib/avatar';
import type { Bot } from '@appubot/protocol';
import { nativeSafeSvg } from '../core/nativeSvg';

export function BotFace({ bot, size = 48, activity }: { bot: Pick<Bot, 'id' | 'color'> & { avatarStyle?: unknown }; size?: number; activity?: Activity }) {
  const state = live(activity ?? {}).state;
  // the face it wears (`avatarStyle`: picked on the desktop, or a hired starter's), else the one derived from its id
  const xml = useMemo(() => nativeSafeSvg(styleSvg(avatarForBot({ id: bot.id, color: bot.color, avatarStyle: bot.avatarStyle }), { id: safeId(`f-${bot.id}-${state}`), state, framed: true })), [bot.id, bot.color, bot.avatarStyle, state]);
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <SvgXml xml={xml} width={size} height={size} />
    </View>
  );
}
