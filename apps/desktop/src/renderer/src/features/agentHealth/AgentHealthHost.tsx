// LABIB: the health notice of an agent hired from the library (labib/packages/ui/src/agentHealth), above its composer:
// an app it needs that is not connected, a routine that failed or didn't run when due. Only a bot that carries a
// template (`bot.template`) is checked, so agents made the old way never show it.
import type { Bot } from '@appubot/protocol';
import { AgentHealthNotice, appName } from '@labib/ui/agentHealth';
import { rpc } from '../../lib/gateway';
import { useStore } from '../../lib/store';
import { startConnect } from '../apps/appsData';

export function AgentHealthSlot({ bot }: { bot: Bot }) {
  const routines = useStore((s) => s.routines);
  const threads = useStore((s) => s.threads);
  if (!bot.template) return null;
  return (
    <AgentHealthNotice
      bot={bot}
      routines={routines.filter((r) => r.botId === bot.id)}
      threads={threads}
      call={rpc}
      onConnect={(slug) => void startConnect({ slug, name: appName(slug), categories: [], authKind: 'oauth' })}
    />
  );
}
