/**
 * Groups: a few bots that talk with each other in a room of their own to get work done together. The room keeps its
 * own messages (`GroupMessage`: the user's, each bot's, AppuBot's notes), not a thread. Who answers a message:
 * the bots it names with @Name; a message with no names from the user goes to the group's lead (a chief bot; every
 * member when there is none), one from the lead to every other member, and one from a member back to the lead. A
 * bot's reply to a group message is posted to the room as its message (it answers in its own group thread,
 * `Thread.source: 'group'`), and bots may talk among themselves for `GROUP_HOPS_MAX` messages after the user's last
 * before AppuBot pauses them.
 */
import { z } from 'zod';
import { FOLDER_NAME_MAX, FileAttachmentSchema, GoalSchema, Id, SavedRole, Timestamp } from './entities'; // LABIB: `FileAttachmentSchema`, the files a person attaches in a room

/**
 * One of a group's threads: the room starts a new conversation (`groups.newChat`) the way a bot starts a new thread,
 * each member answering it in a brand-new thread of its own. A group from before threads has none listed: its one
 * thread is the group itself (`id` = the group's id, its messages without `chatId`); `groupChats` gives it.
 */
export const GroupChatSchema = z.object({
  id: Id,
  /** its first message from the user, shortened; '' until then */
  title: z.string().default(''),
  lastMessagePreview: z.string().default(''),
  createdAt: Timestamp,
  lastActiveAt: Timestamp.optional(),
  /**
   * A goal the group works toward on its own in this thread (the lead's \`start_goal\`): while it is on, the bots' exchange
   * isn't paused after \`GROUP_HOPS_MAX\`; its budget counts the bots' messages (\`turns\` of \`maxTurns\`), and a room
   * gone quiet before it is done sends the lead on.
   */
  goal: GoalSchema.optional(),
});
export type GroupChat = z.infer<typeof GroupChatSchema>;

/** LABIB: the most a room's own `hopsMax` may be set to */
export const GROUP_HOPS_LIMIT = 50;

export const GroupSchema = z.object({
  id: Id,
  name: z.string(),
  /** its members, in the order they were added */
  botIds: z.array(Id).default([]),
  /** the member that leads it (a chief bot); absent: the first chief among the members, else no lead */
  leadId: Id.optional(),
  /**
   * LABIB: how many messages bots may send each other here after the user's last, as the person set it in the room's
   * settings; absent: `GROUP_HOPS_PER_MEMBER` for each member (`groupHopsMax`)
   */
  hopsMax: z.number().int().min(1).max(GROUP_HOPS_LIMIT).optional(),
  /**
   * LABIB: `hopsMax` was set on purpose (the room's settings, `groups.create`/`update`). A `hopsMax` stored without it is
   * a catalogue team's own `hops`, from before the default was 3 per member: the store drops it when it reads the groups.
   */
  hopsChosen: z.literal(true).optional(),
  /** LABIB: the folder the room works in (absolute, on its computer): each member answers the room there; absent: each in its own folder */
  folder: z.string().optional(),
  /** pinned to the top of the roster as a tile, like a pinned bot (`Bot.pinned`); any device sees it. Absent: not pinned */
  pinned: z.boolean().optional(),
  /** sidebar roster folder name (`Settings.rosterFolders`); separate from Labib's `folder` (working dir) */
  rosterFolder: z.string().max(FOLDER_NAME_MAX).optional().catch(undefined),
  /** LABIB: the team's role line, written by its lead or the person (`ROLE_LIMITS`, wave 2 item 3); absent: none yet */
  role: SavedRole,
  lastMessagePreview: z.string().default(''),
  /** bots taking a turn on the room's latest messages right now */
  working: z.array(Id).default([]),
  /** which thread each working bot is answering (bot id → `GroupChat.id`) */
  workingIn: z.record(z.string(), Id).default({}),
  /** its threads, oldest first (empty: only the group's first thread, see `groupChats`) */
  chats: z.array(GroupChatSchema).default([]),
  /** the thread on screen and the one a bot's `post_to_group` goes to; absent: the newest */
  currentChatId: Id.optional(),
  /**
   * The agent, model and effort every member answers the group on (each in its own group thread), over its bot's own;
   * absent: each bot runs on its own. `modelId` '' / absent: that agent's default; `effort` absent: each bot's own.
   */
  providerId: z.string().optional(),
  modelId: z.string().optional(),
  effort: z.string().optional(),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  /** when the room was last posted to */
  lastActiveAt: Timestamp.optional(),
});
export type Group = z.infer<typeof GroupSchema>;

/** LABIB: a room with no `hopsMax` of its own lets its bots send each other this many messages per member (3 members: 9) */
export const GROUP_HOPS_PER_MEMBER = 3;

/** LABIB: the default hop limit of a room of `members` members: `GROUP_HOPS_PER_MEMBER` each, held to 1..`GROUP_HOPS_LIMIT` */
export const groupHopsDefault = (members: number): number => Math.min(GROUP_HOPS_LIMIT, Math.max(1, Math.round(members) * GROUP_HOPS_PER_MEMBER));

