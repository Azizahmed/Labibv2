/**
 * LABIB: what another copy of Labib changed, told to this one's windows and services once it is in the store
 * (`SyncOps.onApplied`, docs/SYNC-PLAN.md): the same events the change would have made had it been made here, a new
 * agent's folder made whole, its memory's search index caught up, and a changed routine scheduled again.
 */
import { readFileSync } from 'node:fs';
import { ChannelSchema } from '@appubot/protocol';
import type { CoreCtx } from '../context';
import { errMsg } from '../util';
import type { SyncChange } from './syncOps';

export function announceSynced(ctx: CoreCtx, changes: readonly SyncChange[]): void {
  const { bus, s, store } = ctx;
  const once = new Set<string>();
  let channels = false;
  let agents = false;
  const first = (key: string) => (once.has(key) ? false : (once.add(key), true));
  for (const ch of changes) {
    try {
      switch (ch.c) {
        case 'labib':
          agents = true;
          break;
        case 'bots': {
          if (!first(`b:${ch.k}`)) break;
          agents = true;
          const bot = s.bots.get(ch.k);
          if (!bot) { s.memory?.forget(ch.k); bus.emit('bot.deleted', { id: ch.k }); break; }
          if (ch.isNew) { s.bots.scaffold(bot, false); channels = true; } // a channel may have waited for its agent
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
          if (m) bus.emit('message.created', s.files.markPages([m])[0]!);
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
          s.groups.followed(ch.k);
          const g = s.groups.list().find((x) => x.id === ch.k);
          if (g) bus.emit('group.updated', g);
          else bus.emit('group.removed', { id: ch.k });
          break;
        }
        case 'settings':
          if (first('settings')) bus.emit('settings.updated', s.settings.get());
          break;
        case 'rooms': {
          const [groupId = '', chatId = ''] = ch.k.split('/');
          if (!ch.f) break;
          if (first(`room:${ch.k}`)) s.groups.followed(groupId);
          if (ch.gone) { bus.emit('group.messageDeleted', { groupId, ...(chatId !== groupId ? { chatId } : {}), messageId: ch.f }); break; }
          const m = ch.isNew ? s.groups.list().some((g) => g.id === groupId) && s.groups.messageOf(groupId, chatId, ch.f) : undefined;
          if (m) bus.emit('group.message', m);
          break;
        }
        case 'workflowRuns':
          if (first(`run:${ch.k}`)) s.workflows.followed(ch.k);
          break;
        case 'knowledge': {
          // its tools and the line about them in its instructions come with its first file, and go with its last
          const botId = ch.k.slice(0, ch.k.indexOf('/'));
          const bot = first(`kb:${botId}`) ? s.bots.get(botId) : undefined;
          if (bot) s.bots.scaffold(bot, false);
          break;
        }
        case 'files':
          if (ch.f === 'bytes') { s.knowledge?.arrived?.(ch.k); break; }
          if (first(`f:${ch.k}`)) {
            if (s.files.getRecord(ch.k)) s.files.pageChanged(ch.k); // a page put in Pages, or taken out, there
            else s.share?.dropped({ pageIds: [ch.k] }); // LABIB: deleted there: its link from this computer stops too (feedback 2026-12-29 #3)
          }
          if (first('library')) bus.emit('library.folders', {});
          break;
        case 'libraryFolders':
          if (first('library')) bus.emit('library.folders', {});
          break;
        case 'channels': {
          channels = true;
          const c = store.channels.get().find((x) => x.id === ch.k);
          if (c) bus.emit('channel.updated', ChannelSchema.parse(c));
          else bus.emit('channel.removed', { id: ch.k });
          break;
        }
        case 'messengers': {
          channels = true;
          const m = s.messengers.list().find((x) => x.id === ch.k);
          if (m) bus.emit('messenger.updated', m);
          else bus.emit('messenger.removed', { id: ch.k });
          break;
        }
        case 'chatChannels':
          channels = true;
          break;
        default:
          break; // the other secrets, tasks, notes, workflows…: their services follow by themselves (`synced`); routine runs, an agent's folder: read when they're looked at
      }
    } catch (e) {
      ctx.log.warn(`sync: telling the windows about ${ch.c} ${ch.k} failed`, errMsg(e));
    }
  }
  if (channels) void s.channels.follow();
  if (agents) { try { s.office?.follow?.(); } catch (e) { ctx.log.warn('sync: following the Office manager failed', errMsg(e)); } }
}
