// LABIB: Labib's own agent in the window (@labib/ui/labibAgent, the owner, item 49): the Office manager, named Labib, wears
// Labib's mark beside its name in the sidebar's list and tiles, the chat's header and hero, and the Marketplace's own
// agents, and its name can't be edited. Which bot it is comes from the computer (`SystemInfo.officeManagerId`, the
// core's `isManager`), never from a name: a cloud computer has none, so no bot there wears it.
import { LabibAgentBadge, isLabibAgent } from '@labib/ui/labibAgent';
import { useStore } from '../../lib/store';

/** whether this bot is Labib's own agent on the computer on screen */
export function useLabibAgent(botId: string | null | undefined): boolean {
  const managerId = useStore((s) => s.system?.officeManagerId);
  return isLabibAgent(botId, managerId);
}

/** the badge beside a bot's name, or nothing for any other bot */
export function LabibAgentMark({ botId, size, className }: { botId: string; size?: number; className?: string }) {
  return useLabibAgent(botId) ? <LabibAgentBadge {...(size ? { size } : {})} {...(className ? { className } : {})} /> : null;
}
