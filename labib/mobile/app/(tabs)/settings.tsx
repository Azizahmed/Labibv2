/**
 * Settings (AppuBot screen-05 pattern in Labib's palette): floating < Settings header, Search settings pill that
 * live-filters across groups, and clean 20px grouped cards with bare monochrome icons.
 */
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, ScrollView, View } from 'react-native';
import { deleteAccountPage, downloadPage } from '../../src/core/about';
import { activeComputer } from '../../src/core/computers';
import { connLabel, routeLabel } from '../../src/core/conn';
import { entryOf, isCloudCopy, shownName } from '../../src/core/oneLabib';
import { cloudAddress } from '../../src/core/route';
import { teamWorkspaces } from '../../src/core/members';
import type { LangSetting } from '../../src/core/i18n';
import type { ThemeSetting } from '../../src/core/theme';
import { cloudErrorKey, teamsToInvite } from '../../src/core/cloudStart';
import { cloud, openAccountPage, useCloud } from '../../src/platform/cloud';
import { setLanguage, setPushPrefs, setTheme, unpair } from '../../src/platform/app';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon, type IconName } from '../../src/ui/Icon';
import { AppText, Button, Dot, Header, Row, Screen, SearchPill, Section, Switch } from '../../src/ui/kit';
import { ltr } from '../../src/ui/start/parts';
import { useShown } from '../../src/ui/workspaceHooks';
import { BrakeSection } from '../../src/ui/BrakeSection';
import { MuteRow } from '../../src/ui/WorkspaceSheet';
import { PERSONAL_ID, workspaceName } from '../../src/core/workspaces';
import { space, useTheme } from '../../src/ui/theme';

const LANG_OPTIONS: { value: LangSetting; native: string }[] = [
  { value: 'auto', native: '' },
  { value: 'ar', native: 'العربية' },
  { value: 'en', native: 'English' },
];

const THEME_OPTIONS: { value: ThemeSetting; icon: IconName }[] = [
  { value: 'auto', icon: 'phone' },
  { value: 'light', icon: 'sun' },
  { value: 'dark', icon: 'moon' },
];

