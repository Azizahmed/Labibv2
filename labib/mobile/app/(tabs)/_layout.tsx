import { Redirect, Tabs } from 'expo-router';
import { hasComputer } from '../../src/platform/app';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { color, font } from '../../src/ui/theme';

export default function TabsLayout() {
  const paired = useApp(hasComputer);
  const waiting = useApp((m) => m.data.pending.length);
  const { t } = useWords();
  // nothing paired (or the last computer was just removed): the pairing screen
  if (!paired) return <Redirect href="/pair" />;
  return (
    <Tabs
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: color.bg },
        tabBarStyle: { backgroundColor: color.bg, borderTopColor: color.line },
        tabBarActiveTintColor: color.accentHi,
        tabBarInactiveTintColor: color.faint,
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11 },
        tabBarBadgeStyle: { backgroundColor: color.accent, color: color.onAccent, fontFamily: font.bold },
      }}
    >
      <Tabs.Screen name="index" options={{ title: t('tabs.bots'), tabBarIcon: ({ color: c }) => <Icon name="bots" color={c} /> }} />
      <Tabs.Screen name="groups" options={{ title: t('tabs.groups'), tabBarIcon: ({ color: c }) => <Icon name="groups" color={c} /> }} />
      <Tabs.Screen name="approvals" options={{ title: t('tabs.approvals'), tabBarBadge: waiting > 0 ? waiting : undefined, tabBarIcon: ({ color: c }) => <Icon name="approvals" color={c} /> }} />
      <Tabs.Screen name="settings" options={{ title: t('tabs.settings'), tabBarIcon: ({ color: c }) => <Icon name="settings" color={c} /> }} />
    </Tabs>
  );
}
