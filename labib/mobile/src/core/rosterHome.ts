/**
 * Home roster model: splits pinned agents (Office manager first) for the centered hero row and merges unpinned agents +
 * groups into one sorted feed, with live search across names, roles and latest message previews.
 */
import { buildRoster, type RosterRow } from '@appubot/chat-core';
import { shownPreview, stripMarkdown, type Bot, type Group, type Thread } from '@appubot/protocol';
import { roleLine, teamPinned } from './team';

export type HomeListItem =
  | { kind: 'bot'; row: RosterRow; at: number; preview: string }
  | { kind: 'group'; group: Group; at: number; preview: string };

const botActivityAt = (row: RosterRow): number => {
  const t = row.latest ?? row.chat;
  return t ? Math.max(t.updatedAt, t.lastActiveAt ?? 0) : row.bot.createdAt;
};

const botPreview = (row: RosterRow): string => {
  const raw = shownPreview(row.latest?.lastMessagePreview ?? row.chat?.lastMessagePreview);
  return raw ? stripMarkdown(raw).replace(/\s+/g, ' ').trim() : '';
};

const groupActivityAt = (g: Group): number => g.lastActiveAt ?? g.createdAt;

export function buildHomeRoster(o: {
  bots: readonly Bot[];
  threads: readonly Thread[];
  groups: readonly Group[];
  unread: Readonly<Record<string, true>>;
  waiting: ReadonlySet<string>;
  managerId: string | undefined;
  query?: string;
}): { pinned: RosterRow[]; items: HomeListItem[] } {
  const needle = (o.query ?? '').trim().toLowerCase();
  const roster = buildRoster(o.bots, o.threads, { unread: o.unread, waiting: o.waiting });
  const { pinned: pinnedRows, rest } = teamPinned(roster, o.managerId, 99);
  const pinnedAll = pinnedRows.flatMap((r) => r.tiles);

  const botItem = (row: RosterRow): Extract<HomeListItem, { kind: 'bot' }> => ({
    kind: 'bot',
    row,
    at: botActivityAt(row),
    preview: botPreview(row),
  });

  const groupItem = (group: Group): Extract<HomeListItem, { kind: 'group' }> => ({
    kind: 'group',
    group,
    at: groupActivityAt(group),
    preview: roleLine(group),
  });

  const sortItems = (list: HomeListItem[]): HomeListItem[] =>
    list.sort((a, b) => b.at - a.at || (a.kind === 'bot' ? a.row.bot.id : a.group.id).localeCompare(b.kind === 'bot' ? b.row.bot.id : b.group.id));

  if (!needle) {
    const items = sortItems([...rest.map(botItem), ...o.groups.map(groupItem)]);
    return { pinned: pinnedAll, items };
  }

  const matchesBot = (it: Extract<HomeListItem, { kind: 'bot' }>) => {
    const hay = `${it.row.bot.name} ${roleLine(it.row.bot)} ${it.row.bot.job} ${it.preview}`.toLowerCase();
    return needle.split(/\s+/).every((w) => hay.includes(w));
  };
  const matchesGroup = (it: Extract<HomeListItem, { kind: 'group' }>) => {
    const hay = `${it.group.name} ${it.preview}`.toLowerCase();
    return needle.split(/\s+/).every((w) => hay.includes(w));
  };

  // When searching, fold pinned matches into the list and hide the hero so results sit cleanly above the keyboard.
  const matchedBots = roster.map(botItem).filter(matchesBot);
  const matchedGroups = o.groups.map(groupItem).filter(matchesGroup);
  return { pinned: [], items: sortItems([...matchedBots, ...matchedGroups]) };
}
