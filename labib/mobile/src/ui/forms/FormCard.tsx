/**
 * A bot's form card on the phone, as the desktop's FormCard (apps/desktop/.../chat/FormCard.tsx): `ask_form`'s fields
 * (text, long text, number, email, web address, phone, date, time, a choice, several choices, a toggle, a rating, a
 * one-time code), and the Allow cards for a routine, a bot or a goal, answered here with `chat.answerForm`. What only
 * the computer may take (a secret, a file, an app to connect, a Telegram token, a new Vault item) says so and can be
 * declined here; a Vault card with items already saved lets the person pick one.
 *
 * Self-contained (it sends its own answer), so the voice call screen shows the same card over its controls:
 *
 *   import { FormCard } from '../src/ui/forms';
 *   <FormCard part={questionPart} botName={bot.name} expired={false} />
 */
import { useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { codeLength, formChangeRows, formTitle, ratingMax } from '@appubot/chat-core';
import type { FormField, FormValue, QuestionForm } from '@appubot/protocol';
import {
  answerValues, answeredRows, cleanCode, formIssues, formMode, isAllowCard, phoneFields, startValues, toggleChoice,
  type FormValues, type QuestionPart,
} from '../../core/forms';
import type { MessageKey } from '../../core/i18n';
import { answerForm } from '../../platform/app';
import { failedWords } from '../../core/chatView';
import { coreWord } from '../../core/coreWords';
import { haptics } from '../../platform/haptics';
import { useWords } from '../hooks';
import { Icon, type IconName } from '../Icon';
import { AppText, Button, Chip, Field, ownRow, Switch } from '../kit';
import { makeStyles, radius, space, useTheme } from '../theme';
import { DatePicker, RatingPicker, TimePicker } from './pickers';

/** What the card shows once sent, until the computer's copy of the answer comes back. */
interface Sent { values: FormValues; declined?: boolean; savedName?: string }

const KIND_ICON: Record<QuestionForm['kind'], IconName> = { form: 'file', vault: 'lock', app: 'link', telegram: 'send', routine: 'calendar', bot: 'bots', goal: 'star' };

/** The line over the card's title ("Ada asks", "Ada proposes a routine"), in the app's words. */
function eyebrow(form: QuestionForm, bot: string, expired: boolean, t: (k: MessageKey, p?: Record<string, string | number>) => string): string {
  switch (form.kind) {
    case 'vault': return t(`form.needs.${form.vault?.kind ?? 'login'}` as MessageKey, { bot });
    case 'app': return t('form.needs.app', { bot, app: form.app?.name ?? '' });
    case 'telegram': return t('form.telegram', { bot });
    case 'routine': return t(form.routine?.action === 'update' ? 'form.routine.update' : 'form.routine', { bot });
    case 'goal': return t('form.goal', { bot });
    case 'bot': return form.bot?.self ? t('form.bot.self', { bot }) : t(form.bot?.action === 'update' ? 'form.bot.update' : 'form.bot.create', { bot, name: form.bot?.name ?? '' });
    default: return t(expired ? 'form.asked' : 'form.asks', { bot });
  }
}

function FieldInput({ field, value, onChange, invalid, disabled }: { field: FormField; value: FormValue | undefined; onChange: (v: FormValue) => void; invalid: boolean; disabled: boolean }) {
  const { rtl, lang } = useWords();
  // the core's choices (a routine's "Every day", "Mon") in the app's language; what is sent stays the core's word
  const say = (o: string) => coreWord(o, lang);
  const text = typeof value === 'string' ? value : '';
  // a choice's chips flow from their own words' side (English options from the left in the Arabic app)
  const chips = field.type === 'choice' || field.type === 'multichoice' ? ownRow(field.options.map((o) => coreWord(o, lang)).join(' ') || field.label, rtl) : 'row';
  switch (field.type) {
    case 'date': return <DatePicker value={text} onChange={onChange} label={field.label} invalid={invalid} disabled={disabled} />;
    case 'time': return <TimePicker value={text} onChange={onChange} label={field.label} invalid={invalid} disabled={disabled} />;
    case 'rating': return <RatingPicker value={text} max={ratingMax(field)} onChange={onChange} label={field.label} disabled={disabled} />;
    case 'toggle': return <Switch value={value === true} onValueChange={onChange} disabled={disabled} label={field.label} />;
    case 'choice':
      return (
        <View style={{ flexDirection: chips, flexWrap: 'wrap', gap: 6 }} accessibilityRole="radiogroup" accessibilityLabel={field.label}>
          {field.options.map((o) => <Chip key={o} label={say(o)} on={text === o} disabled={disabled} onPress={() => onChange(text === o ? '' : o)} />)}
        </View>
      );
    case 'multichoice':
      return (
        <View style={{ flexDirection: chips, flexWrap: 'wrap', gap: 6 }} accessibilityLabel={field.label}>
          {field.options.map((o) => <Chip key={o} label={say(o)} check on={Array.isArray(value) && value.includes(o)} disabled={disabled} onPress={() => onChange(toggleChoice(value, o))} />)}
        </View>
      );
    case 'code':
      return (
        <Field
          value={text} onChangeText={(v) => onChange(cleanCode(field, v))} maxLength={codeLength(field)} autoCapitalize="characters" autoCorrect={false}
          placeholder={'•'.repeat(codeLength(field))} invalid={invalid} editable={!disabled} accessibilityLabel={field.label}
          style={{ letterSpacing: 8, fontSize: 22, textAlign: 'center', writingDirection: 'ltr' }}
        />
      );
    default: {
      const kb = field.type === 'number' ? 'decimal-pad' : field.type === 'email' ? 'email-address' : field.type === 'url' ? 'url' : field.type === 'phone' ? 'phone-pad' : 'default';
      const latin = field.type === 'email' || field.type === 'url' || field.type === 'phone' || field.type === 'number';
      return (
        <Field
          value={text} onChangeText={onChange} placeholder={field.placeholder ?? (field.type === 'longtext' ? '' : undefined)} invalid={invalid} editable={!disabled}
          multiline={field.type === 'longtext'} keyboardType={kb} autoCapitalize={latin ? 'none' : 'sentences'} autoCorrect={!latin}
          accessibilityLabel={field.label} near={field.label} style={latin ? { writingDirection: 'ltr' } : undefined}
        />
      );
    }
  }
}

/** A form once it is answered: one quiet line (sent, allowed, declined) with what was sent. */
function Answered({ part, sent }: { part: QuestionPart; sent: Sent | null }) {
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const form = part.form!;
  const declined = part.declined ?? sent?.declined ?? false;
  const allow = isAllowCard(form);
  const rows = part.values || !sent ? answeredRows(part) : answeredRows({ ...part, values: sent.values });
  const head = declined ? t(allow ? 'form.notAllowed' : 'form.declined') : t(allow ? 'form.allowed' : 'form.sent');
  const what = form.kind === 'form' ? formTitle(part) : form.kind === 'bot' ? form.bot?.name : form.kind === 'vault' ? sent?.savedName : coreWord(formTitle(part), lang);
  return (
    <View style={s.answered} accessibilityRole="summary">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
        <Icon name={declined ? 'x' : 'check'} size={15} color={declined ? c.muted : c.success} strokeWidth={2.4} />
        <AppText size="small" weight="semibold" tone={declined ? 'muted' : 'fg'}>{head}</AppText>
        {what ? <AppText size="small" tone="muted" auto numberOfLines={1} style={{ flex: 1 }}>· {what}</AppText> : null}
      </View>
      {!declined && rows.length ? (
        <View style={{ gap: 2, paddingStart: 23 }}>
          {rows.slice(0, 12).map((r) => <AppText key={r.label} size="small" tone="fg2" auto own numberOfLines={3}><AppText size="small" tone="muted">{coreWord(r.label, lang, true)}: </AppText>{r.value}</AppText>)}
        </View>
      ) : null}
    </View>
  );
}

/** The rows of a bot or routine card: a new bot's setup, or each change's was → now, a shield on what grants power. */
function ChangeRows({ form }: { form: QuestionForm }) {
  const { rtl, lang } = useWords();
  const s = useStyles();
  const { c } = useTheme();
  // the core's labels and values (Job, Computer use, On) in the app's language
  const rows = formChangeRows(form).map((r) => ({ ...r, label: coreWord(r.label, lang), value: coreWord(r.value, lang), ...(r.was !== undefined ? { was: coreWord(r.was, lang) } : {}) }));
  if (!rows.length) return null;
  return (
    <View style={s.changes}>
      {rows.map((r, i) => (
        <View key={r.label} style={[s.change, i > 0 && s.changeLine]}>
          <View style={{ flexDirection: ownRow(r.label, rtl), alignItems: 'center', gap: 6 }}>
            {r.grants ? <Icon name="shield" size={13} color={c.accentStrong} /> : null}
            <AppText size="note" tone="muted" auto own style={{ flex: 1 }}>{r.label}</AppText>
          </View>
          {r.was !== undefined ? <AppText size="small" tone="muted" auto own style={{ textDecorationLine: 'line-through' }} numberOfLines={3}>{r.was}</AppText> : null}
          <AppText size="small" weight="medium" auto own numberOfLines={6}>{r.value}</AppText>
        </View>
      ))}
    </View>
  );
}

export function FormCard({ part, botName, expired = false }: { part: QuestionPart; botName: string; expired?: boolean }) {
  const { t, rtl, lang } = useWords();
  /** the computer's refusal in the app's language (a card number's digits, an expiry date), else the general line */
  const refused = (message: string) => (message ? failedWords(message, lang) : t('form.failed'));
  const { c } = useTheme();
  const s = useStyles();
  const form = part.form!;
  const mode = formMode(form);
  const fields = useMemo(() => phoneFields(form), [form]);
  const [values, setValues] = useState<FormValues>(() => startValues(form));
  const [tried, setTried] = useState(false);
  const [busy, setBusy] = useState<'send' | 'decline' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState<Sent | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [adjusting, setAdjusting] = useState(false);

  // the computer's answered copy came back: the card's own memory of it is no longer needed
  useEffect(() => { if (part.answer !== undefined || part.declined) setSent(null); }, [part.answer, part.declined]);

  if (part.answer !== undefined || part.declined || sent) return <Answered part={part} sent={sent} />;

  const issues = formIssues(fields, values);
  const disabled = expired || !!busy;
  const allow = isAllowCard(form);
  const routineUpdate = form.kind === 'routine' && form.routine?.action === 'update';
  const nameField = form.kind === 'bot' ? form.fields.find((f) => f.id === 'name') : undefined;
  const nameIssue = nameField ? formIssues([nameField], values)[nameField.id] : undefined;

  const set = (id: string, v: FormValue) => { setValues((cur) => ({ ...cur, [id]: v })); setError(null); };

  const send = async () => {
    if (disabled) return;
    if (mode.mode === 'pick') {
      if (!picked) { setError(t('form.pick.none')); return; }
      setBusy('send');
      const r = await answerForm(part.questionId, {}, { savedId: picked });
      setBusy(null);
      if (r.ok) { haptics.success(); setSent({ values: {}, savedName: form.vault?.saved.find((x) => x.id === picked)?.name }); } else { haptics.error(); setError(refused(r.message)); }
      return;
    }
    setTried(true);
    if (Object.keys(issues).length || nameIssue) { haptics.error(); return; }
    setBusy('send');
    const r = await answerForm(part.questionId, answerValues(form, values));
    setBusy(null);
    if (r.ok) { haptics.success(); setSent({ values }); } else { haptics.error(); setError(refused(r.message)); }
  };

  const decline = async () => {
    if (disabled) return;
    setBusy('decline');
    const r = await answerForm(part.questionId, {}, { decline: true });
    setBusy(null);
    if (r.ok) setSent({ values: {}, declined: true });
    else setError(refused(r.message));
  };

  const title = form.kind === 'bot' ? (typeof values.name === 'string' && values.name.trim()) || form.bot?.name || formTitle(part) : form.kind === 'goal' ? coreWord(formTitle(part), lang) : formTitle(part);
  const why = mode.mode === 'computer' ? mode.why : null;
  const computerNote = why === 'app' ? t('form.computer.app', { app: form.app?.name ?? '' }) : why ? t(`form.computer.${why}` as MessageKey) : '';
  const showFields = mode.mode === 'fill' && fields.length > 0 && !(routineUpdate && !adjusting);
  const reason = form.vault?.reason ?? form.app?.reason ?? form.telegram?.reason;

  return (
    <View style={s.card} accessibilityLabel={part.question}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: space.md }}>
        <View style={s.icon}><Icon name={KIND_ICON[form.kind]} size={17} color={c.fg} /></View>
        <View style={{ flex: 1, gap: 2 }}>
          <AppText size="note" tone="muted" auto>{eyebrow(form, botName, expired, t)}</AppText>
          <AppText weight="semibold" auto own>{title}</AppText>
          {reason ? <AppText size="small" tone="muted" auto own>{reason}</AppText> : null}
          {form.kind === 'bot' && form.bot?.action === 'create' && form.bot.job?.trim() ? <AppText size="small" tone="muted" auto own>{form.bot.job.trim()}</AppText> : null}
        </View>
      </View>

      {nameField && mode.mode === 'fill' ? (
        <View style={{ gap: 6 }}>
          <AppText size="small" weight="medium">{t('form.name')}</AppText>
          <Field value={typeof values.name === 'string' ? values.name : ''} onChangeText={(v) => set('name', v)} editable={!disabled} invalid={tried && !!nameIssue} accessibilityLabel={t('form.name')} />
          {tried && nameIssue ? <AppText size="note" tone="danger">{t(nameIssue.key, nameIssue.params)}</AppText> : null}
        </View>
      ) : null}

      <ChangeRows form={form} />

      {form.kind === 'routine' && form.routine && !routineUpdate ? (
        <View style={s.quote}>
          <AppText size="note" tone="muted">{t('form.routine.prompt', { bot: botName })}</AppText>
          <AppText size="small" auto own numberOfLines={8}>{form.routine.prompt}</AppText>
        </View>
      ) : null}

      {why ? (
        <View style={s.note}>
          <Icon name="lock" size={16} color={c.muted} />
          <AppText size="small" tone="fg2" style={{ flex: 1 }}>{computerNote}</AppText>
        </View>
      ) : null}

      {mode.mode === 'pick' && form.vault ? (
        <View style={{ gap: 6 }}>
          <AppText size="small" weight="medium">{t('form.pick')}</AppText>
          {form.vault.saved.map((it) => {
            const on = picked === it.id;
            return (
              <Pressable
                key={it.id} accessibilityRole="radio" accessibilityState={{ checked: on, disabled }} disabled={disabled}
                onPress={() => { haptics.tick(); setPicked(it.id); setError(null); }}
                style={({ pressed }) => [s.saved, on && { borderColor: c.accent }, pressed && { opacity: 0.8 }]}
              >
                <View style={[s.radio, on && { borderColor: c.accent }]}>{on ? <View style={[s.radioDot, { backgroundColor: c.accent }]} /> : null}</View>
                <View style={{ flex: 1 }}>
                  <AppText weight="medium" auto own numberOfLines={1}>{it.name}</AppText>
                  {it.detail ? <AppText size="note" tone="muted" auto own numberOfLines={1}>{it.detail}</AppText> : null}
                </View>
              </Pressable>
            );
          })}
          <AppText size="note" tone="muted">{t('form.pick.note', { bot: botName })}</AppText>
        </View>
      ) : null}

      {showFields ? (
        <View style={{ gap: space.lg }}>
          {fields.map((f) => {
            const issue = tried ? issues[f.id] : undefined;
            const inline = f.type === 'toggle';
            return (
              <View key={f.id} style={inline ? { flexDirection: ownRow(f.label, rtl), alignItems: 'center', gap: space.md } : { gap: 6 }}>
                <AppText size="small" weight="medium" auto own style={inline ? { flex: 1 } : undefined}>
                  {coreWord(f.label, lang, true)}{f.required && !inline ? <AppText size="small" tone="muted"> *</AppText> : null}
                </AppText>
                <FieldInput field={f} value={values[f.id]} onChange={(v) => set(f.id, v)} invalid={!!issue} disabled={disabled} />
                {issue ? <AppText size="note" tone="danger">{t(issue.key, issue.params)}</AppText> : f.hint && !inline ? <AppText size="note" tone="muted" auto own>{coreWord(f.hint, lang)}</AppText> : null}
              </View>
            );
          })}
        </View>
      ) : null}

      {routineUpdate && !adjusting && !expired && fields.length && mode.mode === 'fill' ? (
        <Pressable accessibilityRole="button" onPress={() => setAdjusting(true)} hitSlop={10} style={{ alignSelf: 'flex-start' }}>
          <AppText size="small" weight="medium" tone="link">{t('form.adjust')}</AppText>
        </Pressable>
      ) : null}

      {form.kind === 'routine' && !expired ? <AppText size="note" tone="muted">{t('form.routine.note')}</AppText> : null}
      {form.kind === 'bot' && !expired ? <AppText size="note" tone="muted">{t('form.bot.note')}</AppText> : null}
      {error ? <AppText size="note" tone="danger" accessibilityLiveRegion="polite">{error}</AppText> : null}

      {expired ? <AppText size="note" tone="muted">{t('form.expired')}</AppText> : (
        <View style={s.actions}>
          <Button variant="ghost" size="md" label={t(allow ? 'form.dontAllow' : 'form.decline')} busy={busy === 'decline'} disabled={disabled} onPress={() => { void decline(); }} style={{ flex: why ? 1 : undefined }} />
          {why ? null : (
            <Button
              variant="strong" size="md" style={{ flex: 1 }} busy={busy === 'send'} disabled={disabled}
              label={mode.mode === 'pick' ? t('form.useThis') : form.submit?.trim() || t(allow ? 'form.allow' : 'form.send')}
              onPress={() => { void send(); }}
            />
          )}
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
  changes: { borderRadius: radius.card, backgroundColor: t.c.surface2, overflow: 'hidden' },
  change: { paddingHorizontal: 14, paddingVertical: 8, gap: 2 },
  changeLine: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: t.c.border },
  quote: { borderRadius: radius.card, backgroundColor: t.c.surface2, paddingHorizontal: 14, paddingVertical: 10, gap: 4, borderStartWidth: 2, borderStartColor: t.c.border },
  note: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, padding: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.surface2 },
  saved: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.surface2, borderWidth: 1.5, borderColor: 'transparent', minHeight: 52 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, borderColor: t.c.border, alignItems: 'center', justifyContent: 'center' },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  actions: { flexDirection: 'row', gap: space.sm, justifyContent: 'flex-end', paddingTop: 2 },
  answered: { gap: 4, paddingVertical: space.xs },
}));
