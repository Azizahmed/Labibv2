/**
 * Hiring through the gateway, all or nothing (docs/PLAN.md, phase 3.5): the bots, their skills, their starting memory and
 * routines, then the group are made one call after another, and when any call fails what was made is taken back
 * (`groups.delete`, `bots.delete` with the bot's folder and routines), so the person is left with all of it or none of it.
 *
 * The gateway has no transaction, so this is compensation, not atomicity: a crash between a call and its undo can leave
 * a partial team. `HireFailed.leftover` names anything that could not be taken back.
 */
import type { MethodName, MethodParams, MethodResult } from '@appubot/protocol';
import {
  botCreateParams, groupCreateParams, memoryWithKnowledge, routineCreateParams, skillSaveParams, type BotDraft, type GroupDraft,
} from './mapping';

/** The gateway methods hiring uses. */
export type HireMethod =
  | 'bots.create' | 'skills.save' | 'groups.create' | 'bots.delete' | 'groups.delete'
  | 'bots.memory.get' | 'bots.memory.set' | 'routines.create';

/** One call of the gateway (a WebSocket client's `call`, or the main process's own handler). */
export type GatewayCall = <M extends HireMethod & MethodName>(method: M, params: MethodParams<M>) => Promise<MethodResult<M>>;

export interface HirePlanInput {
  bots: readonly BotDraft[];
  group: GroupDraft | undefined;
  /** bots the person already has that join the room (bot key -> bot id): never made, and never taken back */
  existing?: Readonly<Record<string, string>>;
}

/** What a finished hire made. */
export interface Hired {
  /** bot ids by bot key */
  botIds: Record<string, string>;
  /** the group's id, when the plan had a room */
  groupId: string | undefined;
}

export class HireFailed extends Error {
  /** the step that failed, e.g. `bots.create lamia` or `skills.save decision-memo` */
  readonly step: string;
  /** anything made that could not be taken back (ids), empty when the undo was complete */
  readonly leftover: string[];
  constructor(step: string, cause: unknown, leftover: string[]) {
    super(`hiring failed at ${step}: ${cause instanceof Error ? cause.message : String(cause)}`, { cause });
    this.name = 'HireFailed';
    this.step = step;
    this.leftover = leftover;
  }
}

/** Makes every bot (and its skills) of the plan, then the group (with the person's own bots the plan names); undoes what it made if anything fails. */
export async function runHire(plan: HirePlanInput, call: GatewayCall, defaultProviderId: string): Promise<Hired> {
  const botIds: Record<string, string> = { ...plan.existing };
  const madeBots: string[] = [];
  let groupId: string | undefined;
  let step = '';
  try {
    for (const draft of plan.bots) {
      step = `bots.create ${draft.name}`;
      const bot = await call('bots.create', botCreateParams(draft, defaultProviderId));
      botIds[draft.key] = bot.id;
      madeBots.push(bot.id);
      for (const skill of draft.skills) {
        step = `skills.save ${skill.id} for ${draft.name}`;
        await call('skills.save', skillSaveParams(bot.id, skill));
      }
      if (draft.knowledge.length > 0) {
        step = `bots.memory.set for ${draft.name}`;
        const { memory } = await call('bots.memory.get', { id: bot.id });
        await call('bots.memory.set', { id: bot.id, memory: memoryWithKnowledge(memory, draft.knowledge, draft.lang) });
      }
      for (const r of draft.routines) {
        const params = routineCreateParams(bot.id, r);
        if (!params) continue;
        step = `routines.create ${params.name} for ${draft.name}`;
        // no undo of its own: `bots.delete` takes a bot's routines with it
        await call('routines.create', params);
      }
    }
    if (plan.group) {
      step = `groups.create ${plan.group.name}`;
      const group = await call('groups.create', groupCreateParams(plan.group, botIds));
      groupId = group.id;
    }
    return { botIds, groupId };
  } catch (cause) {
    const leftover: string[] = [];
    if (groupId) await call('groups.delete', { id: groupId }).catch(() => leftover.push(groupId!));
    for (const id of [...madeBots].reverse()) {
      await call('bots.delete', { id, deleteWorkspace: true }).catch(() => leftover.push(id));
    }
    throw new HireFailed(step, cause, leftover);
  }
}
