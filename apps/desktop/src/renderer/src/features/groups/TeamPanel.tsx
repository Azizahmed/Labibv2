/**
 * LABIB: a team's side panel (the owner's item 3, 2026-12-07): the team's name in its room's header opens it as a bot's
 * name opens the bot's panel, at the window's end side. It is the agent panel's layout, built from the same pieces:
 * the team's picture, its name (changed where it stands, BotHero's `InlineField`) and who is in it, then the panel's
 * tabs (`PanelTabs`): Threads (New thread at its top, then the team's threads, a click opens one), Members (each member
 * opens that agent's own panel; Edit team at its top and Delete team, asked first, under the list) and Computer, the
 * computer's screen, on a remote computer only as before. RightPanel draws its ✕ and width around it. A row's name, job
 * and last message each take their own direction (dir="auto"), so an English line in the Arabic panel is cut at its own
 * end, not its start; the full-width ones keep the panel's alignment while they fit ([text-align:-webkit-match-parent]).
 */
import { useEffect, useMemo, useState } from 'react';
import { currentGroupChat, groupChats, stripMarkdown, type Bot, type Group, type GroupChat } from '@appubot/protocol';
import { groupLead, rosterTime } from '@appubot/chat-core';
import { iso, listWords } from '@labib/ui/appWords';
import { jobWords } from '@labib/ui/chatWords';
import { MessageSquare, Pencil, SquarePen, Trash2 } from '../../components/ui/icons';
import { BotAvatar, Button, EmptyState, Spinner, Switch, cn, type TabItem } from '../../components/ui';
import { PanelTabs } from '../../components/ui/PanelTabs';
import { NEW_CHAT_ROW, PanelHeader, ROW_HOVER } from '../../components/layout/PanelChrome';
import { GroupTile } from '../../components/layout/Sidebar';
import { InlineField, RoleField } from '../bots/BotHero';
import { ComputerPanel } from '../cloud/ComputerPanel';
import { useNow } from '../../lib/hooks';
import { t } from '../../lib/i18n';
import { updateBot } from '../../lib/actions';
import { getState, ui, useStore } from '../../lib/store';
import { deleteGroup, newGroupChat, openGroupChat, updateGroup, useMemberMood } from './groups';

export type TeamTab = 'threads' | 'members' | 'computer';
const NAME_MAX = 80; // groups.update's own limit

/** the panel's tabs: the computer's screen only on a remote computer (a room had nothing else beside it before) */
export function teamTabs(remote: boolean): TeamTab[] {
  return remote ? ['threads', 'members', 'computer'] : ['threads', 'members'];
}
const TAB_WORD: Record<TeamTab, string> = { threads: 'labib.app.panel.threads', members: 'labib.ft.team.members', computer: 'labib.app.panel.computer' };

/** the tab the panel opens on: the computer's screen when that was asked for, else the threads */
export function firstTeamTab(asked: string, remote: boolean): TeamTab {
  return asked === 'computer' && remote ? 'computer' : 'threads';
}

/** a member tapped in the team's panel: that agent's chat, with its own panel open on its threads */
export function openMember(botId: string): void {
  ui.selectBot(botId);
  ui.openRight('threads');
}

/** the members in the team's order, the ones still here */
export function teamMembers(group: Group, bots: Bot[]): Bot[] {
  return group.botIds.map((id) => bots.find((b) => b.id === id)).filter((b): b is Bot => !!b);
}

/** who is in the team, under its name: "Adel, Rana and Hisham, led by Rana" */
export function teamAbout(group: Group, members: Bot[]): string {
  if (!members.length) return t('labib.ft.gr.noBotsYet');
  const who = listWords(members.map((b) => b.name)); // listWords isolates each name itself: twice hides it in Naskh
  const lead = members.find((b) => b.id === group.leadId);
  return lead ? t('labib.ft.team.led', { who, lead: iso(lead.name) }) : who;
}

/** a thread's name: its first message, else what was said last, else "New thread" (the room's own rule) */
function chatName(c: GroupChat): string {
  return c.title || (c.lastMessagePreview ? stripMarkdown(c.lastMessagePreview).slice(0, 48) : t('labib.ft.gr.newThread'));
}

