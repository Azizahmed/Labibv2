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
import { cutForStar, isLeader, STAR_FROM, STAR_XML, starBox, starPlace, starSide } from '../core/leaderStar';
import { nativeSafeSvg } from '../core/nativeSvg';
import { shownManager } from '../core/rosterKept';
import { PICTURE_BOX } from '../core/sides';
import { useApp, useWords } from './hooks';

/** The face a bot wears: its saved one (`avatarStyle`, as on the desktop), else the one derived from its id and colour. */
export const faceStyleOf = (bot: Pick<Bot, 'id' | 'color'> & { name?: string; avatarStyle?: unknown }) => avatarForBot({ id: bot.id, name: bot.name, color: bot.color, avatarStyle: bot.avatarStyle as never });

/** `#rrggbb`: the colour of the bot's face (a call's ring and canvas are tinted with it). */
export const faceColourOf = (bot: Pick<Bot, 'id' | 'color'> & { name?: string; avatarStyle?: unknown }) => hex(resolveStyle(faceStyleOf(bot)).colour);

/**
 * The faces while the phone isn't connected: darker and without a state, in either theme. Dimmed by `filter`, not by
 * see-through: on a light page that would make them paler, not darker.
 */
const DIMMED: ViewStyle = { filter: [{ brightness: 0.5 }] };

/** What a screen reader says of a leader, since the star is only drawn: '' for any other bot. */
export function useLeaderWords(): (bot: { id: string; chief?: boolean } | undefined) => string {
  const { t } = useWords();
  const managerId = useApp(shownManager);
  return (bot) => (!bot ? '' : bot.id === managerId ? t('team.labibAgent') : bot.chief ? t('team.leader') : '');
}

/**
 * `leader`: whether it wears the golden star (core/leaderStar.ts); not given, Labib and every chief do. The star sits at
 * the top right in either language, as on the computer; `starEnd`: at the free end of a row of overlapping faces.
 */
export function BotFace({ bot, size = 48, activity, dimmed, leader, starEnd }: { bot: Pick<Bot, 'id' | 'color'> & { name?: string; avatarStyle?: unknown; chief?: boolean }; size?: number; activity?: Activity; dimmed?: boolean; leader?: boolean; starEnd?: boolean }) {
  const managerId = useApp(shownManager);
  const { rtl } = useWords();
  const star = (leader ?? isLeader(bot, managerId)) && size >= STAR_FROM;
  const side = starSide(rtl, starEnd);
  const state = live(dimmed ? {} : activity ?? {}).state;
  const xml = useMemo(() => {
    const id = safeId(`f-${bot.id}-${state}`);
    const face = nativeSafeSvg(styleSvg(faceStyleOf(bot), { id, state, framed: false }));
    return star ? cutForStar(face, size, `${id}-star-${size}`, side) : face;
  }, [bot.id, bot.name, bot.color, bot.avatarStyle, state, star, size, side]); // eslint-disable-line react-hooks/exhaustive-deps
  const box = starBox(size);
  return (
    <View style={[PICTURE_BOX, { width: size, height: size }]} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <View style={dimmed && DIMMED}><SvgXml xml={xml} width={size} height={size} /></View>
      {star ? (
        // dimmed by itself: the face's dimming would cut off what stands out over its corner
        <View pointerEvents="none" style={[starPlace(size, side), dimmed && DIMMED]}>
          <SvgXml xml={STAR_XML} width={box.size} height={box.size} />
        </View>
      ) : null}
    </View>
  );
}
