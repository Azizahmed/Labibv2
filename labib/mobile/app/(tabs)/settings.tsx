/** Settings: the language, notifications, the computer, and unpairing. */
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet, Switch, View } from 'react-native';
import { activeComputer } from '../../src/core/computers';
import { connLabel, routeLabel } from '../../src/core/conn';
import type { LangSetting } from '../../src/core/i18n';
import { setLanguage, setPushPrefs, unpair } from '../../src/platform/app';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Button, Card, Header, Screen } from '../../src/ui/kit';
import { color, space } from '../../src/ui/theme';

const LANG_OPTIONS: { value: LangSetting; native: string }[] = [
  { value: 'auto', native: '' },
  { value: 'ar', native: 'العربية' },
  { value: 'en', native: 'English' },
];

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <AppText size="small" weight="semibold" tone="dim" style={{ paddingHorizontal: space.xs }}>{title}</AppText>
      <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>{children}</Card>
    </View>
  );
}

function Row({ label, value, onPress, trailing, last }: { label: string; value?: string; onPress?: () => void; trailing?: React.ReactNode; last?: boolean }) {
  const body = (
    <View style={[styles.row, !last && styles.rowLine]}>
      <View style={{ flex: 1 }}>
        <AppText auto>{label}</AppText>
        {value ? <AppText size="small" tone="dim" auto>{value}</AppText> : null}
      </View>
      {trailing}
    </View>
  );
  return onPress ? <Pressable accessibilityRole="button" onPress={onPress}>{body}</Pressable> : body;
}

export default function Settings() {
  const router = useRouter();
  const { t, rtl } = useWords();
  const settings = useApp((m) => m.settings);
  const computers = useApp((m) => m.computers);
  const conn = useApp((m) => m.conn);
  const push = useApp((m) => m.push);
  const [busy, setBusy] = useState(false);
  const computer = activeComputer(computers);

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

  return (
    <Screen>
      <Header title={t('tabs.settings')} />
      <ScrollView contentContainerStyle={{ paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.xl }}>
        <Section title={t('settings.computer')}>
          <Row label={computer?.name ?? '—'} value={`${t(connLabel(conn))}${'route' in conn && conn.route ? ` · ${t(routeLabel(conn.route))}` : ''}`} last={false} />
          <Row label={t('computers.title')} onPress={() => router.push('/computers')} last trailing={<Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={color.faint} />} />
        </Section>

        <Section title={t('vs.title')}>
          <Row label={t('vs.title')} value={t('vs.row.hint')} onPress={() => router.push('/voice-settings')} last trailing={<Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={color.faint} />} />
        </Section>

        <Section title={t('settings.language')}>
          {LANG_OPTIONS.map((o, i) => (
            <Row
              key={o.value}
              label={o.value === 'auto' ? t('settings.language.auto') : o.native}
              onPress={() => { void setLanguage(o.value); }}
              last={i === LANG_OPTIONS.length - 1}
              trailing={settings.lang === o.value ? <Icon name="check" size={18} color={color.accentHi} /> : null}
            />
          ))}
        </Section>

        <Section title={t('settings.notifications')}>
          <Row label={t('settings.push.on')} value={pushNote || undefined} trailing={<Switch value={settings.push.on} onValueChange={(on) => { void setPushPrefs({ on }); }} trackColor={{ true: color.accent, false: color.line }} />} />
          <Row label={t('settings.push.previews')} value={t('settings.push.previews.hint')} trailing={<Switch value={settings.push.previews} onValueChange={(previews) => { void setPushPrefs({ previews }); }} trackColor={{ true: color.accent, false: color.line }} />} last={push.state !== 'denied'} />
          {push.state === 'denied' ? <Row label={t('settings.push.openSettings')} onPress={() => { void Linking.openSettings(); }} last /> : null}
        </Section>

        <Section title={t('settings.about')}>
          <Row label={t('settings.version')} value={Constants.expoConfig?.version ?? ''} last />
        </Section>

        {computer ? <Button variant="danger" label={t('computers.unpair')} busy={busy} onPress={confirmUnpair} /> : null}
      </ScrollView>
    </Screen>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 56 },
  rowLine: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
});
