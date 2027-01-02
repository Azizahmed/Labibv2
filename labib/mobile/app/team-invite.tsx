/**
 * Inviting people to a team, from the phone: it comes up by itself once a team just bought has opened (app/start.tsx),
 * and from Settings › Account after that. An address at a time; the backend mails the invitation and keeps the places.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { inviteErrorKey, inviteProblem, seatsOf, teamsToInvite } from '../src/core/cloudStart';
import type { MessageKey } from '../src/core/i18n';
import { cloud, useCloud } from '../src/platform/cloud';
import { haptics } from '../src/platform/haptics';
import { Front, FrontButton, FrontHead } from '../src/ui/Front';
import { useWords } from '../src/ui/hooks';
import { AppText, Button, Field, Pill } from '../src/ui/kit';
import { ltr, Note, Problem } from '../src/ui/start/parts';
import { makeStyles, radius, space } from '../src/ui/theme';

export default function TeamInvite() {
  const router = useRouter();
  const { team: id, first } = useLocalSearchParams<{ team?: string; first?: string }>();
  const { t } = useWords();
  const s = useStyles();
  const view = useCloud((x) => x.view);
  const mine = teamsToInvite(view);
  const team = id ? mine.find((x) => x.id === id) : mine[0];
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<MessageKey | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const leave = () => { if (router.canGoBack()) router.back(); else router.replace('/'); };
  const [read, setRead] = useState(false);
  useEffect(() => { void cloud.refresh().finally(() => setRead(true)); }, []);
  // the account was read and this team isn't one to invite people to: nothing to do here
  const nothing = read && !team && !view?.error;
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { if (nothing) leave(); }, [nothing]);
  if (!team) return (
    <Front onBack={leave}>
      <FrontHead title={t('invite.title')} line={t(view?.error ? 'start.err.network' : 'start.reading')} />
      {view?.error ? <FrontButton label={t('common.retry')} icon="refresh" onPress={() => { void cloud.refresh(); }} /> : null}
    </Front>
  );

  const seats = seatsOf(team);
  const full = team.used >= seats;
  const send = async () => {
    const to = email.trim().toLowerCase();
    const no = inviteProblem(team, to);
    setDone(null);
    if (no) { setProblem(no); haptics.error(); return; }
    setBusy(true); setProblem(null);
    try {
      const now = await cloud.invite(team.id, to);
      const failed = now.people.some((p) => p.email.toLowerCase() === to && p.mailFailed);
      haptics.success();
      setEmail('');
      setDone(t(failed ? 'invite.notMailed' : 'invite.sent', { email: ltr(to) }));
    } catch (e) { haptics.error(); setProblem(inviteErrorKey(e)); } finally { setBusy(false); }
  };

  return (
    <Front onBack={leave}>
      <FrontHead title={t('invite.title')} line={t('invite.line', { team: team.name })} />
      <Problem k={problem} />
      {done ? <Note>{done}</Note> : null}
      {full ? (problem === 'invite.full' ? null : <Note>{t('invite.full')}</Note>) : (
        <View style={{ gap: space.md }}>
          <View style={{ gap: space.sm }}>
            <AppText weight="semibold" size="small">{t('invite.email')}</AppText>
            <Field value={email} onChangeText={(x) => { setEmail(x); setProblem(null); }} placeholder="name@example.com" keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="emailAddress" returnKeyType="send" onSubmitEditing={() => void send()} invalid={problem === 'invite.badEmail'} accessibilityLabel={t('invite.email')} />
          </View>
          <FrontButton label={t('invite.send')} busy={busy} disabled={!email.trim()} onPress={() => void send()} />
        </View>
      )}
      <View style={{ gap: space.sm }}>
        <View style={s.head}>
          <AppText weight="semibold" size="small" style={{ flex: 1 }}>{t('invite.people')}</AppText>
          <AppText size="small" tone="muted">{t('invite.seats', { used: team.used, seats })}</AppText>
        </View>
        {team.people.map((p) => (
          <View key={p.id} style={s.person}>
            <AppText numberOfLines={1} style={{ flex: 1 }}>{ltr(p.email)}</AppText>
            {p.you ? <Pill label={t('invite.you')} tone="muted" /> : p.status === 'invited' ? <Pill label={t('invite.waiting')} tone="warning" /> : null}
          </View>
        ))}
      </View>
      {first ? <Button variant={team.used > 1 ? 'primary' : 'ghost'} label={t(team.used > 1 ? 'invite.done' : 'invite.later')} onPress={leave} /> : null}
    </Front>
  );
}

const useStyles = makeStyles((t) => ({
  head: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  person: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 44, paddingHorizontal: space.md, borderRadius: radius.control, backgroundColor: t.c.surface2 },
}));
