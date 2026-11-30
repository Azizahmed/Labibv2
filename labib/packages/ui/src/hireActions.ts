/**
 * Hiring from the pages: plan, then `runHire` over the bridge's gateway call (all or nothing: what was made is taken back
 * when a call fails). Kept out of the components so it is tested without a window.
 */
import { t } from '@appubot/chat-core';
import {
  HireFailed, hireDraft, langFor, planTeam, runHire,
  type Catalogue, type HireState, type Hired, type Lang,
} from '@labib/catalogue';
import { defaultEngine, usableProviders, type HireBridge } from './hireStore';
import { defaultTeamFolder, hirePlanOf, startWizard, type TeamWizard } from './teamWizard';

/** There is no agent engine a new bot could run on. */
export class NoEngine extends Error {
  constructor() {
    super(t('labib.hire.noEngine'));
    this.name = 'NoEngine';
  }
}

const engineOf = (bridge: HireBridge): string => {
  const id = defaultEngine(bridge);
  if (!id) throw new NoEngine();
  return id;
};

const availableOf = (bridge: HireBridge): string[] => usableProviders(bridge).map((p) => p.id);

/** Hires a team (its bots with their skills and faces, then the room with its hop limit), in `lang` (else the team's first). */
export async function hireTeam(bridge: HireBridge, catalogue: Catalogue, teamId: string, lang: Lang): Promise<Hired> {
  const entry = catalogue.teams.find((e) => e.id === teamId);
  if (!entry) throw new Error(`the catalogue has no team ${teamId}`);
  const engine = engineOf(bridge);
  const plan = planTeam(catalogue, entry, langFor(entry, lang), { availableProviders: availableOf(bridge) });
  return runHire(plan, bridge.call, engine);
}

/** The hire-a-team wizard for a team, in `lang` (else the team's first), with its folder offered on the bridge's computer. */
export function teamWizard(bridge: HireBridge, catalogue: Catalogue, teamId: string, lang: Lang): TeamWizard {
  const entry = catalogue.teams.find((e) => e.id === teamId);
  if (!entry) throw new Error(`the catalogue has no team ${teamId}`);
  const plan = planTeam(catalogue, entry, langFor(entry, lang), { availableProviders: availableOf(bridge) });
  return startWizard(plan, defaultTeamFolder(bridge.homeDir, plan.title, bridge.teamFolders));
}

/** Hires what the wizard ends with: the team's agents it kept, the person's agents it took in, the room in its folder. */
export async function hireWizard(bridge: HireBridge, wizard: TeamWizard): Promise<Hired> {
  const engine = engineOf(bridge);
  return runHire(hirePlanOf(wizard), bridge.call, engine);
}

/** Hires the agent the new-agent page describes. Throws when it has no name. */
export async function hireAgent(bridge: HireBridge, catalogue: Catalogue, page: HireState): Promise<Hired> {
  const engine = engineOf(bridge);
  const { bot } = hireDraft(page, catalogue, { availableProviders: availableOf(bridge) });
  return runHire({ bots: [bot], group: undefined }, bridge.call, engine);
}

/** What to tell the person when a hire failed: why, and whether anything is left behind. */
export function failureText(e: unknown): string {
  if (e instanceof HireFailed) {
    const rest = e.leftover.length > 0 ? t('labib.hire.failedLeft', { ids: e.leftover.join(', ') }) : t('labib.hire.failedClean');
    return `${t('labib.hire.failed', { error: e.message })} ${rest}`;
  }
  return t('labib.hire.failed', { error: e instanceof Error ? e.message : String(e) });
}
