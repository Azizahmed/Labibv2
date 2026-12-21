/**
 * LABIB: what another copy of Labib changed, told to this one's windows and services once it is in the store
 * (`SyncOps.onApplied`, docs/SYNC-PLAN.md): the same events the change would have made had it been made here, a new
 * agent's folder made whole, its memory's search index caught up, and a changed routine scheduled again.
 */
import { readFileSync } from 'node:fs';
import type { CoreCtx } from '../context';
import { errMsg } from '../util';
import type { SyncChange } from './syncOps';

export function announceSynced(ctx: CoreCtx, changes: readonly SyncChange[]): void {
  const { bus, s, store } = ctx;
  const once = new Set<string>();
  const first = (key: string) => (once.has(key) ? false : (once.add(key), true));
  for (const ch of changes) {
    try {
      switch (ch.c) {
        case 'bots': {
          if (!first(`b:${ch.k}`)) break;
          const bot = s.bots.get(ch.k);
          if (!bot) { s.memory?.forget(ch.k); bus.emit('bot.deleted', { id: ch.k }); break; }
          if (ch.isNew) s.bots.scaffold(bot, false);
          bus.emit('bot.updated', bot);
          break;
        }
        case 'memory': {
          if (!first(`m:${ch.k}`) || !s.bots.get(ch.k)) break;
          const path = s.bots.memoryPath(ch.k);
          s.memory?.touched(ch.k, () => { try { return readFileSync(path, 'utf8'); } catch { return ''; } });
          break;
        }
        case 'threads': {
          if (!first(`t:${ch.k}`)) break;
          const thread = store.threads.get(ch.k);
          if (thread) bus.emit('thread.updated', thread);
          else bus.emit('thread.deleted', { id: ch.k });
          break;
        }
        case 'messages': {
          if (!ch.f || !first(`msg:${ch.k}:${ch.f}`)) break;
          const m = ch.gone ? undefined : store.threads.getMessages(ch.k).find((x) => x.id === ch.f);
          if (m) bus.emit('message.created', m);
          else if (ch.gone) bus.emit('message.deleted', { threadId: ch.k, messageId: ch.f });
          break;
        }
        case 'routines': {
          if (!first(`r:${ch.k}`)) break;
          s.routines.resync(ch.k);
          const r = s.routines.list().find((x) => x.id === ch.k);
          if (r) bus.emit('routine.updated', r);
          else bus.emit('routine.deleted', { id: ch.k });
          break;
        }
        case 'groups': {
          if (!first(`g:${ch.k}`)) break;
          const g = s.groups.list().find((x) => x.id === ch.k);
          if (g) bus.emit('group.updated', g);
          else bus.emit('group.removed', { id: ch.k });
          break;
        }
        case 'settings':
          if (first('settings')) bus.emit('settings.updated', s.settings.get());
          break;
        case 'files':
        case 'libraryFolders':
          if (first('library')) bus.emit('library.folders', {});
          break;
        default:
          break; // routine runs, an agent's folder: read when they're looked at
      }
    } catch (e) {
      ctx.log.warn(`sync: telling the windows about ${ch.c} ${ch.k} failed`, errMsg(e));
    }
  }
}
