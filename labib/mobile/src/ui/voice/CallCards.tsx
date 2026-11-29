/**
 * What the bot waits on during a call, above the controls (the desktop's VoiceCards): its open questions and forms
 * (core/voice/voiceCards.ts `openCards`) and every approval of the bot (ui/ApprovalCard.tsx, the phone's own), so the
 * call never has to end to answer them. A question's options are buttons; a plain form is filled in here; a card only
 * the computer can take (a secret, a file, a Vault item, an app to connect) says so.
 */
import { useMemo, useState } from 'react';
import { Pressable, StyleSheet, Switch, TextInput, View } from 'react-native';
import type { Bot, FormField, Message } from '@appubot/protocol';
import { cards as approvalCards } from '../../core/approvals';
import { botApprovals, formMissing, openCards, phoneCanFill, type OpenCard } from '../../core/voice/voiceCards';
import { answerQuestion, callComputer } from '../../platform/app';
import { ApprovalCard } from '../ApprovalCard';
import { useApp, useWords } from '../hooks';
import { AppText, Button, Card } from '../kit';
import { color, font, radius, space } from '../theme';

type Value = string | string[] | boolean;

function Field({ f, value, onChange }: { f: FormField; value: Value | undefined; onChange: (v: Value) => void }) {
  const { t } = useWords();
  const label = <AppText size="small" weight="medium" auto>{f.label}{f.required ? ' *' : ''}</AppText>;
  const hint = f.hint ? <AppText size="tiny" tone="dim" auto>{f.hint}</AppText> : null;
  if (f.type === 'toggle') {
    return (
      <View style={styles.row}>
        <View style={{ flex: 1 }}>{label}{hint}</View>
        <Switch value={value === true} onValueChange={onChange} trackColor={{ true: color.accent, false: color.line }} />
      </View>
    );
  }
  if (f.type === 'choice' || f.type === 'multichoice' || f.type === 'rating') {
    const options = f.type === 'rating' ? Array.from({ length: f.max ?? 5 }, (_, i) => String(i + 1)) : f.options;
    const picked = Array.isArray(value) ? value : typeof value === 'string' ? [value] : [];
    const pick = (o: string) => {
      if (f.type === 'multichoice') onChange(picked.includes(o) ? picked.filter((x) => x !== o) : [...picked, o]);
      else onChange(o);
    };
    return (
      <View style={{ gap: space.xs }}>
        {label}{hint}
        <View style={styles.chips}>
          {options.map((o) => (
            <Pressable key={o} accessibilityRole="button" accessibilityState={{ selected: picked.includes(o) }} onPress={() => pick(o)} style={[styles.chip, picked.includes(o) && { backgroundColor: color.accent, borderColor: color.accent }]}>
              <AppText size="small" style={{ color: picked.includes(o) ? color.onAccent : color.text }}>{o}</AppText>
            </Pressable>
          ))}
        </View>
        {f.type === 'choice' && !options.length ? <AppText size="tiny" tone="dim">{t('voice.cards.computer')}</AppText> : null}
      </View>
    );
  }
  return (
    <View style={{ gap: space.xs }}>
      {label}{hint}
      <TextInput
        value={typeof value === 'string' ? value : ''}
        onChangeText={onChange}
        placeholder={f.placeholder}
        placeholderTextColor={color.faint}
        multiline={f.type === 'longtext'}
        keyboardType={f.type === 'number' ? 'numeric' : f.type === 'email' ? 'email-address' : f.type === 'phone' ? 'phone-pad' : f.type === 'url' ? 'url' : 'default'}
        style={[styles.input, f.type === 'longtext' && { minHeight: 80 }]}
        accessibilityLabel={f.label}
      />
    </View>
  );
}

