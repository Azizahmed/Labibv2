/** LABIB: the record of outward actions (labib/packages/outward `OutwardRecord`), kept in the computer's data folder. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { OutwardRecord } from '@labib/outward';
import type { CoreCtx } from '../context';
import { writeFileAtomic } from '../store';
import { errMsg } from '../util';

export function outwardRecord(ctx: CoreCtx): OutwardRecord {
  const file = join(ctx.paths.dataDir, 'outward-log.json');
  return new OutwardRecord({
    load: () => { try { return JSON.parse(readFileSync(file, 'utf8')) as unknown; } catch { return null; } },
    // the person's own (whom agents wrote to): nobody else on the computer reads it
    save: (items) => { try { writeFileAtomic(file, JSON.stringify(items), 0o600); } catch (e) { ctx.log.warn('the record of outward actions wasn’t saved', errMsg(e)); } },
    botName: (id) => ctx.s.bots.get(id)?.name,
  });
}
