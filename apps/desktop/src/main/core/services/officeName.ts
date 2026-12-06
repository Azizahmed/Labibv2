// LABIB: Labib, the system's own agent (the Office manager, labib/packages/office-mcp manager.ts `MANAGER_NAME`), keeps
// its name (the owner, item 49): the core refuses a new name for it from the person (`bots.update`, the windows and the
// phone), from an agent (`agent.bots.update`) and from the Office manager's own tool (office-mcp act.ts). It is known by
// its id (`OfficeHost.isManager`), never by its name. The office host renames it itself on an upgrade through the
// service (`BotsService.update`), which this doesn't guard.
import type { Bot } from '@appubot/protocol';
import type { OfficeHost } from '../context';
import { RpcError } from '../util';

/** the refusal's words (labib/packages/outward refusals.ts `CORE_ERRORS.officeNameLocked` says them in Arabic) */
export const OFFICE_NAME_LOCKED = 'This is Labib’s own agent: its name can’t be changed.';

/** throws when `patch` gives the Office manager a name other than the one it has */
export function refuseOfficeRename(office: Pick<OfficeHost, 'isManager'> | undefined, bot: Pick<Bot, 'id' | 'name'>, patch: { name?: string }): void {
  if (patch.name === undefined || !office?.isManager(bot.id)) return;
  if (patch.name.trim() === bot.name) return;
  throw new RpcError('forbidden', OFFICE_NAME_LOCKED);
}
