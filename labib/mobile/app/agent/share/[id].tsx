/**
 * Share an agent (a bot's settings › Share agent, «مشاركة الوكيل»): exactly what goes (its face, name, description,
 * instructions and skills in full, what was left out of its skills and what never goes), then Create link, which
 * makes a share link on the cloud computer this phone is on (bots.share.link) and hands it to the system's share
 * sheet. Without a cloud computer it says to save the agent as a file on the computer instead; the computer decides
 * who may share.
 */
import type { AgentShareContents, SharedPage } from '@appubot/protocol';
import { useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Share, View } from 'react-native';
import { agentShareErrorKey } from '../../../src/core/agentShare';
import { callComputer } from '../../../src/platform/app';
import { haptics } from '../../../src/platform/haptics';
import { AgentContents } from '../../../src/ui/AgentContents';
import { useApp, useWords } from '../../../src/ui/hooks';
import { AppText, Button, Header, Screen } from '../../../src/ui/kit';
import { makeStyles, radius, space, useTheme } from '../../../src/ui/theme';
import { shareDate } from '../../shared-pages';

export default function ShareAgent() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const bot = useApp((m) => m.data.bots.find((b) => b.id === id));
  const [contents, setContents] = useState<AgentShareContents | null>(null);
  const [busy, setBusy] = useState(false);
  const [share, setShare] = useState<SharedPage | null>(null);
  const [failed, setFailed] = useState('');
  const [noLink, setNoLink] = useState(false);

  useEffect(() => {
    if (!id) return;
    let live = true;
    callComputer('bots.share.contents', { id }).then(
      (x) => { if (live) setContents(x); },
      (e) => { if (live) { const k = agentShareErrorKey(e, 'agentShare.failed'); setFailed(k === 'unavailable' ? t('agentShare.failed') : t(k)); } },
    );
    return () => { live = false; };
  }, [id]); // eslint-disable-line react-hooks/exhaustive-deps

  const makeLink = async () => {
    if (!id) return;
    setFailed(''); setBusy(true);
    try {
      const r = await callComputer('bots.share.link', { id }, { timeoutMs: 60_000 });
      setShare(r.share);
      haptics.success();
    } catch (e) {
      const k = agentShareErrorKey(e, 'agentShare.failed');
      if (k === 'unavailable') setNoLink(true); else setFailed(t(k));
      haptics.error();
    }
    setBusy(false);
  };
  const send = (url: string) => { void Share.share({ message: url, url }); };

  const name = bot?.name ?? contents?.name ?? '';
  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={t('agentShare.title', { name })} />
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.lg }}>
        {share ? (
          <View style={{ gap: space.md }}>
            <View style={s.link}>
              <AppText size="small" selectable numberOfLines={2} style={{ writingDirection: 'ltr', textAlign: 'left' }}>{share.url}</AppText>
            </View>
            <Button icon="link" label={t('agentShare.send')} onPress={() => send(share.url)} />
            <AppText size="small" tone="fg2">{t('agentShare.linkBody', { date: shareDate(share.expiresAt, lang) })}</AppText>
            <AppText size="note" tone="muted">{t('agentShare.snapshot')}</AppText>
          </View>
        ) : (
          <>
            <AppText size="small" tone="fg2">{t('agentShare.desc')}</AppText>
            {!contents && !failed ? (
              <View style={{ paddingVertical: space.xl, alignItems: 'center', gap: space.sm }}>
                <ActivityIndicator color={c.muted} />
                <AppText size="small" tone="muted">{t('agentShare.loading')}</AppText>
              </View>
            ) : null}
            {contents ? <AgentContents contents={contents} sharer /> : null}
            {contents?.blocked ? <AppText size="small" tone="danger">{t('agentShare.blocked')}</AppText> : null}
            {noLink ? <AppText size="small" tone="warning">{t('agentShare.noLink')}</AppText> : null}
            {failed ? <AppText size="small" tone="danger">{failed}</AppText> : null}
            {contents && !noLink ? (
              <View style={{ gap: space.sm }}>
                <Button icon="link" label={busy ? t('agentShare.making') : t('agentShare.makeLink')} busy={busy} disabled={busy || !!contents.blocked} onPress={() => { void makeLink(); }} />
                <AppText size="note" tone="muted">{t('agentShare.snapshot')}</AppText>
              </View>
            ) : null}
          </>
        )}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles(({ c }) => ({
  link: { backgroundColor: c.raised, borderRadius: radius.card, padding: space.md, borderWidth: 1.5, borderColor: c.hairline },
}));
