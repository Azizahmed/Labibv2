/**
 * A bot's multiple-choice question (`ask_user`), as the desktop's QuestionCard: who asks, the question, and its
 * options as big buttons; the composer can answer in words too. Answered, it is one quiet line.
 */
import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import type { Question } from '../../core/chatView';
import { answerQuestion } from '../../platform/app';
import { haptics } from '../../platform/haptics';
import { useWords } from '../hooks';
import { Icon } from '../Icon';
import { AppText, Button } from '../kit';
import { makeStyles, radius, space, useTheme } from '../theme';

export function QuestionCard({ question, botName, expired = false }: { question: Question; botName: string; expired?: boolean }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [chose, setChose] = useState<string | null>(null);
  // LABIB: the computer no longer has the question (Labib restarted since): the card says where to write instead
  const [gone, setGone] = useState(false);
  const pick = (o: string) => {
    haptics.success();
    setChose(o);
    void answerQuestion(question.id, o).then((r) => { if (r === 'gone') { setChose(null); setGone(true); } });
  };
  if (question.answered || chose) {
    return (
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingVertical: space.xs }}>
        <Icon name="check" size={15} color={c.success} strokeWidth={2.4} />
        <AppText size="small" tone="muted">{t('chat.question.answered')}</AppText>
        <AppText size="small" weight="medium" auto numberOfLines={2} style={{ flex: 1 }}>{question.answer ?? chose}</AppText>
      </View>
    );
  }
  return (
    <View style={s.card}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        <View style={s.icon}><Icon name="help" size={17} color={c.fg} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText size="note" tone="muted">{t(expired || gone ? 'form.asked' : 'form.asks', { bot: botName })}</AppText>
          <AppText weight="semibold" auto own>{question.text}</AppText>
        </View>
      </View>
      {gone ? <AppText size="note" tone="muted">{t('chat.question.gone')}</AppText> : expired ? <AppText size="note" tone="muted">{t('form.expired')}</AppText> : (
        <View style={{ gap: space.sm }}>
          {question.options.map((o) => (
            <Button key={o} variant="secondary" label={o} own onPress={() => pick(o)} style={{ justifyContent: 'flex-start' }} />
          ))}
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  card: {
    alignSelf: 'stretch', gap: space.md, paddingHorizontal: space.lg, paddingVertical: 14, borderRadius: radius.card, backgroundColor: t.c.raised,
    borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
    ...(t.scheme === 'light' ? { shadowColor: t.c.shadow, shadowOpacity: 0.07, shadowRadius: 12, shadowOffset: { width: 0, height: 3 }, elevation: 2 } : {}),
  },
  icon: { width: 34, height: 34, borderRadius: radius.controlLg, backgroundColor: t.c.surface2, alignItems: 'center', justifyContent: 'center', marginTop: 2 },
}));
