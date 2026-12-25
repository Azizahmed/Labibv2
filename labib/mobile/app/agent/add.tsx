/**
 * Add a shared agent (Hire › Add a shared agent, or a `labib://agent/add?link=…` link from a share page): the link is
 * pasted or comes with the link that opened the app; the computer this phone is on fetches the agent from that link
 * and checks it (bots.share.open: only a Labib share link, a size cap, nothing run), and this shows all of it, its
 * instructions and every skill file in full, before Add. Added, it is a new agent on Auto with the person's own model
 * login (bots.share.add); a name already taken gets "(copy)".
 */
import type { AgentSharePreview } from '@appubot/protocol';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, View } from 'react-native';
import { agentLinkFromParams, agentShareErrorKey, pastedAgentLink } from '../../src/core/agentShare';
import { isConnected } from '../../src/core/conn';
import { callComputer } from '../../src/platform/app';
import { haptics } from '../../src/platform/haptics';
import { canChange } from '../../src/platform/team';
import { AgentContents, faceOfShared } from '../../src/ui/AgentContents';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Button, Field, Header, KeyboardFrame, Screen } from '../../src/ui/kit';
import { makeStyles, radius, space, useTheme } from '../../src/ui/theme';

type Opened = { fileId: string; preview: AgentSharePreview; from?: string };

export default function AddSharedAgent() {
  const params = useLocalSearchParams<{ link?: string }>();
  const router = useRouter();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const connected = useApp((m) => isConnected(m.conn));
  const allowed = useApp(canChange);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState<'reading' | 'adding' | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [added, setAdded] = useState<{ id: string; name: string } | null>(null);
  const [failed, setFailed] = useState('');

  const show = async (link: string | null) => {
    setFailed('');
    if (!link) { setFailed(t('agentShare.error.agent_share_link')); haptics.error(); return; }
    setBusy('reading');
    try {
      const r = await callComputer('bots.share.open', { url: link }, { timeoutMs: 90_000 });
      setOpened({ fileId: r.fileId, preview: r.preview, ...(r.from ? { from: r.from } : {}) });
    } catch (e) {
      const k = agentShareErrorKey(e, 'agentShare.failed');
      setFailed(t(k === 'unavailable' ? 'agentShare.failed' : k));
      haptics.error();
    }
    setBusy(null);
  };

  // opened by a link: read it at once (it is only shown; nothing is added without Add)
  const given = agentLinkFromParams(params);
  useEffect(() => {
    if (!given) return;
    setText(given);
    if (connected && allowed) void show(given);
  }, [given, connected]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    if (!opened) return;
    setFailed(''); setBusy('adding');
    try {
      const { bot } = await callComputer('bots.share.add', { fileId: opened.fileId, nameIfTaken: t('agentShare.add.nameIfTaken', { name: opened.preview.name }) });
      setAdded({ id: bot.id, name: bot.name });
      haptics.success();
    } catch (e) {
      const k = agentShareErrorKey(e, 'agentShare.failed');
      setFailed(t(k === 'unavailable' ? 'agentShare.failed' : k));
      haptics.error();
    }
    setBusy(null);
  };

  const blocked = !connected ? t('agentShare.add.offline') : !allowed ? t('agentShare.add.limited') : null;

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={t('agentShare.add.title')} />
      <KeyboardFrame>
        <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.lg }}>
          {added && opened ? (
            <View style={{ alignItems: 'center', gap: space.md, paddingTop: space.xl }}>
              <BotFace bot={faceOfShared(opened.preview)} size={88} />
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                <Icon name="check" size={18} color={c.success} />
                <AppText weight="semibold" auto style={{ flexShrink: 1 }}>{t('agentShare.add.done', { name: added.name })}</AppText>
              </View>
              <Button label={t('agentShare.add.open', { name: added.name })} onPress={() => router.replace({ pathname: '/bot/[id]', params: { id: added.id } })} />
            </View>
          ) : opened ? (
            <>
              {opened.from ? <AppText size="small" tone="muted">{t('agentShare.add.from', { host: opened.from })}</AppText> : null}
              <View style={s.warn}>
                <Icon name="alert" size={18} color={c.warning} />
                <AppText size="small" style={{ flex: 1 }}>{t('agentShare.add.warn')}</AppText>
              </View>
              <View style={{ flexDirection: 'row', gap: space.sm }}>
                <Icon name="shield" size={18} color={c.muted} />
                <AppText size="small" tone="muted" style={{ flex: 1 }}>{t('agentShare.add.arrives', { mode: t('level.auto'), desc: t('level.auto.body'), full: t('level.bypassPermissions') })}</AppText>
              </View>
              <AgentContents contents={opened.preview} />
              {failed ? <AppText size="small" tone="danger">{failed}</AppText> : null}
              <View style={{ gap: space.sm }}>
                <Button label={t('agentShare.add.add')} busy={busy === 'adding'} disabled={!!busy || !!blocked} onPress={() => { void add(); }} />
                <Button variant="ghost" label={t('agentShare.add.another')} disabled={!!busy} onPress={() => { setOpened(null); setFailed(''); }} />
              </View>
            </>
          ) : (
            <>
              <AppText size="small" tone="fg2">{t('agentShare.add.desc')}</AppText>
              <Field
                value={text} onChangeText={setText} autoCapitalize="none" autoCorrect={false} keyboardType="url"
                placeholder="https://….c.labib.bot/p/…" accessibilityLabel={t('agentShare.add.link')}
                style={{ writingDirection: 'ltr', textAlign: 'left' }}
                onSubmitEditing={() => { void show(pastedAgentLink(text)); }}
              />
              {blocked ? <AppText size="small" tone="muted">{blocked}</AppText> : null}
              {failed ? <AppText size="small" tone="danger">{failed}</AppText> : null}
              {busy === 'reading' ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
                  <ActivityIndicator color={c.muted} />
                  <AppText size="small" tone="muted">{t('agentShare.add.reading')}</AppText>
                </View>
              ) : null}
              <Button label={t('agentShare.add.show')} busy={busy === 'reading'} disabled={!text.trim() || !!busy || !!blocked} onPress={() => { void show(pastedAgentLink(text)); }} />
            </>
          )}
        </ScrollView>
      </KeyboardFrame>
    </Screen>
  );
}

const useStyles = makeStyles(({ c }) => ({
  warn: { flexDirection: 'row', gap: space.sm, alignItems: 'flex-start', padding: space.md, borderRadius: radius.card, borderWidth: 1.5, borderColor: c.warning },
}));