function TeamThreads({ group }: { group: Group }) {
  const now = useNow();
  const [starting, setStarting] = useState(false);
  const chats = useMemo(() => [...groupChats(group)].reverse(), [group]);
  const current = currentGroupChat(group).id;
  const busy = new Set(Object.values(group.workingIn ?? {}));
  const start = async () => {
    if (starting) return;
    setStarting(true);
    await newGroupChat(group.id);
    setStarting(false);
  };
  return (
    <div className="flex h-full flex-col">
      <PanelHeader className={NEW_CHAT_ROW} /* LABIB: at the start, as in the agent's panel */ actions={<Button variant="secondary" size="sm" icon={SquarePen} loading={starting} onClick={() => void start()}>{t('labib.ft.gr.newThread')}</Button>} />
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-24">
        {chats.length ? (
          <div role="listbox" aria-label={t('labib.ft.team.threadsOf', { name: iso(group.name) })}>
            {chats.map((c) => {
              const preview = c.lastMessagePreview ? stripMarkdown(c.lastMessagePreview) : '';
              return (
                <button
                  key={c.id}
                  type="button"
                  role="option"
                  aria-selected={c.id === current}
                  onClick={() => void openGroupChat(group.id, c.id)}
                  className={cn(
                    'squircle flex w-full min-w-0 flex-col gap-px rounded-row px-2.5 py-2 text-start outline-none focus-visible:shadow-[inset_0_0_0_1.5px_var(--ab-ring)]',
                    c.id === current ? 'bg-[color-mix(in_srgb,var(--ab-fg)_8%,transparent)]' : ROW_HOVER,
                  )}
                >
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span dir="auto" className="min-w-0 truncate text-copy text-fg">{chatName(c)}</span>
                    <span className="min-w-1 flex-1" />
                    {busy.has(c.id) ? <Spinner size={11} className="shrink-0 text-muted" /> : null}
                    <time className="shrink-0 text-note tabular-nums text-muted">{rosterTime(c.lastActiveAt ?? c.createdAt, now)}</time>
                  </span>
                  <span dir="auto" className="truncate text-ui leading-[17px] text-muted [text-align:-webkit-match-parent]">{preview || t('labib.app.thread.noMessages')}</span>
                </button>
              );
            })}
          </div>
        ) : (
          <EmptyState icon={MessageSquare} title={t('labib.ft.team.noThreads')} body={t('labib.ft.team.firstMessage', { name: iso(group.name) })} />
        )}
      </div>
    </div>
  );
}

/** LABIB: a member's face in the list: at work, what it is doing in the room; needing you, that. */
function MemberFace({ group, bot, chief }: { group: Group; bot: Bot; chief: boolean }) {
  const mood = useMemberMood(group.id, bot.id) ?? (group.working.includes(bot.id) ? 'working' : 'rest');
  return <BotAvatar bot={bot} size={32} chief={chief} still={mood === 'rest'} mood={mood} />;
}

