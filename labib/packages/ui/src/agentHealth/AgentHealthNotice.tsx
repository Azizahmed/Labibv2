/**
 * The health notice on a hired ready agent's chat: one line for each app it needs that is not connected and each of its
 * routines that failed or missed its time, with the step that fixes it (Connect, Run it now), in the interface's
 * language. Nothing shows while all is well. Hidden with Hide until something changes.
 */
import { useEffect, useMemo, useState } from 'react';
import { t } from '@appubot/chat-core';
import type { AppConnection, Bot, Connector, Routine, Thread } from '@appubot/protocol';
import type { AnyCall } from '../library/builder';
import { appName } from '../library/words';
import { agentHealth, appsToConnect, healthKey, type HealthProblem } from './model';
import './health.css';

/** how often the connections are read again while the chat is open */
const REFRESH_MS = 2 * 60_000;
/** notices hidden in this window, by what they said */
const hidden = new Set<string>();

export interface AgentHealthProps {
  bot: Bot;
  routines: readonly Routine[];
  threads: readonly Pick<Thread, 'id' | 'status'>[];
  call: AnyCall;
  /** connect an app through the window's own Apps flow */
  onConnect: (slug: string) => void;
}

export function AgentHealthNotice({ bot, routines, threads, call, onConnect }: AgentHealthProps) {
  const needsApps = appsToConnect(bot.template?.apps ?? []).length > 0;
  const [seen, setSeen] = useState<{ connections: AppConnection[] | null; connectors: Connector[] | null }>({ connections: null, connectors: null });
  const [now, setNow] = useState(() => Date.now());
  const [, rerender] = useState(0);

  useEffect(() => {
    if (!bot.template) return;
    let alive = true;
    const read = () => {
      setNow(Date.now());
      if (!needsApps) return;
      // either may be refused (a phone's role, a computer without Apps): then apps are not judged, never reported broken
      void Promise.all([
        call('apps.connections', {}).catch(() => null),
        call('connectors.list', {}).then((r) => r.connectors).catch(() => null),
      ]).then(([connections, connectors]) => { if (alive) setSeen({ connections, connectors }); });
    };
    read();
    const timer = setInterval(read, REFRESH_MS);
    window.addEventListener('focus', read);
    return () => { alive = false; clearInterval(timer); window.removeEventListener('focus', read); };
  }, [bot.id, bot.template, needsApps, call]);

  const problems = useMemo(
    () => agentHealth({ bot, routines, threads, connections: seen.connections, connectors: seen.connectors, now }),
    [bot, routines, threads, seen, now],
  );
  const key = healthKey(bot.id, problems);
  if (problems.length === 0 || hidden.has(key)) return null;
  return <HealthCard name={bot.name} problems={problems} onConnect={onConnect} onRun={(id) => void call('routines.runNow', { id }).then(() => setNow(Date.now()), () => undefined)} onHide={() => { hidden.add(key); rerender((n) => n + 1); }} />;
}

/** The notice itself (no data of its own): the lines and their buttons. */
export function HealthCard({ name, problems, onConnect, onRun, onHide }: {
  name: string; problems: readonly HealthProblem[]; onConnect: (slug: string) => void; onRun: (routineId: string) => void; onHide: () => void;
}) {
  return (
    <section className="lb-health" role="status" aria-label={t('labib.health.title', { name })}>
      <div className="lb-health-head">
        <strong>{t('labib.health.title', { name })}</strong>
        <button type="button" className="lb-health-btn" data-variant="ghost" onClick={onHide}>{t('labib.health.dismiss')}</button>
      </div>
      <ul>
        {problems.map((p) => (
          <li key={p.kind === 'app' ? `app-${p.app}` : `${p.kind}-${p.routine.id}`} data-problem={p.kind}>
            <span>
              {p.kind === 'app' ? t('labib.health.appOff', { app: appName(p.app), name })
                : p.kind === 'routineFailed' ? t('labib.health.routineFailed', { routine: p.routine.name })
                : t('labib.health.routineMissed', { routine: p.routine.name })}
            </span>
            {p.kind === 'app'
              ? <button type="button" className="lb-health-btn" onClick={() => onConnect(p.app)}>{t('labib.health.connect')}</button>
              : <button type="button" className="lb-health-btn" onClick={() => onRun(p.routine.id)}>{t('labib.health.runNow')}</button>}
          </li>
        ))}
      </ul>
    </section>
  );
}
