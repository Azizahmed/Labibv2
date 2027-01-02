import { Redirect, Tabs } from 'expo-router';
import { hasComputer } from '../../src/platform/app';
import { useCloud } from '../../src/platform/cloud';
import { useApp } from '../../src/ui/hooks';
import { useTheme } from '../../src/ui/theme';

export default function TabsLayout() {
  const paired = useApp(hasComputer);
  const signedIn = useCloud((s) => s.signedIn);
  const { c } = useTheme();
  // nothing paired (or the last computer was just removed): the first run's welcome; signed in already, where the account is
  if (!paired) return <Redirect href={signedIn ? '/start' : '/welcome'} />;
  return (
    <Tabs
      backBehavior="initialRoute"
      tabBar={() => null}
      screenOptions={{
        headerShown: false,
        sceneStyle: { backgroundColor: c.bg },
        tabBarStyle: { display: 'none' },
      }}
    >
      <Tabs.Screen name="index" />
      <Tabs.Screen name="team" />
      <Tabs.Screen name="groups" />
      <Tabs.Screen name="approvals" />
      <Tabs.Screen name="tasks" />
      <Tabs.Screen name="settings" />
    </Tabs>
  );
}