/** LABIB: how many messages a room's bots may send each other after the user's last: its own `hopsMax`, else 3 per member */
export const groupHopsMax = (g: Pick<Group, 'botIds' | 'hopsMax'>): number => g.hopsMax ?? groupHopsDefault(g.botIds.length);

/** Who posted a room message: the user (from an app), a member bot, or AppuBot itself (a note: paused, stopped). */
export const GroupAuthorSchema = z.object({
  kind: z.enum(['user', 'bot', 'system']),
  botId: Id.optional(),
  /** the bot's name when it posted (kept, so a renamed or deleted bot still reads) */
  name: z.string().optional(),
});
export type GroupAuthor = z.infer<typeof GroupAuthorSchema>;

/** LABIB: the longest one-line version of a room message (`GroupMessage.gist`) */
export const GROUP_GIST_MAX = 160;

export const GroupMessageSchema = z.object({
  id: Id,
  groupId: Id,
  from: GroupAuthorSchema,
  text: z.string(),
  /** its thread in the group (absent: the group's first thread, whose id is the group's) */
  chatId: Id.optional(),
  /** the members it names (@Name), who answer it */
  mentions: z.array(Id).default([]),
  /** how many bot messages since the user last posted (the user's own are 0) */
  hop: z.number().int().nonnegative().default(0),
  /** a user message's id on the device that sent it (`groups.send clientId`) */
  clientId: z.string().max(100).optional(),
  /** LABIB: the message in one line, as the bot that wrote it says it (chat-core `splitGist`): what the room shows of it until
   *  it is opened. Absent: a message from before, or one with nothing more to open */
  gist: z.string().max(GROUP_GIST_MAX).optional(),
  /** LABIB: the files the person attached (`groups.send attachments`): each member gets them in its own inbox; on a bot's
   *  message, the files it handed over in that turn (`send_file`) */
  files: z.array(FileAttachmentSchema).optional(),
  createdAt: Timestamp,
});
export type GroupMessage = z.infer<typeof GroupMessageSchema>;

/**
 * One of a group's threads as another computer had it (`groups.restore`, a transfer): its messages with the bots
 * already given this computer's ids (a member that didn't come keeps only its name), new ids made here.
 */
export const GroupRestoreChatSchema = z.object({
  /** its id on the computer it came from (the group's own id there for its first thread): its members' threads follow it */
  fromId: Id.optional(),
  title: z.string().max(200).default(''),
  createdAt: Timestamp,
  messages: z.array(GroupMessageSchema.pick({ from: true, text: true, gist: true /* LABIB */, mentions: true, hop: true, createdAt: true })).max(2000),
});
export type GroupRestoreChat = z.infer<typeof GroupRestoreChatSchema>;
/** threads a `groups.restore` takes at once */
export const GROUP_RESTORE_CHATS_MAX = 100;
/** characters of messages a `groups.restore` takes at once (a transfer leaves the oldest out past it) */
export const GROUP_RESTORE_CHARS_MAX = 8_000_000;

/** a group goal's messages when the lead doesn't say */
export const GROUP_GOAL_MESSAGES_DEFAULT = 40;
/** how many members of a group take a turn at the same time (the rest wait their turn, like people in a chat: one agent process at a time per room) */
export const GROUP_TURNS_AT_ONCE = 1;
/**
 * how many messages bots may send each other in a group after the user's last one before AppuBot pauses the room
 * (LABIB: upstream's one limit for every room; Labib's rooms use `groupHopsMax`, 3 per member unless the room sets its own)
 */
export const GROUP_HOPS_MAX = 12;
/** how many room messages a group keeps */
export const GROUP_MESSAGES_MAX = 2000;
/** how long a bot waits for another bot's reply (`message_bot wait`) */
export const BOT_MESSAGE_WAIT_MS = 15 * 60_000;
/** how many times two bots may answer each other in one exchange before the caller is told to stop */
export const BOT_MESSAGE_HOPS_MAX = 6;
/**
 * how many messages bots may hand each other in a bot's chat after the user's last (`@Name` in a reply: chat-core
 * `handoffNext`) before AppuBot stops passing them on
 */
export const HANDOFF_HOPS_MAX = 6;

/** A group's threads, oldest first: its own list, else its first thread (the group's id) as from before threads. */
export function groupChats(g: Pick<Group, 'id' | 'chats' | 'createdAt' | 'lastActiveAt' | 'lastMessagePreview'>): GroupChat[] {
  if (g.chats?.length) return g.chats;
  return [{ id: g.id, title: '', lastMessagePreview: g.lastMessagePreview ?? '', createdAt: g.createdAt, ...(g.lastActiveAt ? { lastActiveAt: g.lastActiveAt } : {}) }];
}

/** The group's thread on screen: the one it names, else its newest. */
export function currentGroupChat(g: Pick<Group, 'id' | 'chats' | 'createdAt' | 'lastActiveAt' | 'lastMessagePreview' | 'currentChatId'>): GroupChat {
  const chats = groupChats(g);
  return chats.find((c) => c.id === g.currentChatId) ?? chats[chats.length - 1]!;
}

/** Which of its group's threads a room message is in. */
export function groupChatOf(m: Pick<GroupMessage, 'chatId' | 'groupId'>): string { return m.chatId ?? m.groupId; }
