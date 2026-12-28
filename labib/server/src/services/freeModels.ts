import { FREE_AGENT_ID, FREE_MODELS_PREFERRED, freeModelChoice } from '@appubot/protocol';
import type { Ctx } from '../context';
import type { FreeModelsRow } from '../db/tables';
import { MINUTE, errMessage } from '../util';

/** OpenCode's public list of the models it runs */
export const OPENCODE_MODELS_URL = 'https://opencode.ai/zen/v1/models';
const TIMEOUT_MS = 8_000;
/** how long a list is good for: long enough for a page that is looked at, short enough to see a model go */
export const LIST_FOR_MS = 5 * MINUTE;
const LIST_MAX_CHARS = 5_000_000;

export interface FreeModel { id: string; name: string }
/** `models` null: OpenCode's list couldn't be read */
export interface FreeModelsPage {
  models: FreeModel[] | null;
  /** when the list was read */
  readAt: number | null;
  /** what the owner chose; null: nothing yet, so the apps' built-in list holds (`builtIn`) */
  choice: { first: string; second: string | null; changedBy: string; changedAt: number } | null;
  builtIn: readonly string[];
  /** the ones in use that OpenCode no longer offers free; empty too when the list couldn't be read */
  gone: string[];
}

const zero = (v: unknown): boolean => v === 0;
/** every price under a model's `cost`, at any depth: `price` itself, and the cache's `read` and `write` */
const prices = (cost: unknown): unknown[] => (cost && typeof cost === 'object'
  ? Object.entries(cost).flatMap(([k, v]) => (['price', 'read', 'write'].includes(k) ? [v] : prices(v))) : []);

/**
 * The models of OpenCode's list a person can be started on for nothing. All of it must hold: the id says free the way
 * the apps read it (`freeModelChoice`: `…-free`, or Big Pickle), every price OpenCode lists for it is 0, with text in and
 * out among them, and it is a chat model that reads and writes text and can use tools. So the paid `muse-ember-1.1` is
 * out twice over, and so is a free one that can't be an agent (`jev-1.13-free` only makes decisions).
 */
export function freeModelsOf(body: unknown): FreeModel[] {
  const data = (body as { data?: unknown } | null)?.data;
  if (!Array.isArray(data)) throw new Error('not a list of models');
  return data.flatMap((m: {
    id?: unknown; name?: unknown; type?: unknown; modalities?: { input?: unknown[]; output?: unknown[] };
    capabilities?: { tools?: { supported?: unknown } }; cost?: { text?: { input?: { price?: unknown }; output?: { price?: unknown } } };
  } | null) => {
    const id = freeModelChoice(`${FREE_AGENT_ID}/${String(m?.id)}`);
    if (!id || !m || m.type !== 'chat' || m.capabilities?.tools?.supported !== true) return [];
    if (!m.modalities?.input?.includes?.('text') || !m.modalities.output?.includes?.('text')) return [];
    if (!zero(m.cost?.text?.input?.price) || !zero(m.cost?.text?.output?.price) || !prices(m.cost).every(zero)) return [];
    return [{ id, name: (typeof m.name === 'string' && m.name.trim().slice(0, 80)) || id }];
  });
}

/** Which free model people's agents start on: the owner chooses in the panel, the apps read it (docs/contracts/backend-api.md, 2.2). */
export class FreeModelService {
  private list: { models: FreeModel[]; at: number } | null = null;
  private asking: Promise<FreeModel[] | null> | null = null;
  constructor(private ctx: Ctx) {}

  private row(): Promise<FreeModelsRow | undefined> { return this.ctx.repo.freeModels.get(FREE_AGENT_ID); }

  /** for everyone: the two ids and nothing else */
  async choice(): Promise<{ first: string | null; second: string | null }> {
    const r = await this.row();
    return { first: r?.first ?? null, second: r?.second ?? null };
  }

  /** what OpenCode offers free now; null: its list can't be read */
  offered(): Promise<FreeModel[] | null> {
    if (this.list && this.ctx.clock() - this.list.at < LIST_FOR_MS) return Promise.resolve(this.list.models);
    return (this.asking ??= this.read().finally(() => { this.asking = null; }));
  }
  private async read(): Promise<FreeModel[] | null> {
    try {
      const res = await (this.ctx.modelsFetch ?? fetch)(OPENCODE_MODELS_URL, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(TIMEOUT_MS) });
      if (!res.ok) throw new Error(`it answered ${res.status}`);
      const text = await res.text();
      if (text.length > LIST_MAX_CHARS) throw new Error('the list is too long');
      const models = freeModelsOf(JSON.parse(text));
      this.list = { models, at: this.ctx.clock() };
      return models;
    } catch (e) {
      this.list = null;
      this.ctx.log(`OpenCode's models: ${errMessage(e)}`);
      return null;
    }
  }

  async page(): Promise<FreeModelsPage> {
    const [models, r] = await Promise.all([this.offered(), this.row()]);
    const inUse = r ? [r.first, ...(r.second ? [r.second] : [])] : FREE_MODELS_PREFERRED.slice(0, 2);
    return {
      models, readAt: models ? this.list?.at ?? null : null,
      choice: r ? { first: r.first, second: r.second, changedBy: r.changedBy, changedAt: r.changedAt } : null,
      builtIn: FREE_MODELS_PREFERRED.slice(0, 2),
      gone: models ? inUse.filter((id) => !models.some((m) => m.id === id)) : [],
    };
  }

  /** keep the choice; the caller has checked who asks and what was asked (panel/service.ts) */
  async save(o: { first: string; second: string | null; by: string }): Promise<void> {
    const row = { first: o.first, second: o.second, changedBy: o.by, changedAt: this.ctx.clock() };
    if (!(await this.ctx.repo.freeModels.update(FREE_AGENT_ID, row))) await this.ctx.repo.freeModels.insert({ id: FREE_AGENT_ID, ...row });
  }
}