export default function Settings() {
  const router = useRouter();
  const { t, rtl, lang } = useWords();
  const { c } = useTheme();
  const settings = useApp((m) => m.settings);
  const computers = useApp((m) => m.computers);
  const conn = useApp((m) => m.conn);
  const push = useApp((m) => m.push);
  const bots = useApp((m) => m.data.bots);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState('');
  const signedIn = useCloud((s) => s.signedIn);
  const email = useCloud((s) => s.view?.account?.email);
  const cloudView = useCloud((s) => s.view);
  const [accountBusy, setAccountBusy] = useState(false);

  const computer = activeComputer(computers);
  const onCloud = !!computer && !!cloudAddress(computer);
  const shown = useShown();
  const teams = shown.kind === 'local' ? teamWorkspaces(shown.items) : [];
  const chevron = <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />;
  const check = <Icon name="check" size={18} color={c.accentStrong} strokeWidth={2.4} />;

  const confirmUnpair = () => {
    if (!computer) return;
    Alert.alert(t('computers.unpair.title', { name: computer.name }), t(entryOf(computers, computer.id)?.one ? 'one.unpair.body' : 'computers.unpair.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('computers.unpair'), style: 'destructive', onPress: () => { setBusy(true); void unpair(computer.id).finally(() => setBusy(false)); } },
    ]);
  };

  const account = (what: () => Promise<unknown>) => {
    if (accountBusy) return;
    setAccountBusy(true);
    void what().catch((e: unknown) => Alert.alert(t(cloudErrorKey(e)))).finally(() => setAccountBusy(false));
  };
  const confirmSignOut = () => Alert.alert(t('account.signOut.title'), t('account.signOut.body'), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('start.signOut'), style: 'destructive', onPress: () => account(() => cloud.signOut()) },
  ]);

  const pushNote =
    push.state === 'denied' ? t('settings.push.denied')
    : push.state === 'unsupported' ? t(push.reason === 'simulator' ? 'settings.push.simulator' : push.reason === 'ios_fcm' ? 'settings.push.ios' : 'settings.push.noToken')
    : '';
  const tone = conn.phase === 'connected' ? 'success' : conn.phase === 'offline' || conn.phase === 'unauthorized' || conn.phase === 'incompatible' ? 'danger' : 'attention';

  const q = query.trim().toLowerCase();
  const match = (...parts: (string | undefined)[]) => !q || parts.some((p) => p && p.toLowerCase().includes(q));

  const compName = shownName(computers, t('one.name')) || '—';
  const compConn = `${t(connLabel(conn))}${'route' in conn && conn.route ? ` · ${t(routeLabel(conn.route))}` : ''}`;
  const showComputer = match(t('settings.computer'), compName, compConn);
  const showComputers = match(t('computers.title'));
  const showShares = onCloud && match(t('shares.title'), t('shares.row.hint'));
  const showTeam = match(t('tabs.team'));
  const showGroups = match(t('tabs.groups'));
  const showApps = match(t('plugins.title'), t('plugins.apps'));
  const showTasks = match(t('tasks.title'), t('notes.tab'));

  const wsName = shown.kind !== 'none' ? workspaceName(shown.current, t('ws.personal')) : '';
  const showWs = shown.kind !== 'none' && match(t('ws.settings.title'), wsName);
  const matchedTeams = teams.filter((w) => match(t('members.title'), t('members.row', { name: w.name }), t('members.row.hint')));
  const matchedThemes = THEME_OPTIONS.filter((o) => match(t('settings.appearance'), t(o.value === 'auto' ? 'settings.theme.auto' : o.value === 'light' ? 'settings.theme.light' : 'settings.theme.dark')));
  const showVoice = match(t('vs.title'), t('vs.row.hint'));
  const matchedLangs = LANG_OPTIONS.filter((o) => match(t('settings.language'), o.value === 'auto' ? t('settings.language.auto') : o.native));
  const showPushOn = match(t('settings.notifications'), t('settings.push.on'), pushNote);
  const showPushPrev = match(t('settings.notifications'), t('settings.push.previews'), t('settings.push.previews.hint'));
  const showDelete = match(t('settings.account'), t('settings.deleteAccount'), t('settings.deleteAccount.hint'));
  const showSignIn = !signedIn && match(t('settings.account'), t('account.signIn'), t('account.signIn.hint'));
  const showPlan = signedIn && match(t('settings.account'), t('account.plan'), t('account.plan.hint'), email);
  const showCloud = signedIn && !computers.computers.some(isCloudCopy) && match(t('settings.account'), t('account.cloud'));
  const invitable = signedIn ? teamsToInvite(cloudView).filter((x) => match(t('settings.account'), t('invite.row', { team: x.name }))) : [];
  const showSignOut = signedIn && match(t('settings.account'), t('start.signOut'));
  const showAccount = showSignIn || invitable.length > 0 || showPlan || showCloud || showSignOut || showDelete;
  const showVersion = match(t('settings.about'), t('settings.version'));
  const showUpdate = match(t('settings.about'), t('settings.update'), t('settings.update.hint'));

  const anyMatched = showComputer || showComputers || showShares || showTeam || showGroups || showApps || showTasks || showWs
    || matchedTeams.length > 0 || matchedThemes.length > 0 || showVoice || matchedLangs.length > 0
    || showPushOn || showPushPrev || showAccount || showVersion || showUpdate
    || match(t('brake.stop'), t('brake.start'));

  return (
    <Screen edges={['top', 'bottom']}>
      <Header back title={t('tabs.settings')} />
      <View style={{ paddingHorizontal: space.lg, paddingBottom: space.md }}>
        <SearchPill value={query} onChangeText={setQuery} placeholder={t('settings.search')} />
      </View>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.lg }} keyboardShouldPersistTaps="handled">
        {showComputer || showComputers || showShares ? (
          <Section>
            {showComputer ? (
              <Row
                bareIcon icon="laptop" label={compName} value={compConn}
                trailing={<Dot tone={tone} />} last={!showComputers && !showShares}
              />
            ) : null}
            {showComputers ? (
              <Row bareIcon icon="link" label={t('computers.title')} onPress={() => router.push('/computers')} last={!showShares} trailing={chevron} />
            ) : null}
            {showShares ? (
              <Row bareIcon icon="globe" label={t('shares.title')} value={t('shares.row.hint')} onPress={() => router.push('/shared-pages')} last trailing={chevron} />
            ) : null}
          </Section>
        ) : null}

        <BrakeSection match={match} />

        {showTeam || showGroups || showApps || showTasks ? (
          <Section>
            {showTeam ? <Row bareIcon icon="grid" label={t('tabs.team')} onPress={() => router.push('/team')} trailing={chevron} last={!showGroups && !showApps && !showTasks} /> : null}
            {showGroups ? <Row bareIcon icon="groups" label={t('tabs.groups')} onPress={() => router.push('/groups')} trailing={chevron} last={!showApps && !showTasks} /> : null}
            {showApps ? <Row bareIcon icon="apps-plus" label={t('plugins.title')} onPress={() => router.push({ pathname: '/plugins/[id]', params: { id: bots[0]?.id ?? 'all' } })} trailing={chevron} last={!showTasks} /> : null}
            {showTasks ? <Row bareIcon icon="tasks" label={t('tasks.title')} onPress={() => router.push('/tasks')} trailing={chevron} last /> : null}
          </Section>
        ) : null}

        {showWs ? (
          <Section title={t('ws.settings.title')} footer={t('ws.settings.footer')}>
            <Row
              bareIcon
              icon="grid"
              label={wsName}
              value={shown.current.kind === 'team' ? t('ws.kind.team') : shown.current.id === PERSONAL_ID ? t('ws.kind.personal') : t('ws.kind.local', { computer: compName })}
              last={shown.kind !== 'local'}
            />
            {shown.kind === 'local' ? <MuteRow workspace={shown.current} inRow /> : null}
          </Section>
        ) : null}

        {matchedTeams.length ? (
          <Section title={t('members.title')}>
            {matchedTeams.map((w, i) => (
              <Row
                key={w.id} bareIcon icon="groups" label={t('members.row', { name: w.name })} value={t('members.row.hint')}
                onPress={() => router.push({ pathname: '/members', params: { id: w.id, name: w.name } })} last={i === matchedTeams.length - 1} trailing={chevron}
              />
            ))}
          </Section>
        ) : null}

        {matchedThemes.length ? (
          <Section title={t('settings.appearance')}>
            {matchedThemes.map((o, i) => (
              <Row
                key={o.value} bareIcon icon={o.icon}
                label={t(o.value === 'auto' ? 'settings.theme.auto' : o.value === 'light' ? 'settings.theme.light' : 'settings.theme.dark')}
                onPress={() => { void setTheme(o.value); }}
                last={i === matchedThemes.length - 1}
                trailing={settings.theme === o.value ? check : null}
              />
            ))}
          </Section>
        ) : null}

        {showVoice ? (
          <Section>
            <Row bareIcon icon="waveform" label={t('vs.title')} value={t('vs.row.hint')} onPress={() => router.push('/voice-settings')} last trailing={chevron} />
          </Section>
        ) : null}

        {matchedLangs.length ? (
          <Section title={t('settings.language')}>
            {matchedLangs.map((o, i) => (
              <Row
                key={o.value} bareIcon icon={o.value === 'auto' ? 'phone' : 'globe'}
                label={o.value === 'auto' ? t('settings.language.auto') : o.native}
                onPress={() => { void setLanguage(o.value); }}
                last={i === matchedLangs.length - 1}
                trailing={settings.lang === o.value ? check : null}
              />
            ))}
          </Section>
        ) : null}

        {showPushOn || showPushPrev ? (
          <Section title={t('settings.notifications')}>
            {showPushOn ? <Row bareIcon icon="bell" label={t('settings.push.on')} value={pushNote || undefined} trailing={<Switch value={settings.push.on} onValueChange={(on) => { void setPushPrefs({ on }); }} label={t('settings.push.on')} />} last={!showPushPrev && push.state !== 'denied'} /> : null}
            {showPushPrev ? <Row bareIcon icon="info" label={t('settings.push.previews')} value={t('settings.push.previews.hint')} trailing={<Switch value={settings.push.previews} onValueChange={(previews) => { void setPushPrefs({ previews }); }} label={t('settings.push.previews')} />} last={push.state !== 'denied'} /> : null}
            {push.state === 'denied' ? <Row bareIcon icon="settings" label={t('settings.push.openSettings')} onPress={() => { void Linking.openSettings(); }} last trailing={chevron} /> : null}
          </Section>
        ) : null}

        {/* the page asks again who it is, and waits 14 days; the app stores want the way to it here */}
        {showAccount ? (
          <Section title={t('settings.account')} {...(email ? { footer: t('start.as', { email: ltr(email) }) } : {})}>
            {showSignIn ? <Row bareIcon icon="cloud" label={t('account.signIn')} value={t('account.signIn.hint')} onPress={() => router.push({ pathname: '/start', params: { path: 'existing' } })} last={!showDelete} trailing={chevron} /> : null}
            {showCloud ? <Row bareIcon icon="cloud" label={t('account.cloud')} onPress={() => router.push('/start')} last={!showPlan && !invitable.length && !showSignOut && !showDelete} trailing={chevron} /> : null}
            {showPlan ? <Row bareIcon icon="star" label={t('account.plan')} value={t('account.plan.hint')} onPress={() => account(openAccountPage)} last={!invitable.length && !showSignOut && !showDelete} trailing={chevron} /> : null}
            {invitable.map((x, i) => <Row key={x.id} bareIcon icon="groups" label={t('invite.row', { team: x.name })} onPress={() => router.push({ pathname: '/team-invite', params: { team: x.id } })} last={i === invitable.length - 1 && !showSignOut && !showDelete} trailing={chevron} />)}
            {showSignOut ? <Row bareIcon icon="external" label={t('start.signOut')} onPress={confirmSignOut} last={!showDelete} /> : null}
            {showDelete ? <Row bareIcon danger icon="trash" label={t('settings.deleteAccount')} value={t('settings.deleteAccount.hint')} onPress={() => { void Linking.openURL(deleteAccountPage(lang)); }} last trailing={chevron} /> : null}
          </Section>
        ) : null}

        {showVersion || showUpdate ? (
          <Section title={t('settings.about')}>
            {showVersion ? <Row bareIcon icon="info" label={t('settings.version')} value={Constants.expoConfig?.version ?? ''} last={!showUpdate} /> : null}
            {showUpdate ? <Row bareIcon icon="external" label={t('settings.update')} value={t('settings.update.hint')} onPress={() => { void Linking.openURL(downloadPage(lang)); }} last trailing={chevron} /> : null}
          </Section>
        ) : null}

        {!anyMatched ? <AppText tone="muted" style={{ textAlign: 'center', paddingVertical: space.xl }}>{t('plugins.none')}</AppText> : null}

        {computer && !q ? <Button variant="danger" label={t('computers.unpair')} busy={busy} onPress={confirmUnpair} /> : null}
      </ScrollView>
    </Screen>
  );
}
