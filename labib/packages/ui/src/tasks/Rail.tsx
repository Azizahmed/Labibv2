/**
 * My tasks' icon on the sidebar's rail, in its top group: it opens and closes the page, and its badge counts the
 * person's open tasks due today or overdue. That badge is the only reminder for now (the owner's decision 3): no
 * notification until push works. Its icon is a clipboard with a check (the owner's mock, 2026-12-04); the page's own
 * heading keeps the list with checks.
 */
import { t, tn } from '@appubot/chat-core';
import { toggleTasks, useTasksUi, type TasksKit } from './host';
import { ClipboardCheck } from './icons';
import { dueNowCount } from './model';
import './tasks.css';

/** the badge's text: the count, and 99+ beyond */
export const badgeText = (n: number): string => (n > 99 ? '99+' : String(n));

export function TasksRailButton({ kit, className }: { kit: TasksKit; className?: string }) {
  const due = useTasksUi((s) => dueNowCount(s.items, s.today));
  const open = useTasksUi((s) => s.open);
  const label = due ? tn('labib.tasks.railDue', due) : t('labib.tasks.rail');
  return (
    <kit.Tooltip label={label} side="end">
      <button type="button" aria-label={label} aria-pressed={open} onClick={toggleTasks} {...(open ? { 'data-open': '' } : {})} className={['lb-tasks-railbtn', className ?? ''].join(' ').trim()}>
        <ClipboardCheck size={17} />
        {due ? <span className="lb-tasks-badge" aria-hidden>{badgeText(due)}</span> : null}
      </button>
    </kit.Tooltip>
  );
}
