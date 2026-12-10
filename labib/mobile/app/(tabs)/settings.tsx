/** Settings: the computer, its workspace (read only, but for Mute), light or dark, the theme, the language, notifications, and unpairing. */
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, ScrollView } from 'react-native';
import { downloadPage } from '../../src/core/about';
import { activeComputer } from '../../src/core/computers';
import { connLabel, routeLabel } from '../../src/core/conn';
import { cloudAddress } from '../../src/core/route';
import { teamWorkspaces } from '../../src/core/members';
import type { LangSetting } from '../../src/core/i18n';
import { LOOKS, type ThemeSetting } from '../../src/core/theme';
import { setLanguage, setLook, setPushPrefs, setTheme, unpair } from '../../src/platform/app';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon, type IconName } from '../../src/ui/Icon';
import { Button, Dot, Header, Row, Screen, Section, Switch } from '../../src/ui/kit';
import { useShown } from '../../src/ui/workspaceHooks';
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
  const [busy, setBusy] = useState(false);
  const computer = activeComputer(computers);
  const onCloud = !!computer && !!cloudAddress(computer);
  const shown = useShown();
  // a team's members are read through the Labib account of the computer on screen (not on a team's own computer)
  const teams = shown.kind === 'local' ? teamWorkspaces(shown.items) : [];
  const chevron = <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />;
  const check = <Icon name="check" size={18} color={c.accentStrong} strokeWidth={2.4} />;

  const confirmUnpair = () => {
    if (!computer) return;
    Alert.alert(t('computers.unpair.title', { name: computer.name }), t('computers.unpair.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('computers.unpair'), style: 'destructive', onPress: () => { setBusy(true); void unpair(computer.id).finally(() => setBusy(false)); } },
    ]);
  };

  const pushNote =
    push.state === 'denied' ? t('settings.push.denied')
    : push.state === 'unsupported' ? t(push.reason === 'simulator' ? 'settings.push.simulator' : push.reason === 'ios_fcm' ? 'settings.push.ios' : 'settings.push.noToken')
    : '';
  const tone = conn.phase === 'connected' ? 'success' : conn.phase === 'offline' || conn.phase === 'unauthorized' || conn.phase === 'incompatible' ? 'danger' : 'attention';

  return (
    <Screen>
      <Header title={t('tabs.settings')} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.xl }}>
        <Section title={t('settings.computer')}>
          <Row
            icon="monitor" label={computer?.name ?? '—'}
            value={`${t(connLabel(conn))}${'route' in conn && conn.route ? ` · ${t(routeLabel(conn.route))}` : ''}`}
            trailing={<Dot tone={tone} />}
          />
          <Row icon="link" label={t('computers.title')} onPress={() => router.push('/computers')} last={!onCloud} trailing={chevron} />
          {/* the links bots shared: a cloud computer's alone (labib/packages/share) */}
          {onCloud ? <Row icon="globe" label={t('shares.title')} value={t('shares.row.hint')} onPress={() => router.push('/shared-pages')} last trailing={chevron} /> : null}
        </Section>

        {/* the workspace the computer serves, read only but for Mute: it is renamed or deleted on the computer */}
        {shown.kind !== 'none' ? (
          <Section title={t('ws.settings.title')} footer={t('ws.settings.footer')}>
            <Row
              label={workspaceName(shown.current, t('ws.personal'))}
              value={shown.current.kind === 'team' ? t('ws.kind.team') : shown.current.id === PERSONAL_ID ? t('ws.kind.personal') : t('ws.kind.local', { computer: computer?.name ?? '' })}
              last={shown.kind !== 'local'}
            />
            {shown.kind === 'local' ? <MuteRow workspace={shown.current} inRow /> : null}
          </Section>
        ) : null}

        {/* the members panel (item 80): each team the computer's Labib account is on, read through that account */}
        {teams.length ? (
          <Section title={t('members.title')}>
            {teams.map((w, i) => (
              <Row
                key={w.id} icon="groups" label={t('members.row', { name: w.name })} value={t('members.row.hint')}
                onPress={() => router.push({ pathname: '/members', params: { id: w.id, name: w.name } })} last={i === teams.length - 1} trailing={chevron}
              />
            ))}
          </Section>
        ) : null}

        <Section title={t('settings.appearance')}>
          {THEME_OPTIONS.map((o, i) => (
            <Row
              key={o.value} icon={o.icon}
              label={t(o.value === 'auto' ? 'settings.theme.auto' : o.value === 'light' ? 'settings.theme.light' : 'settings.theme.dark')}
              onPress={() => { void setTheme(o.value); }}
              last={i === THEME_OPTIONS.length - 1}
              trailing={settings.theme === o.value ? check : null}
            />
          ))}
        </Section>

        {/* the app's own look or the Labib theme (the brand kit's cream and greens), light or dark as chosen above */}
        <Section title={t('settings.look')} footer={t('settings.look.footer')}>
          {LOOKS.map((look, i) => (
            <Row
              key={look} icon={look === 'labib' ? 'sparkle' : 'grid'}
              label={t(look === 'labib' ? 'settings.look.labib' : 'settings.look.default')}
              onPress={() => { void setLook(look); }}
              last={i === LOOKS.length - 1}
              trailing={settings.look === look ? check : null}
            />
          ))}
        </Section>

        <Section title={t('vs.title')}>
          <Row label={t('vs.title')} value={t('vs.row.hint')} onPress={() => router.push('/voice-settings')} last trailing={<Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />} />
        </Section>

        <Section title={t('settings.language')}>
          {LANG_OPTIONS.map((o, i) => (
            <Row
              key={o.value} icon={o.value === 'auto' ? 'phone' : 'globe'}
              label={o.value === 'auto' ? t('settings.language.auto') : o.native}
              onPress={() => { void setLanguage(o.value); }}
              last={i === LANG_OPTIONS.length - 1}
              trailing={settings.lang === o.value ? check : null}
            />
          ))}
        </Section>

        {/* VOICE: the Voice section (voices, models, the call) goes here, between the language and notifications */}

        <Section title={t('settings.notifications')}>
          <Row icon="bell" label={t('settings.push.on')} value={pushNote || undefined} trailing={<Switch value={settings.push.on} onValueChange={(on) => { void setPushPrefs({ on }); }} label={t('settings.push.on')} />} />
          <Row label={t('settings.push.previews')} value={t('settings.push.previews.hint')} trailing={<Switch value={settings.push.previews} onValueChange={(previews) => { void setPushPrefs({ previews }); }} label={t('settings.push.previews')} />} last={push.state !== 'denied'} />
          {push.state === 'denied' ? <Row label={t('settings.push.openSettings')} onPress={() => { void Linking.openSettings(); }} last trailing={chevron} /> : null}
        </Section>

        <Section title={t('settings.about')}>
          <Row icon="info" label={t('settings.version')} value={Constants.expoConfig?.version ?? ''} />
          {/* installed from an APK: nothing updates it by itself, so the site's download page is where a newer one is */}
          <Row icon="external" label={t('settings.update')} value={t('settings.update.hint')} onPress={() => { void Linking.openURL(downloadPage(lang)); }} last trailing={chevron} />
        </Section>

        {computer ? <Button variant="danger" label={t('computers.unpair')} busy={busy} onPress={confirmUnpair} /> : null}
      </ScrollView>
    </Screen>
  );
}
