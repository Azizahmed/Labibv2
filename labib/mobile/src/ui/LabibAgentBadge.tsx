/**
 * Labib's own agent on the phone (the owner, item 49): the Office manager, named Labib, wears Labib's mark beside its
 * name in the team, the chats list, the chat's header and its settings, as on the computer. Which bot it is comes from
 * the computer (`SystemInfo.officeManagerId`), never from a name; a cloud computer has none.
 */
import { View } from 'react-native';
import { SvgXml } from 'react-native-svg';
import { markSvg } from '@labib/brand';
import { useApp, useWords } from './hooks';

/** the mark as react-native-svg draws it: no title or role (the View below says what it is) */
const MARK = markSvg.replace(/<title>.*?<\/title>/, '').replace(/ role="img" aria-label="[^"]*"/, '');

/** whether this bot is Labib's own agent on the computer on screen */
export function useLabibAgent(botId: string | undefined): boolean {
  const managerId = useApp((m) => m.data.system?.officeManagerId);
  return !!botId && !!managerId && botId === managerId;
}

/** the badge beside a bot's name, or nothing for any other bot */
export function LabibAgentBadge({ botId, size = 14 }: { botId: string | undefined; size?: number }) {
  const { t } = useWords();
  if (!useLabibAgent(botId)) return null;
  return (
    <View accessible accessibilityRole="image" accessibilityLabel={t('team.labibAgent')} style={{ marginStart: 4, flexShrink: 0 }}>
      <SvgXml xml={MARK} width={size} height={size} />
    </View>
  );
}
