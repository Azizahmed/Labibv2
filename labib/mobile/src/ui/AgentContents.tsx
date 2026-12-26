/**
 * What a shared agent carries, in full: its face, name and description, its instructions and every file of its
 * skills as text. The sharer also sees what was left out of its skills and what never goes; the receiver sees it all
 * before Add (labib/mobile app/agent). The desktop's is @labib/ui `agentShare` AgentContentsView.
 */
import { View } from 'react-native';
import type { AgentShareContents, AgentSharePreview } from '@appubot/protocol';
import { BotFace } from './BotFace';
import { useWords } from './hooks';
import { AppText } from './kit';
import { sizeText } from './Media';
import { makeStyles, radius, space, useTheme } from './theme';

/** a stand-in bot for the face of an agent that isn't one of yours (yet) */
export const faceOfShared = (p: Pick<AgentSharePreview, 'name' | 'avatarStyle'>) => ({ id: `shared_${p.name}`, name: p.name, color: '', avatarStyle: p.avatarStyle });

export function AgentContents({ contents, sharer }: { contents: AgentSharePreview & Partial<Pick<AgentShareContents, 'leftOut'>>; sharer?: boolean }) {
  const { t, lang } = useWords();
  const s = useStyles();
  const { font } = useTheme();
  const mono = { fontFamily: font.mono, writingDirection: 'ltr', textAlign: 'left' } as const;
  return (
    <View style={{ gap: space.lg }}>
      <View style={s.head}>
        <BotFace bot={faceOfShared(contents)} size={64} />
        <View style={{ flex: 1, gap: 2 }}>
          <AppText weight="bold" size="heading" auto numberOfLines={2}>{contents.name}</AppText>
          {contents.job ? <AppText tone="muted" auto numberOfLines={4}>{contents.job}</AppText> : null}
        </View>
      </View>

      {sharer && contents.leftOut?.length ? (
        <View style={[s.box, s.warn]}>
          <AppText size="small" weight="semibold">{t('agentShare.leftOut')}</AppText>
          {contents.leftOut.map((l) => (
            <AppText key={l.path} size="note" tone="fg2">
              <AppText size="note" style={mono}>{l.path}</AppText>{` · ${t(`agentShare.leftOut.${l.reason}`)}`}
            </AppText>
          ))}
        </View>
      ) : null}
      {sharer ? (
        <View style={{ gap: 2 }}>
          <AppText size="small" weight="semibold" tone="muted">{t('agentShare.never')}</AppText>
          <AppText size="small" tone="muted">{t('agentShare.never.list')}</AppText>
        </View>
      ) : null}

      <View style={{ gap: space.xs }}>
        <AppText size="small" weight="semibold" tone="muted">{t('agentShare.instructions')}</AppText>
        <View style={s.box}>
          {contents.instructions.trim()
            ? <AppText size="small" selectable style={mono}>{contents.instructions}</AppText>
            : <AppText size="small" tone="muted">{t('agentShare.noInstructions')}</AppText>}
        </View>
      </View>

      <View style={{ gap: space.xs }}>
        <AppText size="small" weight="semibold" tone="muted">{t('agentShare.skills')}</AppText>
        {!contents.skills.length ? <AppText size="small" tone="muted">{t('agentShare.noSkills')}</AppText> : null}
        {contents.skills.map((sk) => (
          <View key={sk.name} style={[s.box, { gap: space.sm }]}>
            <View style={{ gap: 2 }}>
              <AppText weight="semibold" auto>{sk.name}</AppText>
              {sk.description ? <AppText size="small" tone="muted" auto>{sk.description}</AppText> : null}
            </View>
            {sk.files.map((f) => (
              <View key={f.path} style={{ gap: 4 }}>
                <AppText size="note" tone="muted" style={mono}>{f.path}</AppText>
                {f.text !== undefined
                  ? <View style={s.file}><AppText size="note" selectable style={mono}>{f.text}</AppText></View>
                  : <AppText size="note" tone="muted">{t('agentShare.notText', { size: sizeText(f.bytes, lang) })}</AppText>}
              </View>
            ))}
          </View>
        ))}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ c }) => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  box: { backgroundColor: c.raised, borderRadius: radius.card, padding: space.md, gap: space.xs, borderWidth: 1.5, borderColor: c.hairline },
  warn: { borderColor: c.warning },
  file: { backgroundColor: c.bg, borderRadius: radius.card, padding: space.sm, borderWidth: 1, borderColor: c.hairline },
}));
