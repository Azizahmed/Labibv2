/**
 * A lesson, or a skill, the agent wants to keep and nothing of which is written yet (@labib/learning), in the chat: the
 * person's own words it comes from (a skill: its steps, and the ones it would replace), and Keep, Edit and Discard. As
 * the desktop's `Suggestion` (labib/packages/ui/src/Learning.tsx).
 */
import { useEffect, useState } from 'react';
import { ScrollView, View } from 'react-native';
import type { LearnedItem } from '@appubot/protocol';
import type { LearnedLine } from '../core/learned';
import { answerLearned, readLearned } from '../platform/app';
import { haptics } from '../platform/haptics';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Button, Field } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

export function LearnedSuggestion({ learned }: { learned: LearnedLine }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [proposal, setProposal] = useState<LearnedItem['proposal']>();
  const [draft, setDraft] = useState<string | null>(null);
  const [busy, setBusy] = useState<'keep' | 'discard' | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const { id, skill, lesson, quote } = learned;
  useEffect(() => {
    let gone = false;
    if (skill) void readLearned(id).then((item) => { if (!gone) setProposal(item?.proposal); });
    return () => { gone = true; };
  }, [skill, id, lesson]);

  const answer = async (a: 'keep' | 'discard') => {
    haptics.tick();
    setBusy(a);
    setFailed(null);
    const r = await answerLearned(id, a, a === 'keep' && draft !== null ? draft : undefined);
    setBusy(null);
    if (!r.ok) setFailed(r.message ?? t('chat.learned.answerFailed'));
  };
  return (
    <View style={s.box}>
      <View style={s.head}>
        <Icon name="sparkle" size={14} color={c.accentStrong} />
        <AppText size="note" weight="semibold" tone="muted">{t(!skill ? 'chat.learned.suggested' : proposal?.before ? 'chat.learned.suggestedChange' : 'chat.learned.suggestedSkill')}</AppText>
      </View>
      {draft === null || skill ? <AppText size="small" auto>{lesson}</AppText> : null}
      {quote && draft === null ? <AppText size="note" tone="muted" auto>{t('chat.learned.quote', { quote })}</AppText> : null}
      {draft !== null ? (
        <Field multiline autoFocus value={draft} onChangeText={setDraft} accessibilityLabel={t('chat.learned.editLabel')} {...(skill ? { style: { maxHeight: 220 } } : {})} />
      ) : proposal ? (
        <>
          {proposal.before ? <Steps label={t('chat.learned.now')} text={proposal.before.body} /> : null}
          <Steps {...(proposal.before ? { label: t('chat.learned.after') } : {})} text={proposal.body} />
        </>
      ) : null}
      <View style={s.actions}>
        <Button size="sm" haptic={false} label={t('chat.learned.keep')} busy={busy === 'keep'} disabled={!!busy || (draft !== null && !draft.trim())} onPress={() => void answer('keep')} />
        {draft !== null ? <Button size="sm" variant="ghost" label={t('common.cancel')} disabled={!!busy} onPress={() => setDraft(null)} /> : (
          <>
            <Button size="sm" variant="secondary" label={t('chat.learned.edit')} disabled={!!busy || (skill && !proposal)} onPress={() => setDraft(skill ? proposal?.body ?? '' : lesson)} />
            <Button size="sm" variant="ghost" haptic={false} label={t('chat.learned.discard')} busy={busy === 'discard'} disabled={!!busy} onPress={() => void answer('discard')} />
          </>
        )}
      </View>
      {failed ? <AppText size="note" tone="danger" auto>{failed}</AppText> : null}
    </View>
  );
}

function Steps({ label, text }: { label?: string; text: string }) {
  const s = useStyles();
  return (
    <View style={{ gap: 3 }}>
      {label ? <AppText size="note" weight="semibold" tone="muted">{label}</AppText> : null}
      <ScrollView style={s.steps} nestedScrollEnabled><AppText size="note" tone="fg2" auto>{text}</AppText></ScrollView>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  box: { alignSelf: 'stretch', gap: space.sm, padding: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.accentSoft },
  head: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  steps: { maxHeight: 160, borderRadius: radius.sm, backgroundColor: t.c.surface2, padding: space.sm },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
}));
