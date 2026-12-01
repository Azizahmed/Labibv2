/**
 * A workspace's mark, small, as Copy to… shows it beside each workspace a bot can go to: the same mark the switcher
 * draws (`@labib/ui/workspaces`, from `@labib/workspaces/marks`). A picture, so it never mirrors.
 */
import { WorkspaceMark } from '../workspaces/Mark';

export function MarkTile({ mark, size = 18, className }: { mark: { colour: number; pattern: number }; size?: number; className?: string }) {
  return <WorkspaceMark mark={mark} size={size} label="" {...(className ? { className } : {})} />;
}
