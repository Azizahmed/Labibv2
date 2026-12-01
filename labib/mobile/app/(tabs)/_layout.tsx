import { Redirect, Tabs } from 'expo-router';
import { StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { hasComputer } from '../../src/platform/app';
import { dayKey, dueNowCount } from '../../src/core/tasks';
import { haptics } from '../../src/platform/haptics';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { useTheme } from '../../src/ui/theme';

export default function TabsLayout() {
  const paired = useApp(hasComputer);
  const waiting = useApp((m) => m.data.pending.length);
  // My tasks' badge, as the computer's rail has it: open tasks of the person due today or overdue (the only reminder for now)
  const due = useApp((m) => dueNowCount(m.tasks.items, dayKey(new Date())));
  const { t, rtl } = useWords();
  const { c, font } = useTheme();
  const insets = useSafeAreaInsets();
  // nothing paired (or the last computer was just removed): the first run's welcome, then pairing
  if (!paired) return <Redirect href="/welcome" />;
  return (
    <Tabs
      screenListeners={{ tabPress: () => haptics.tick() }}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: c.bg },
        // the tab order follows the language at once, as the screens do (ui/kit.tsx `Screen`): the system's own mirroring
        // (I18nManager, set in app/_layout.tsx) only changes at the next launch, so the bar sets its layout direction itself
        tabBarStyle: { direction: rtl ? 'rtl' : 'ltr', backgroundColor: c.side, borderTopColor: c.hairline, borderTopWidth: StyleSheet.hairlineWidth, height: 58 + insets.bottom, paddingTop: 6, paddingBottom: insets.bottom + 4 },
        tabBarActiveTintColor: c.fg,
        tabBarInactiveTintColor: c.muted,
        tabBarLabelStyle: { fontFamily: font.medium, fontSize: 11 },
        tabBarBadgeStyle: { backgroundColor: c.accent, color: c.onAccent, fontFamily: font.bold, fontSize: 11 },
      }}
    >
      {/* the threads where work is given, watched and approved, then the team of bots (getstream.io/blog/build-grok-bot) */}
      <Tabs.Screen name="index" options={{ title: t('tabs.threads'), tabBarIcon: ({ color: ink, focused }) => <Icon name="threads" color={ink} strokeWidth={focused ? 2.2 : 1.8} /> }} />
      <Tabs.Screen name="team" options={{ title: t('tabs.team'), tabBarIcon: ({ color: ink, focused }) => <Icon name="grid" color={ink} strokeWidth={focused ? 2.2 : 1.8} /> }} />
      <Tabs.Screen name="groups" options={{ title: t('tabs.groups'), tabBarIcon: ({ color: ink, focused }) => <Icon name="groups" color={ink} strokeWidth={focused ? 2.2 : 1.8} /> }} />
      <Tabs.Screen name="approvals" options={{ title: t('tabs.approvals'), tabBarBadge: waiting > 0 ? waiting : undefined, tabBarIcon: ({ color: ink, focused }) => <Icon name="approvals" color={ink} strokeWidth={focused ? 2.2 : 1.8} /> }} />
      <Tabs.Screen name="tasks" options={{ title: t('tasks.tab'), tabBarBadge: due > 0 ? due : undefined, tabBarIcon: ({ color: ink, focused }) => <Icon name="tasks" color={ink} strokeWidth={focused ? 2.2 : 1.8} /> }} />
      <Tabs.Screen name="settings" options={{ title: t('tabs.settings'), tabBarIcon: ({ color: ink, focused }) => <Icon name="settings" color={ink} strokeWidth={focused ? 2.2 : 1.8} /> }} />
    </Tabs>
  );
}