export function TeamMembers({ group, members }: { group: Group; members: Bot[] }) {
  // LABIB: the team's leader wears the gold star in it, and Labib, who leads every team, always does; a switch beside
  // each member makes it the leader or takes that off (feedback 2026-12-20 #6)
  const labibId = useStore((s) => s.system?.officeManagerId);
  const lead = groupLead(group, members);
  return (
    <div className="flex h-full flex-col">
      <PanelHeader actions={<Button variant="secondary" size="sm" icon={Pencil} onClick={() => ui.openModal({ kind: 'group', groupId: group.id })}>{t('labib.ft.gr.editTitle')}</Button>} />
      <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-24">
        <ul aria-label={t('labib.ft.team.membersOf', { name: iso(group.name) })} className="flex flex-col">
          {members.map((b) => (
            <li key={b.id} className="flex min-w-0 items-center gap-1">
              <button
                type="button"
                onClick={() => openMember(b.id)}
                aria-label={t('labib.ft.team.openMember', { name: iso(b.name) })}
                className={cn('squircle flex min-w-0 flex-1 items-center gap-3 rounded-row px-2.5 py-2 text-start outline-none focus-visible:shadow-[inset_0_0_0_1.5px_var(--ab-ring)]', ROW_HOVER)}
              >
                <MemberFace group={group} bot={b} chief={b.id === labibId || b.id === lead?.id} />
                <span className="flex min-w-0 flex-1 flex-col gap-px">
                  <span className="flex min-w-0 items-center gap-1.5">
                    <span dir="auto" className="min-w-0 truncate text-copy font-medium text-fg">{b.name}</span>
                    {b.id === lead?.id ? <span className="shrink-0 rounded-full bg-surface-2 px-1.5 text-note text-muted">{t('labib.ft.gr.lead')}</span> : null}
                  </span>
                  {b.job ? <span dir="auto" className="truncate text-ui leading-[17px] text-muted [text-align:-webkit-match-parent]">{jobWords(b.job)}</span> : null}
                </span>
              </button>
              <Switch
                className="me-2 shrink-0"
                checked={b.id === labibId || b.id === lead?.id}
                disabled={b.id === labibId}
                label={b.id === labibId ? t('labib.ft.team.labibLeads') : t('labib.ft.team.leadSwitch', { name: iso(b.name) })}
                onChange={(on) => {
                  if (on) { void updateGroup(group.id, { leadId: b.id }); return; }
                  if (group.leadId === b.id) void updateGroup(group.id, { leadId: '' });
                  if (b.chief) void updateBot(b, { chief: false });
                }}
              />
            </li>
          ))}
        </ul>
        <div className="mt-3 border-t border-border-subtle px-2.5 pt-3">
          <Button variant="ghost" size="sm" icon={Trash2} onClick={() => deleteGroup(group)} className="text-danger hover:text-danger">{t('labib.ft.gr.delete')}</Button>
        </div>
      </div>
    </div>
  );
}

/** The team's panel, for the room on screen. */
export function TeamPanel({ remote }: { remote: boolean }) {
  const group = useStore((s) => s.groups.find((g) => g.id === s.selectedGroupId));
  const bots = useStore((s) => s.bots);
  const tabs = teamTabs(remote);
  const [tab, setTab] = useState<TeamTab>(() => firstTeamTab(getState().rightTab, remote));
  // another team, or the computer's screen asked for again: start where it was asked
  const asked = useStore((s) => s.rightTab);
  useEffect(() => { setTab(firstTeamTab(asked, remote)); }, [group?.id, asked, remote]);
  if (!group) return null;
  const members = teamMembers(group, bots);
  const shown: TeamTab = tabs.includes(tab) ? tab : 'threads';
  const items: TabItem<TeamTab>[] = tabs.map((id) => ({ id, label: t(TAB_WORD[id]) }));
  return (
    <>
      <div className="-mt-3 flex shrink-0 flex-col items-center px-4 pb-4">
        <div className="flex w-full flex-col items-center">
          <span className="inline-flex p-2"><GroupTile members={members} size={72} /></span>
          <div className="mt-1.5 flex w-full max-w-[20rem] flex-col items-center gap-0.5">
            <InlineField
              key={`name:${group.id}`}
              value={group.name}
              label={t('labib.ft.team.name')}
              max={NAME_MAX}
              required
              onSave={(name) => void updateGroup(group.id, { name })}
              className="lb-title text-[19px] leading-7 text-fg"
            />
            {/* LABIB: the team's role line (wave 2 item 3): its lead writes it, the person may change it */}
            <RoleField id={group.id} value={group.role} placeholder={t('labib.role.addTeam')} onSave={(role) => void updateGroup(group.id, { role })} />
            <p className="line-clamp-2 px-2 py-0.5 text-center text-ui leading-snug text-muted">{teamAbout(group, members)}</p>
          </div>
        </div>
        {/* never wider than the panel: a row too wide for it scrolls inside its bar (RightPanel's does the same) */}
        <div className="-mx-3 mt-3 max-w-[calc(100%+24px)]"><PanelTabs label={t('labib.app.panel.tabs')} items={items} value={shown} onChange={setTab} /></div>
      </div>
      <div className="min-h-0 flex-1">
        {shown === 'threads' ? <TeamThreads group={group} /> : shown === 'members' ? <TeamMembers group={group} members={members} /> : <ComputerPanel />}
      </div>
    </>
  );
}
