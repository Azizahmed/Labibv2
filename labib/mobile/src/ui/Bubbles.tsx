/** What a chat draws: the person's bubble, the bot's reply (its words, its steps folded to one line, a question), a notice. */
import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import { stepsTally, type Row, type RoomRow, type Step } from '../core/chatView';
import { answerQuestion, retrySend } from '../platform/app';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Button, Dot } from './kit';
import { Markdown } from './Markdown';
import { color, radius, space } from './theme';

function Files({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs }}>
      {names.map((n, i) => (
        <View key={i} style={styles.file}><AppText size="tiny" tone="dim" numberOfLines={1}>📎 {n}</AppText></View>
      ))}
    </View>
  );
}

function StepsLine({ steps }: { steps: Step[] }) {
  const [open, setOpen] = useState(false);
  const { t, tn } = useWords();
  const tally = stepsTally(steps);
  const label = tally.running ? t('chat.steps.working') : tn('chat.steps', tally.count);
  return (
    <View style={styles.steps}>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={styles.stepsHead} hitSlop={6}>
        {tally.running ? <ActivityIndicator size="small" color={color.accentHi} /> : <Icon name="tool" size={14} color={color.faint} />}
        <AppText size="small" tone="dim" style={{ flex: 1 }}>{label}{tally.failed ? ` · ${tn('chat.steps.failed', tally.failed)}` : ''}</AppText>
        <Icon name={open ? 'chevron-left' : 'chevron-right'} size={14} color={color.faint} />
      </Pressable>
      {open ? steps.map((s) => (
        <View key={s.id} style={styles.step}>
          <Dot tone={s.status === 'failed' ? 'danger' : s.status === 'running' ? 'accent' : 'ok'} />
          {/* a tool's own sentence: the agent's words and paths, which read left to right */}
          <AppText size="small" tone="dim" numberOfLines={2} style={{ flex: 1, textAlign: 'left', writingDirection: 'ltr' }}>{s.text}</AppText>
        </View>
      )) : null}
    </View>
  );
}

export function RowView({ row }: { row: Row }) {
  const { t } = useWords();
  if (row.kind === 'notice') {
    return <AppText size="small" tone={row.level === 'error' ? 'danger' : 'dim'} style={{ textAlign: 'center', paddingHorizontal: space.xl }}>{row.text}</AppText>;
  }
  if (row.kind === 'user') {
    return (
      <View style={styles.mineWrap}>
        <View style={[styles.mine, row.state === 'sending' && { opacity: 0.7 }]}>
          {row.text ? <AppText auto selectable>{row.text}</AppText> : null}
          <Files names={row.files} />
        </View>
        {row.state === 'failed' ? (
          <Pressable accessibilityRole="button" onPress={() => void retrySend(row.id)} hitSlop={8}>
            <AppText size="tiny" tone="danger">{t('chat.notSent')} · <AppText size="tiny" weight="semibold" tone="danger">{t('chat.tryAgain')}</AppText></AppText>
          </Pressable>
        ) : null}
      </View>
    );
  }
  return (
    <View style={styles.bot}>
      {row.from ? <AppText size="tiny" tone="faint">{row.from}</AppText> : null}
      {row.steps.length ? <StepsLine steps={row.steps} /> : null}
      {row.text ? <Markdown text={row.text} /> : null}
      {row.working && !row.steps.length ? <AppText tone="dim" size="small">{t('chat.working')}</AppText> : null}
      <Files names={row.files} />
      {row.question && !row.question.answered ? (
        <View style={{ gap: space.sm }}>
          <AppText weight="semibold" auto>{row.question.text}</AppText>
          {row.question.options.map((o) => <Button key={o} variant="secondary" label={o} onPress={() => void answerQuestion(row.question!.id, o)} />)}
        </View>
      ) : null}
      {row.error !== undefined ? <AppText size="small" tone="danger" auto>{row.error ? `${t('chat.failed')}: ${row.error}` : t('chat.failed')}</AppText> : null}
      {row.stopped ? <AppText size="tiny" tone="faint">{t('chat.stopped')}</AppText> : null}
    </View>
  );
}

export function RoomView({ row }: { row: RoomRow }) {
  if (row.author === 'system') return <AppText size="small" tone="dim" style={{ textAlign: 'center' }}>{row.text}</AppText>;
  if (row.author === 'you') {
    return (
      <View style={styles.mineWrap}>
        <View style={[styles.mine, row.sending && { opacity: 0.7 }]}><AppText auto selectable>{row.text}</AppText></View>
      </View>
    );
  }
  return (
    <View style={styles.bot}>
      <AppText size="tiny" weight="semibold" tone="accent">{row.name}</AppText>
      <Markdown text={row.text} />
    </View>
  );
}

const styles = StyleSheet.create({
  mineWrap: { alignItems: 'flex-end', gap: 2 },
  mine: { maxWidth: '86%', backgroundColor: color.mine, borderRadius: radius.lg, paddingHorizontal: space.lg, paddingVertical: space.md, gap: space.sm },
  bot: { maxWidth: '96%', gap: space.sm },
  steps: { backgroundColor: color.raised, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: space.sm, gap: space.sm },
  stepsHead: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  file: { backgroundColor: color.sunken, borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 2, maxWidth: 220 },
});
