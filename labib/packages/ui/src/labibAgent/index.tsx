/**
 * Labib's own agent (the owner, item 49): the first agent the system makes, the Office manager, is named Labib and wears
 * a badge beside its name wherever a window shows it (the sidebar's list and tiles, the chat's header and hero, the
 * Marketplace's own agents). The badge is Labib's mark, small; its tooltip says "Labib's own agent, the Office manager".
 * It is known by its id (`SystemInfo.officeManagerId`, the core's `isManager`), never by its name, so a manager the
 * person renamed before item 49 keeps their name and still wears it. Its name is fixed: the core refuses a new one.
 */
import { t } from '@appubot/chat-core';
import { MARK_URL } from '../rail/Mark';
import './labibAgent.css';

export { LABIB_AGENT_AR, LABIB_AGENT_EN } from './strings';

/** whether this bot is Labib's own agent: the Office manager's id, as the computer says it */
export const isLabibAgent = (botId: string | null | undefined, managerId: string | null | undefined): boolean =>
  !!botId && !!managerId && botId === managerId;

/** the badge's size beside a name, in px */
export const BADGE_SIZE = 14;

/** Labib's mark beside the name of Labib's own agent, its words in its tooltip and accessible name */
export function LabibAgentBadge({ size = BADGE_SIZE, className }: { size?: number; className?: string }) {
  const words = t('labib.labibAgent.badge');
  return (
    <span className={className ? `lb-agent-badge ${className}` : 'lb-agent-badge'} role="img" aria-label={words} title={words} data-labib-agent="">
      <img src={MARK_URL} width={size} height={size} alt="" draggable={false} />
    </span>
  );
}
