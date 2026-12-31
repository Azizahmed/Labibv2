/** Settings: stop every agent on the computer, or start them again (src/core/brake.ts). */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';
import { brakeRow } from '../core/brake';
import { activeComputer } from '../core/computers';
import { callComputer } from '../platform/app';
import { useApp, useWords } from './hooks';
import { Row, Section } from './kit';
import { useShown } from './workspaceHooks';

export function BrakeSection({ match }: { match: (...parts: string[]) => boolean }) {
  const { t } = useWords();
  const computer = useApp((m) => activeComputer(m.computers));
  const connected = useApp((m) => m.conn.phase === 'connected');
  const shown = useShown();
  const [why, setWhy] = useState<'paused' | 'limit' | null | undefined>();
  const [busy, setBusy] = useState(false);
  const id = computer?.id;
  // read again for each computer and each time it comes back: it may have been pressed on the computer meanwhile
  useEffect(() => {
    let on = true;
    setWhy(undefined);
    if (connected && id) void callComputer('agents.brake', {}, { timeoutMs: 15_000 }).then((r) => { if (on) setWhy(r.why); }, () => undefined);
    return () => { on = false; };
  }, [connected, id]);

  const row = brakeRow({ connected, role: computer?.role, team: shown.kind !== 'none' && shown.current.kind === 'team', why });
  const stopping = row === 'stop';
  const label = t(stopping ? 'brake.stop' : 'brake.start'), note = t(stopping ? 'brake.stop.hint' : 'brake.stopped');
  if (row === 'hidden' || !match(label, note)) return null;

  const run = async (): Promise<void> => {
    setBusy(true);
    try {
      if (stopping) await callComputer('agents.stopAll', {}, { timeoutMs: 30_000 });
      else await callComputer('settings.update', { agentsPaused: false }, { timeoutMs: 15_000 });
      setWhy((await callComputer('agents.brake', {}, { timeoutMs: 15_000 })).why);
    } catch { Alert.alert(t('brake.failed'), t('brake.failed.body')); } finally { setBusy(false); }
  };
  const press = (): void => {
    if (busy) return;
    if (!stopping) return void run();
    Alert.alert(t('brake.stop'), t('brake.stop.body'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('brake.stop.go'), style: 'destructive', onPress: () => void run() },
    ]);
  };
  return (
    <Section>
      <Row bareIcon danger={stopping} icon={stopping ? 'stop' : 'play'} label={label} value={note} onPress={press} last trailing={busy ? <ActivityIndicator /> : null} />
    </Section>
  );
}