function FormCard({ card, botName }: { card: OpenCard; botName: string }) {
  const { t } = useWords();
  const part = card.part;
  const fields = part.form?.fields ?? [];
  const [values, setValues] = useState<Record<string, Value>>(() => Object.fromEntries(fields.flatMap((f) => (f.value !== undefined ? [[f.id, f.type === 'toggle' ? f.value === 'true' : f.value]] : []))));
  const [busy, setBusy] = useState<'send' | 'decline' | null>(null);
  const [missing, setMissing] = useState(false);
  const send = async (decline: boolean) => {
    if (!decline && formMissing(part, values).length) { setMissing(true); return; }
    setBusy(decline ? 'decline' : 'send');
    await callComputer('chat.answerForm', { questionId: part.questionId, values: decline ? {} : values, ...(decline ? { decline: true } : {}) }).catch(() => undefined);
    setBusy(null);
  };
  return (
    <Card style={{ gap: space.md }}>
      <AppText size="tiny" tone="dim">{botName}</AppText>
      <AppText weight="semibold" auto>{part.question}</AppText>
      {phoneCanFill(part) ? (
        <>
          {fields.map((f) => <Field key={f.id} f={f} value={values[f.id]} onChange={(v) => { setMissing(false); setValues((cur) => ({ ...cur, [f.id]: v })); }} />)}
          {missing ? <AppText size="small" tone="danger">{t('voice.form.required')}</AppText> : null}
          <View style={{ flexDirection: 'row', gap: space.sm }}>
            <Button style={{ flex: 1 }} label={part.form?.submit || t('common.send')} busy={busy === 'send'} disabled={!!busy} onPress={() => void send(false)} />
            <Button style={{ flex: 1 }} variant="ghost" label={t('voice.form.decline')} busy={busy === 'decline'} disabled={!!busy} onPress={() => void send(true)} />
          </View>
        </>
      ) : <AppText size="small" tone="dim">{t('voice.cards.computer')}</AppText>}
    </Card>
  );
}

function QuestionCard({ card, botName }: { card: OpenCard; botName: string }) {
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <Card style={{ gap: space.sm }}>
      <AppText size="tiny" tone="dim">{botName}</AppText>
      <AppText weight="semibold" auto>{card.part.question}</AppText>
      {card.part.options.map((o) => (
        <Button key={o} variant="secondary" label={o} busy={busy === o} disabled={!!busy} onPress={() => { setBusy(o); void answerQuestion(card.part.questionId, o).finally(() => setBusy(null)); }} />
      ))}
    </Card>
  );
}

const NONE: Message[] = [];

/** The cards and approvals that wait on you in this call; null when nothing does. */
export function CallCards({ bot, threadId }: { bot: Bot; threadId: string | null }) {
  const { t } = useWords();
  const messages = useApp((m) => (threadId ? m.data.messages[threadId] : undefined)) ?? NONE;
  const pending = useApp((m) => m.data.pending);
  const bots = useApp((m) => m.data.bots);
  const open = useMemo(() => openCards(messages), [messages]);
  const approvals = useMemo(() => approvalCards(botApprovals(pending, bot.id), bots), [pending, bot.id, bots]);
  if (!open.length && !approvals.length) return null;
  return (
    <View style={{ gap: space.md }} accessibilityLabel={t('voice.cards', { name: bot.name })}>
      <AppText size="small" weight="semibold" tone="dim">{t('voice.cards', { name: bot.name })}</AppText>
      {approvals.map((c) => <ApprovalCard key={c.id} card={c} />)}
      {open.map((c) => (c.part.form ? <FormCard key={c.part.questionId} card={c} botName={bot.name} /> : <QuestionCard key={c.part.questionId} card={c} botName={bot.name} />))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  chip: { borderWidth: 1, borderColor: color.line, borderRadius: radius.pill, paddingHorizontal: space.md, paddingVertical: space.xs },
  input: { minHeight: 44, paddingHorizontal: space.md, paddingVertical: space.sm, color: color.text, backgroundColor: color.sunken, borderRadius: radius.md, fontFamily: font.regular, fontSize: 15, textAlign: 'auto' },
});
