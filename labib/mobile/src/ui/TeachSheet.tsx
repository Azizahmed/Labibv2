/**
 * A long-pressed message's sheet (getstream.io/blog/build-grok-bot's "Teach as a Routine"): first the message's
 * actions, then the routine to teach, its name and when it runs (both from the request the message belongs to, both
 * editable). Teach sends the bot the words that have it write the routine as a skill (platform/team.ts `teach`); it
 * runs whenever a later prompt matches.
 */
import { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import type { Bot, Message } from '@appubot/protocol';
import { messageWords, teachDraft, type TeachDraft } from '../core/team';
import { haptics } from '../platform/haptics';
import { teach } from '../platform/team';
import { BotFace } from './BotFace';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Button, Field } from './kit';
import { Sheet } from './Sheet';
import { makeStyles, radius, space, useTheme } from './theme';

export function TeachSheet({ messageId, messages, bot, threadId, onClose }: {
  messageId: string | null; messages: readonly Message[]; bot: Bot; threadId: string | undefined; onClose: () => void;
}) {
  const { t, rtl } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [step, setStep] = useState<'actions' | 'teach'>('actions');
  const [draft, setDraft] = useState<TeachDraft>({ name: '', trigger: '' });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!messageId) return;
    setStep('actions');
    setFailed(false);
    setDraft(teachDraft(messages, messageId));
    // only when another message is long-pressed (the messages change as replies stream in)
  }, [messageId]);

  const go = async () => {
    if (!messageId) return;
    setBusy(true);
    setFailed(false);
    const held = messages.find((m) => m.id === messageId);
    const ok = await teach(bot.id, threadId, { ...draft, upTo: held ? messageWords(held) : '' });
    setBusy(false);
    if (ok) { haptics.success(); onClose(); } else { haptics.error(); setFailed(true); }
  };

  return (
    <Sheet open={!!messageId} onClose={() => { if (!busy) onClose(); }} title={step === 'actions' ? t('msg.actions') : undefined}>
      {step === 'actions' ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('msg.teach')}
          onPress={() => { haptics.tick(); setStep('teach'); }}
          style={({ pressed }) => [s.action, pressed && { backgroundColor: c.surface2 }]}
        >
          <View style={s.icon}><Icon name="sparkle" size={18} color={c.accentStrong} /></View>
          <View style={{ flex: 1 }}>
            <AppText weight="semibold">{t('msg.teach')}</AppText>
            <AppText size="small" tone="muted">{t('msg.teach.hint', { name: bot.name })}</AppText>
          </View>
          <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />
        </Pressable>
      ) : (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <BotFace bot={bot} size={44} />
            <AppText weight="semibold" size="heading" style={{ flex: 1 }}>{t('teach.title', { name: bot.name })}</AppText>
          </View>
          <AppText size="small" tone="muted">{t('teach.body', { name: bot.name })}</AppText>
          <View style={{ gap: space.xs }}>
            <AppText size="small" weight="semibold" tone="fg2">{t('teach.name')}</AppText>
            <Field value={draft.name} onChangeText={(name) => setDraft({ ...draft, name })} near={t('teach.name')} maxLength={60} />
          </View>
          <View style={{ gap: space.xs }}>
            <AppText size="small" weight="semibold" tone="fg2">{t('teach.trigger')}</AppText>
            <Field value={draft.trigger} onChangeText={(trigger) => setDraft({ ...draft, trigger })} placeholder={t('teach.trigger.hint')} near={t('teach.trigger')} multiline maxLength={300} />
          </View>
          {failed ? <AppText size="small" tone="danger">{t('err.generic')}</AppText> : null}
          <Button icon="sparkle" label={t('teach.go')} busy={busy} disabled={!draft.name.trim() || !draft.trigger.trim()} onPress={() => { void go(); }} />
        </>
      )}
    </Sheet>
  );
}

const useStyles = makeStyles((t) => ({
  action: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, paddingVertical: space.md, borderRadius: radius.card },
  icon: { width: 36, height: 36, borderRadius: radius.control, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center' },
}));
