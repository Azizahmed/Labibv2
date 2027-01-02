import { z } from 'zod';
// LABIB: FileAccessStatusSchema, for `fileAccess.status`
import {
  BotSchema, BotShape, ThreadSchema, GoalSchema, GOAL_TURNS_MAX, GOAL_HOURS_MAX, MessageSchema, PermissionRequestSchema, ProviderSchema, FoundProfileSchema, DeviceSchema, PairingInfoSchema, ConnectStatusSchema,
  ComputerStatusSchema, ScreenControlSchema, ComputerFrameSchema, LiveFrameSchema, LiveVideoSchema, LiveInputSchema, TeachInputSchema, SkillSchema, TeachSessionSchema, BotBundleManifestSchema, BotImportResultSchema, RoutineSchema, RoutineRunSchema, ChannelSchema, SettingsSchema, FileAccessStatusSchema /* LABIB */, SystemInfoSchema, NotificationAccessSchema, AppUpdateStatusSchema,
  FileAttachmentSchema, PowerStatusSchema, RegistryAgentSchema, SessionModelSchema, ReactionSchema, ThreadStatus, Id, Timestamp, DevicePlatform, PushRegistrationSchema, PartSchema, ComputerActionSchema, AppsStatusSchema, AppToolkitSchema, AppCategorySchema, AppConnectionSchema, MadeAppSchema, PROTOCOL_VERSION,
  VoiceStatusSchema, VOICE_SPEAK_MAX_CHARS, StorageSummarySchema, StorageEntrySchema, StoragePartId, SystemLoadSchema, MessageRev, SlashCommandSchema, FormFieldSchema, FormValue, QuestionFormSchema, MessageSearchHitSchema,
  BackupModelSchema, FOLDER_NAME_MAX, ChannelPersonSchema, MESSENGER_KINDS, MessengerSchema, WHATSAPP_MODES,
  /* LABIB: a role line (wave 2 item 3) */ RoleText,
} from './entities';
import { SpeechLanguage, SpeechVoice, VoiceModelId } from './voiceModels';
import { UsageRange, UsageScope, UsageSummarySchema } from './usage';
import { ProviderLimitsSchema } from './limits';
import { CHARACTER_BODY_MAX, CHARACTER_NAME_MAX, CHARACTER_PROMPT_MAX, CharacterDraftSchema, CharacterFaceSchema, CharacterSchema } from './characters';
import { EndpointKind, ModelEndpointSchema } from './endpoints';
import { BotExportIncludeSchema, BotExportIncludedSchema, ExportableSchema, SharedSkillTextSchema } from './transfer';
import { AgentShareContentsSchema, AgentSharePreviewSchema } from './agentShare'; // LABIB: sharing an agent
import { PasswordManagerId, PasswordManagerStateSchema, VAULT_SAVE_MANY_MAX, VaultItemFieldsSchema, VaultItemSchema, VaultKind, VaultSecretField } from './vault';
import { CloudGatewayEvents, CloudGatewayMethods, CloudVoiceTimingSchema, PhotosNowSchema, VoiceAllowanceSchema } from './cloud';
import { BackupEvents, BackupMethods } from './backup';
import { OneLabibEvents, OneLabibMethods } from './oneLabib'; // LABIB
import { LabibBridgeEvents, LabibBridgeMethods } from '@labib/bridge/wire'; // LABIB: Labib in Chrome
import { DashboardEvents, DashboardMethods } from './dashboard';
import { MeetingEvents, MeetingMethods } from './meetings'; // LABIB: Meetings
import { LibraryMethods } from './library';
import { AgentWorkflowMethods, WorkflowEvents, WorkflowMethods } from './workflows';
import { WorkflowChatEvents, WorkflowChatMethods } from './workflowChat';
import { ApiKeyGrantSchema, ApiStatusSchema } from './outside';
import {
  GitLocalSchema, GitSetupParamsSchema, GitSetupSchema, LinkEntriesSchema, LinkPutSchema, MAC_LINK_FOLDERS_MAX, MAC_PUT_TEXT_MAX, MacFilesCheckSchema, MacFilesLinkParamsSchema, PcUseCheckSchema, PcUseStatusSchema,
  MacFilesStatusSchema, MacFolderSchema, MacLinkGrantSchema, MacLinkStatusSchema,
} from './carry';
import { SnapshotPatchSchema } from './snapshotPatch'; // LABIB
import { GROUP_HOPS_LIMIT, GROUP_RESTORE_CHATS_MAX, GroupMessageSchema, GroupRestoreChatSchema, GroupSchema } from './groups';
import { ConnectorAgentToolSchema, ConnectorBots, ConnectorContentSchema, ConnectorSaveSchema, ConnectorSchema } from './connectors';
import { CloudVoiceFailure, CloudVoiceInfoSchema, CloudVoiceProviderSchema, CloudVoiceSettingsSchema } from './voiceCloud'; // LABIB: cloud voice by API (contract 3)
import { PHOTO_CALL_LIMITS, PHOTO_DAY_LIMIT, PhotoFailure, PhotoModelId, PhotoModelSchema, PhotoServiceId, PhotoSettingsSchema, PhotoShape } from './photos'; // LABIB: photos by API
import { AccountsMemberSchema, AccountsNoticeSchema, AgentAccountSchema, AgentTuningSchema } from './accounts'; // LABIB: the account pool (contract 4)

/**
 * Patch schema for `*.update` methods: same (partial) type as `schema.partial()`, but with every `.default()`
 * stripped at runtime (recursively, nested objects partial too). Zod 4 applies defaults to missing keys even
 * inside `.partial()`, which would silently reset every field the caller did not send.
 */
function stripDefaults(s: z.ZodType): z.ZodType {
  if (s instanceof z.ZodDefault) return stripDefaults(s.unwrap() as z.ZodType);
  if (s instanceof z.ZodOptional) return stripDefaults(s.unwrap() as z.ZodType).optional();
  if (s instanceof z.ZodObject) {
    const shape = s.shape as Record<string, z.ZodType>;
    return z.object(Object.fromEntries(Object.entries(shape).map(([k, v]) => [k, stripDefaults(v).optional()])));
  }
  return s;
}
export function patchOf<T extends z.ZodObject>(schema: T): ReturnType<T['partial']> {
  return stripDefaults(schema) as unknown as ReturnType<T['partial']>;
}

/* =====================================================================
 * Wire envelope (WebSocket, JSON text frames)
 *  client -> server : connect | req
 *  server -> client : hello | res | event
 * ===================================================================== */

export const DeviceIdentitySchema = z.object({ id: Id, name: z.string(), platform: DevicePlatform, appVersion: z.string().optional() });
export type DeviceIdentity = z.infer<typeof DeviceIdentitySchema>;

/**
 * What one side of a connection can read beyond its protocol version, said in the connect frame (the client's) and the
 * hello (the server's); the other side only uses a feature its peer named, so none of them needs a protocol bump.
 * `batch`: several frames packed into one `{type: 'batch', items}` text frame, in order (server → client: events and
 * answers, AppuBot Connect's route coalesces them; client → server: requests made in the same tick).
 */
export const BATCH_FEATURE = 'batch';
export const DELETE_MESSAGE_FEATURE = 'delete-message';
export const IMESSAGE_FEATURE = 'imessage';
/**
 * `unsend`: a computer that names it takes back one message still waiting for a busy bot (`chat.cancel` with
 * `messageId`); an app offers Edit and Unsend on such a message only there (one from before would stop everything).
 */
export const UNSEND_FEATURE = 'unsend';
/**
 * LABIB: `computer-frames`: a device that names it gets a picture of the screen after each step of computer use
 * (`computer.frame`), while `settings.computer.liveView` is on. No screen of ours draws them today, and each is a whole
 * screenshot, so it isn't among `GATEWAY_FEATURES` (every client names all of those): one that draws them asks itself.
 */
export const COMPUTER_FRAMES_FEATURE = 'computer-frames';
/**
 * LABIB: `snapshot-patch`: a client that names it keeps the last snapshot and says which (`snapshotId`); one that comes
 * back without a gap is sent what changed in it since (`snapshotPatch`) instead of all of it (snapshotPatch.ts).
 */
export const SNAPSHOT_PATCH_FEATURE = 'snapshot-patch';
export const GATEWAY_FEATURES: readonly string[] = [BATCH_FEATURE, DELETE_MESSAGE_FEATURE, IMESSAGE_FEATURE, UNSEND_FEATURE, SNAPSHOT_PATCH_FEATURE];
/** a batch carries at most this many frames (the server reads no more of a client's) */
export const BATCH_ITEMS_MAX = 256;
const Features = z.array(z.string().max(40)).max(32);

export const ConnectFrameSchema = z.object({
  type: z.literal('connect'),
  protocolVersion: z.number().default(PROTOCOL_VERSION),
  /** the oldest protocol the client still speaks (absent from clients that predate it: only its own) */
  minProtocolVersion: z.number().optional(),
  token: z.string(),
  device: DeviceIdentitySchema,
  /** resume: last event seq the client has seen (server replays if it can) */
  lastSeq: z.number().optional(),
  /** resume: the `bootId` of the hello `lastSeq` counts from (a restarted server numbers its events from 0 again) */
  bootId: z.string().max(100).optional(),
  /** LABIB: resume: the hello's `snapshotId` the client still has the snapshot of (`SNAPSHOT_PATCH_FEATURE`) */
  snapshotId: z.string().max(100).optional(),
  /** what the client reads beyond its protocol (`GATEWAY_FEATURES`; absent from clients that predate it: none) */
  features: Features.optional(),
});
export type ConnectFrame = z.infer<typeof ConnectFrameSchema>;

export const SnapshotSchema = z.object({
  bots: z.array(BotSchema),
  threads: z.array(ThreadSchema),
  providers: z.array(ProviderSchema),
  pendingPermissions: z.array(PermissionRequestSchema),
  computer: ComputerStatusSchema,
  settings: SettingsSchema,
  system: SystemInfoSchema,
  devices: z.array(DeviceSchema),
  routines: z.array(RoutineSchema),
  channels: z.array(ChannelSchema),
  /** Slack, Discord, WhatsApp QR, and iMessage messengers (`messengers.*`) */
  messengers: z.array(MessengerSchema).optional(),
  skills: z.array(SkillSchema),
  /** speech on this computer: which models are downloaded (absent from servers that predate it) */
  voice: VoiceStatusSchema.optional(),
  /** the custom characters bots can wear (absent from servers that predate them: no Generate or Import there) */
  characters: z.array(CharacterSchema).optional(),
  /** the agents' plan limits as last read (`providers.limits`; absent from servers that predate them) */
  limits: z.array(ProviderLimitsSchema).optional(),
  /** groups of bots (`groups.*`; absent from servers that predate them: no Groups there) */
  groups: z.array(GroupSchema).optional(),
});
export type Snapshot = z.infer<typeof SnapshotSchema>;

export const HelloFrameSchema = z.object({
  type: z.literal('hello'),
  ok: z.literal(true),
  serverVersion: z.string(),
  /** the server's own protocol */
  protocolVersion: z.number(),
  /** the oldest protocol the server still speaks (absent from servers that predate it: only its own) */
  minProtocolVersion: z.number().optional(),
  /** the protocol this connection speaks: the lower of the two sides' (absent from servers that predate it) */
  agreedProtocolVersion: z.number().optional(),
  deviceId: Id,
  role: z.enum(['owner', 'full', 'limited', 'agent']),
  seq: z.number(),
  /** this run of the server (random per launch): event seqs only mean something within one run */
  bootId: z.string().optional(),
  /**
   * a resume (`lastSeq`) that couldn't be replayed in full: the server restarted (another `bootId`) or no longer has
   * the events missed. What the client kept from before (messages streamed live) may be stale: fetch it again.
   */
  gap: z.boolean().optional(),
  /** what the server reads beyond its protocol (`GATEWAY_FEATURES`; absent from servers that predate it: none) */
  features: Features.optional(),
  /** everything there is to show; absent only when `snapshotPatch` is there */
  snapshot: SnapshotSchema.optional(),
  /** LABIB: instead of `snapshot`, to a client that has the one it names: what is different in it now */
  snapshotPatch: SnapshotPatchSchema.optional(),
  /**
   * LABIB: with `snapshotPatch`: the seq of the last missed event that follows (absent: none does). The snapshot is how
   * things are after them, so the client takes them first, then it.
   */
  replayTo: z.number().optional(),
  /** LABIB: what to call the snapshot this hello leaves the client with, when it comes back */
  snapshotId: z.string().optional(),
});
export const HelloErrorFrameSchema = z.object({
  type: z.literal('hello'), ok: z.literal(false), error: z.string(), code: z.enum(['unauthorized', 'protocol_mismatch', 'revoked', 'bad_connect']),
  /** `protocol_mismatch`: which side is too old and must update (absent from servers that predate it) */
  update: z.enum(['client', 'server']).optional(),
  /** `protocol_mismatch`: the server's protocol range and app version, so the client can say what to update */
  protocolVersion: z.number().optional(),
  minProtocolVersion: z.number().optional(),
  serverVersion: z.string().optional(),
});
export type HelloFrame = z.infer<typeof HelloFrameSchema> | z.infer<typeof HelloErrorFrameSchema>;

export const ReqFrameSchema = z.object({ type: z.literal('req'), id: z.string(), method: z.string(), params: z.unknown().optional() });
export const ResFrameSchema = z.object({ type: z.literal('res'), id: z.string(), ok: z.boolean(), result: z.unknown().optional(), error: z.object({ code: z.string(), message: z.string(), data: z.unknown().optional() }).optional() });
export const EventFrameSchema = z.object({ type: z.literal('event'), event: z.string(), payload: z.unknown(), seq: z.number() });
export type ReqFrame = z.infer<typeof ReqFrameSchema>;
export type ResFrame = z.infer<typeof ResFrameSchema>;
export type EventFrame = z.infer<typeof EventFrameSchema>;

/**
 * Several frames in one (`BATCH_FEATURE`, only to a peer that named it), handled in order as if each had come alone.
 * The server's carry events (each with its own `seq`, rising) and answers; a client's, requests.
 */
export const BatchFrameSchema = z.object({ type: z.literal('batch'), items: z.array(z.union([EventFrameSchema, ResFrameSchema])) });
export const ClientBatchFrameSchema = z.object({ type: z.literal('batch'), items: z.array(ReqFrameSchema).max(BATCH_ITEMS_MAX) });
export type BatchFrame = z.infer<typeof BatchFrameSchema>;

export const ClientFrameSchema = z.discriminatedUnion('type', [ConnectFrameSchema, ReqFrameSchema, ClientBatchFrameSchema]);
export const ServerFrameSchema = z.union([HelloFrameSchema, HelloErrorFrameSchema, ResFrameSchema, EventFrameSchema, BatchFrameSchema]);

/* =====================================================================
 * Methods: name -> { params, result }
 * ===================================================================== */
const Empty = z.object({}).default({});

/** LABIB: a bot's outward action counting down with Undo (labib/packages/outward `OutwardHold`) */
export const OutwardKindSchema = z.enum(['send', 'post', 'pay', 'delete']);
/**
 * LABIB: what an outward action does, in parts a language can say (labib/packages/outward `actionLabel`): the app as it
 * names itself, a verb and an object from the package's word lists, and where it goes
 */
export const OutwardActionSchema = z.object({ app: z.string(), verb: z.string(), object: z.string().optional(), to: z.string().optional() });
export const OutwardHoldSchema = z.object({
  id: z.string(), threadId: z.string(), botId: z.string(), kind: OutwardKindSchema,
  /** the tools it runs, by name and as a person reads them in English (`Gmail · send email`) */
  tools: z.array(z.string()), labels: z.array(z.string()),
  /** the same in parts, so the computer and the phone say it in the person's language; absent from an older computer */
  actions: z.array(OutwardActionSchema).optional(),
  /** LABIB: where it was caught (`network`: the network hold, docs/design/network-hold.md); absent from an older computer */
  via: z.enum(['tool', 'command', 'web', 'network']).optional(),
  createdAt: z.number(),
  /** the whole countdown, and what was left of it when this was sent: each device counts down from when it hears it */
  delayMs: z.number(), leftMs: z.number(),
});
export type OutwardHoldInfo = z.infer<typeof OutwardHoldSchema>;
/** LABIB: one that ended, as the computer's record keeps it (labib/packages/outward `OutwardRecord`) */
export const OutwardEntrySchema = z.object({
  id: z.string(), at: z.number(), threadId: z.string(), botId: z.string(), bot: z.string().optional(), kind: OutwardKindSchema,
  labels: z.array(z.string()), actions: z.array(OutwardActionSchema), outcome: z.enum(['done', 'failed', 'undone', 'stopped']),
});
/** `voice.warm` / `voice.prepare`: one half of voice alone (a computer from before strips the key and does both) */
const VoiceOnly = z.object({ only: z.enum(['voice', 'speech']).optional() }).default({});
const VoiceWarmParams = z.object({ only: z.enum(['voice', 'speech']).optional(), /* LABIB: warm the agent's own voice */ botId: Id.optional() }).default({});

/** where a page of history ends: the oldest message the caller has (see `threads.history`, `bots.history`) */
const HistoryCursor = z.object({ id: Id, createdAt: Timestamp, role: z.enum(['user', 'agent']) });

/** what a bot may change on itself or another bot (agent.bots.update); patchOf, so unsent fields stay as they are */
/**
 * What a bot may change of itself or another bot (`agent.bots.update`). `appsTurnOn`/`appsTurnOff` switch single apps
 * (Composio slugs) for that bot. What grants abilities (computer use or apps on, Bypass permissions, another agent)
 * and another bot's name/job/instructions wait for the user's "Allow" in the caller's chat.
 */
export const AgentBotPatch = patchOf(BotSchema.pick({
  name: true, color: true, shape: true, characterId: true, job: true, instructions: true, providerId: true, modelId: true, modeId: true, effort: true, fast: true, computerUse: true, chief: true,
})).extend({ appsTurnOn: z.array(z.string()).optional(), appsTurnOff: z.array(z.string()).optional() });
export const AgentBotSummarySchema = z.object({
  id: Id, name: z.string(), job: z.string(), providerId: Id, /** its agent as the apps name it ("Claude Code · Work") */ agent: z.string(), isYou: z.boolean(),
  status: ThreadStatus, lastMessagePreview: z.string().optional(),
  /** a chief: may message every bot at once and leads its groups */
  chief: z.boolean().default(false),
});
/** An agent a bot can run on (`patch.providerId`): installed and switched on. */
export const AgentChoiceSchema = z.object({ id: Id, name: z.string(), account: z.string().optional(), loggedIn: z.boolean() });
export const AgentBotDetailSchema = z.object({
  bot: BotSchema.omit({ autoApprove: true, emoji: true }),
  isYou: z.boolean(),
  /** its agent as the apps name it */
  agent: z.string(),
  /** models its agent offers (from its chat), for `patch.modelId` */
  models: z.array(SessionModelSchema),
  /** reasoning efforts of its current model, for `patch.effort` */
  efforts: z.array(SessionModelSchema).default([]),
  /** its current model offers fast mode, for `patch.fast` */
  fastAvailable: z.boolean().default(false),
  /** permission modes its agent offers, for `patch.modeId` */
  modes: z.array(z.object({ id: z.string(), name: z.string(), description: z.string().optional() })).default([]),
  /** agents it can run on, for `patch.providerId` */
  agents: z.array(AgentChoiceSchema).default([]),
  /** apps connected on this Mac and whether this bot may use each */
  apps: z.array(z.object({ slug: z.string(), name: z.string(), on: z.boolean() })).default([]),
  /** the agent new bots start on (Settings › General › Agent for new bots) */
  defaultAgentId: Id.optional(),
  /** the custom character it wears (instead of its shape), and the library's, for `patch.characterId` */
  character: z.object({ id: Id, name: z.string() }).optional(),
  characters: z.array(z.object({ id: Id, name: z.string() })).default([]),
});
export const AgentHistoryMessageSchema = z.object({
  id: Id, role: z.enum(['user', 'agent']), createdAt: Timestamp,
  via: z.enum(['desktop', 'mobile', 'routine', 'channel', 'system', 'bot']),
  /** the message as text: tool calls summarised in one line each, no images or file contents */
  text: z.string(),
});

/** Longest page HTML a bot may send with `show_page` (its built-in images come on top). */
export const PAGE_HTML_MAX = 1_000_000;

/** An agent's CLI login run on this computer for a device elsewhere (`providers.deviceLogin.*`): what to show and do. */
export const DeviceLoginSchema = z.object({
  id: Id,
  methodId: z.string().optional(),
  /** `waiting`: the user has to act on `url`/`code`/`prompt`; `done`: signed in; `failed`: see `message` */
  state: z.enum(['starting', 'waiting', 'done', 'failed']),
  /** the link to open (on any device) */
  url: z.string().optional(),
  /** the one-time code to enter on that page (Codex's device code) */
  code: z.string().optional(),
  /** the login waits for a code to be pasted back here (`providers.deviceLogin.code`): the prompt's own words */
  prompt: z.string().optional(),
  message: z.string().optional(),
  startedAt: Timestamp,
  /** when the code stops working, if the CLI said */
  expiresAt: Timestamp.optional(),
  /**
   * The sign-in comes back to this computer (`http://localhost:<port><path>?code=…`, where the agent listens): a device
   * that can listen on that port itself (the desktop app) opens `url` in its own browser, catches the return and sends
   * its address with `providers.deviceLogin.finish`; any other device may paste the address its browser ended on (the
   * page that didn't load). Absent from computers from before (they never ask for `finish`).
   */
  relay: z.object({ url: z.string(), port: z.number().int().min(1).max(65535), path: z.string() }).optional(),
});
export type DeviceLogin = z.infer<typeof DeviceLoginSchema>;

/** what `vault.save` takes: an item's fields, and the secrets to set (left out: kept; '': cleared) */
const VaultSaveSchema = VaultItemFieldsSchema.extend({
  id: Id.optional(), kind: VaultKind,
  secrets: z.object({ password: z.string().max(1000), number: z.string().max(40), cvc: z.string().max(8), key: z.string().max(8192) }).partial().optional(),
});

// LABIB: what a bot learned from a conversation on its own (labib/packages/learning), and the switches (`learning.*`)
export const LearnedItemSchema = z.object({
  id: Id, botId: Id, threadId: Id.optional(), kind: z.enum(['memory', 'skill']), text: z.string(), skill: z.string().optional(),
  signals: z.array(z.string()).default([]), createdAt: Timestamp, undoneAt: Timestamp.optional(),
  /** `waiting` for the person to keep it (nothing is written yet), or `discarded` by them (`undoneAt` too); none: kept, or undone */
  status: z.enum(['waiting', 'discarded']).optional(),
  /** the person's own words a lesson was worked out from */
  quote: z.string().optional(),
  /** a waiting skill: what would be written, and the skill's text now when it would change one */
  proposal: z.object({ description: z.string(), body: z.string(), before: z.object({ description: z.string(), body: z.string() }).optional() }).optional(),
});
export type LearnedItem = z.infer<typeof LearnedItemSchema>;
export const LearningStateSchema = z.object({
  /** the global switch (off: no bot learns on its own) */
  enabled: z.boolean(),
  /** the bot asked about: whether it learns from its conversations */
  bot: z.object({ id: Id, learn: z.boolean() }).optional(),
  /** what it learned, newest first (kept and undone) */
  items: z.array(LearnedItemSchema).default([]),
  /**
   * How often the bot asked about was corrected, counted from its chats: runs of seven days, oldest first, the last one
   * ending now. `requests`: what people asked it for and it answered; `corrected`: how many of those they corrected.
   */
  corrections: z.array(z.object({ start: Timestamp, requests: z.number().int(), corrected: z.number().int() })).optional(),
});
export type LearningState = z.infer<typeof LearningStateSchema>;
// LABIB: workspaces (labib/packages/workspaces): separate data sets on one computer, Personal (today's data) and others
// beside it. `mark` is a colour and a pattern (no two items on a computer share the pair) and an uploaded logo;
// `current` is the one the computer serves now; `muted` silences that workspace's notifications only.
export const WorkspaceMarkSchema = z.object({ colour: z.number().int().min(0).max(11), pattern: z.number().int().min(0).max(11), logo: Id.optional() });
export type WorkspaceMark = z.infer<typeof WorkspaceMarkSchema>;
export const WorkspaceSchema = z.object({
  id: z.string(), name: z.string().min(1).max(60), kind: z.enum(['local', 'team']), mark: WorkspaceMarkSchema,
  state: z.enum(['active', 'archived']), current: z.boolean(), createdAt: z.number(), usedAt: z.number().optional(),
  archivedAt: z.number().optional(), muted: z.boolean().default(false),
  // LABIB: (team workspaces, 2C) a team workspace's team (`CloudTeamSummary.id`): the cloud computer the window points at
  team: z.string().optional(),
  // LABIB: (the phone's switcher, 2D) a team workspace's computer's public address, once the account has read it: a phone
  // opens the team there only when it is paired with that computer (its pairing's host is this address's)
  teamUrl: z.string().optional(),
});
export type Workspace = z.infer<typeof WorkspaceSchema>;
// LABIB: My tasks (labib/packages/tasks): the person's tasks, kept on the computer in each workspace's data folder and
// never on the backend. `assignee`/`source` name a person (`id`: a team member; absent: the computer's own person) or a
// bot (`id`: its id). `owner` is whose task it is on a team's computer (absent: the computer's own person); `shared`
// shows it to every member. A task a bot captured carries `review` (`pending` until the person keeps or dismisses it);
// `suggested` marks what the Office manager suggested (a priority, a due date). Dates are the day alone (YYYY-MM-DD).
// LABIB: a due day may carry a time (`time`, HH:MM on the computer's clock) and a meeting its length (`duration`, in
// minutes); a task with neither is all day, as every task was before. `calendar` is the event a synced task was copied
// to (labib/packages/tasks `sync.ts`), set by the computer alone.
export const TaskTimeSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const TaskDurationSchema = z.number().int().min(5).max(1440);
export const TaskCalendarLinkSchema = z.object({ app: z.string().min(1).max(80), eventId: z.string().min(1).max(1024), url: z.string().max(2048).optional(), sig: z.string().max(2048).optional() });
export type TaskCalendarLink = z.infer<typeof TaskCalendarLinkSchema>;
export const TaskStatusSchema = z.enum(['todo', 'in_progress', 'done']);
export type TaskStatus = z.infer<typeof TaskStatusSchema>;
export const TaskPrioritySchema = z.enum(['urgent', 'high', 'normal', 'low']);
export type TaskPriority = z.infer<typeof TaskPrioritySchema>;
export const TaskDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
export const TaskWhoSchema = z.object({ kind: z.enum(['person', 'bot']), id: z.string().min(1).max(200).optional() });
export type TaskWho = z.infer<typeof TaskWhoSchema>;
export const TaskSchema = z.object({
  id: Id,
  title: z.string().min(1).max(300),
  notes: z.string().max(4000).default(''),
  status: TaskStatusSchema,
  priority: TaskPrioritySchema,
  due: TaskDateSchema.optional(),
  time: TaskTimeSchema.optional(), // LABIB: the due day's time and a meeting's length (above)
  duration: TaskDurationSchema.optional(),
  start: TaskDateSchema.optional(),
  assignee: TaskWhoSchema,
  owner: z.string().optional(),
  shared: z.boolean().default(false),
  team: z.string().max(60).optional(),
  parentId: Id.optional(),
  blockedBy: z.array(Id).default([]),
  source: TaskWhoSchema.extend({ threadId: Id.optional() }),
  review: z.enum(['pending', 'kept', 'dismissed']).optional(),
  suggested: z.array(z.enum(['priority', 'due'])).default([]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
  doneAt: Timestamp.optional(),
  calendar: TaskCalendarLinkSchema.optional(), // LABIB: the calendar event it is synced to
  note: Id.optional(), // LABIB: the note it was sent from (Notes' Send to Tasks): the task opens it
});
export type Task = z.infer<typeof TaskSchema>;
/** what `tasks.add` takes (a bot's call is narrowed further in the core: labib/packages/tasks `rules.ts`) */
export const TaskInputSchema = z.object({
  title: z.string().trim().min(1).max(300),
  notes: z.string().max(4000).optional(),
  status: TaskStatusSchema.optional(),
  priority: TaskPrioritySchema.optional(),
  due: TaskDateSchema.optional(),
  time: TaskTimeSchema.optional(), // LABIB: the due day's time and a meeting's length
  duration: TaskDurationSchema.optional(),
  start: TaskDateSchema.optional(),
  assignee: TaskWhoSchema.optional(),
  shared: z.boolean().optional(),
  team: z.string().max(60).optional(),
  parentId: Id.optional(),
  blockedBy: z.array(Id).max(50).optional(),
  note: Id.optional(), // LABIB: the note a checklist line was sent from (a person's call only: a bot's is not carried)
});
/** what `tasks.update` changes: `null` clears a date, the team or the parent */
export const TaskPatchSchema = z.object({
  title: z.string().trim().min(1).max(300).optional(),
  notes: z.string().max(4000).optional(),
  status: TaskStatusSchema.optional(),
  priority: TaskPrioritySchema.optional(),
  due: TaskDateSchema.nullable().optional(),
  time: TaskTimeSchema.nullable().optional(), // LABIB: the due day's time and a meeting's length (null clears)
  duration: TaskDurationSchema.nullable().optional(),
  start: TaskDateSchema.nullable().optional(),
  assignee: TaskWhoSchema.optional(),
  shared: z.boolean().optional(),
  team: z.string().max(60).nullable().optional(),
  parentId: Id.nullable().optional(),
  blockedBy: z.array(Id).max(50).optional(),
  review: z.enum(['kept', 'dismissed']).optional(),
});
export type TaskPatch = z.infer<typeof TaskPatchSchema>;
// LABIB: My tasks' calendar sync (labib/packages/tasks `sync.ts`), see `tasks.sync.*`
export const TaskSyncStateSchema = z.object({
  app: z.string().nullable(),
  apps: z.array(z.object({ slug: z.string(), name: z.string() })),
  error: z.string().optional(),
});
export type TaskSyncState = z.infer<typeof TaskSyncStateSchema>;
// LABIB: Notes (labib/packages/notes, from the owner's gonote): Markdown notes kept on the computer in each workspace's
// data folder (one `.md` file per note), never on the backend. `owner` is whose note it is on a team's computer (absent:
// the computer's own person) and `shared` shows it to every member; `source` is who made it (a bot's note is marked as
// the bot's). Images and files in a note are the computer's own files (`/files/<id>`, the gateway's upload).
export const NOTE_BODY_MAX = 1_000_000;
export const NoteTagSchema = z.string().trim().min(1).max(40);
export const NoteSchema = z.object({
  id: Id,
  title: z.string().max(300),
  body: z.string().max(NOTE_BODY_MAX),
  tags: z.array(NoteTagSchema).max(30).default([]),
  owner: z.string().optional(),
  shared: z.boolean().default(false),
  pinned: z.boolean().default(false),
  source: TaskWhoSchema.extend({ threadId: Id.optional() }),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Note = z.infer<typeof NoteSchema>;
/** a note in the list: no body, its first words (`preview`) and its first picture (`image`, a `/files/<id>` or a link) */
export const NoteSummarySchema = NoteSchema.omit({ body: true }).extend({ preview: z.string().max(400), image: z.string().max(2048).optional() });
export type NoteSummary = z.infer<typeof NoteSummarySchema>;
// LABIB: Share links (labib/packages/share): a page a bot showed (`show_page`), published at the cloud computer's own
// address `https://<id>.c.labib.bot/p/<key>` once the person allows it on a card in the chat. The page stays on the
// computer (never on the backend); anyone with the link can open it until it expires or is revoked. Every limit is here,
// so a change is one line (the owner's values, 2026-12-06, until they say otherwise).
/** LABIB: an uploaded skill's limits (`skills.install`): the package as sent, and what it unpacks to. */
export const SKILL_UPLOAD = {
  /** the .md / .skill / .zip file as picked */
  packageMax: 10 * 1024 * 1024,
  /** every file inside, unpacked, together */
  unpackedMax: 50 * 1024 * 1024,
  /** files inside a package */
  filesMax: 500,
  /** the SKILL.md itself */
  skillMdMax: 512 * 1024,
} as const;

export const SHARE_LIMITS = {
  /** how long a link works when the bot asks for nothing else */
  daysDefault: 30,
  /** the longest a bot may ask for */
  daysMax: 90,
  /** links live at once on one computer */
  liveMax: 50,
  /** the page's size as it is shared (its pictures built in) */
  pageBytesMax: 2_000_000,
  /** views per minute from one visitor's address, and from everyone on one computer */
  viewsPerMinutePerVisitor: 60,
  viewsPerMinutePerComputer: 600,
  /** LABIB: a link's own password: its length, and how often it may be tried in a minute by one visitor and by everyone */
  passwordMin: 6,
  passwordMax: 128,
  passwordTriesPerVisitor: 5,
  passwordTriesPerLink: 30,
} as const;
// LABIB: an agent's reference files (labib/packages/knowledge): what one file, one agent and one tool call may hold
export const KNOWLEDGE_LIMITS = {
  /** a file larger than this is listed but not searchable */
  fileBytesMax: 25 * 1024 * 1024,
  /** files one agent keeps (its reference files and the chat attachments it was sent) */
  filesPerAgent: 500,
  /** hits one search gives at most */
  searchMax: 10,
  /** the most of a file one read gives: lines, and bytes */
  readLinesMax: 200,
  readBytesMax: 8 * 1024,
  /** a hit's words around what matched */
  snippetChars: 250,
  /** the list of reference files at the start of a chat */
  prefaceCharsMax: 1500,
} as const;
/**
 * Where a file stands: `indexing` (waiting or being read), `ready` (searchable), `image_only` (pictures or a scanned
 * PDF: no text to search), `too_large` (over `fileBytesMax`), `unsupported` (a kind this computer can't read, PDFs on
 * the desktop app among them), `failed` (it couldn't be read), `blocked` (a secret's kind: .env, keys, certificates).
 */
export const KnowledgeStatusSchema = z.enum(['indexing', 'ready', 'image_only', 'too_large', 'unsupported', 'failed', 'blocked']);
export type KnowledgeStatus = z.infer<typeof KnowledgeStatusSchema>;
export const KnowledgeFileSchema = z.object({
  /** the stored file's id (`files.*`), also the id the agent's tools take */
  fileId: Id,
  name: z.string(),
  mimeType: z.string(),
  size: z.number().int().nonnegative(),
  addedAt: Timestamp,
  /** added as a reference (Add files or a pin) rather than only sent in a chat */
  reference: z.boolean(),
  pinned: z.boolean(),
  status: KnowledgeStatusSchema,
  /** what was found: headings, slides, sheets, pages and lines, once it is searchable */
  counts: z.object({ headings: z.number().int(), slides: z.number().int(), sheets: z.number().int(), pages: z.number().int(), lines: z.number().int() }).partial().optional(),
});
export type KnowledgeFile = z.infer<typeof KnowledgeFileSchema>;
export const KnowledgeHitSchema = z.object({
  fileId: Id,
  name: z.string(),
  /** the headings over the hit, outermost first ("Budget › Salaries"), or a slide's or sheet's */
  heading: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
  snippet: z.string(),
});
export type KnowledgeHit = z.infer<typeof KnowledgeHitSchema>;
export const KnowledgeOutlineItemSchema = z.object({
  kind: z.enum(['heading', 'slide', 'sheet', 'page']),
  level: z.number().int().min(1).max(6),
  title: z.string(),
  startLine: z.number().int().positive(),
  endLine: z.number().int().positive(),
});
export type KnowledgeOutlineItem = z.infer<typeof KnowledgeOutlineItemSchema>;
/** a link's key: 32 random bytes as base64url (256 bits), 43 characters */
export const SHARE_KEY_RE = /^[A-Za-z0-9_-]{43}$/;
export const SharedPageSchema = z.object({
  id: Id,
  /**
   * LABIB: what the link shares: a page a bot showed, an agent the person shared (`bots.share.link`), or one dashboard,
   * as it is each time the link is opened (`shares.createDashboard`)
   */
  kind: z.enum(['page', 'agent', 'dashboard']).default('page'),
  title: z.string().max(120),
  /** the public link (it carries the key: whoever has it opens the page) */
  url: z.string(),
  /** the agent it came from (a dashboard is nobody's) */
  botId: Id.optional(),
  botName: z.string().optional(),
  threadId: Id.optional(),
  /** LABIB: the page (a file) or the dashboard it shows, so its menu finds its link */
  pageId: Id.optional(),
  boardId: Id.optional(),
  /** LABIB: whether it asks for a password (the password itself is never sent, nor kept) */
  password: z.boolean().optional(),
  bytes: z.number().int().nonnegative(),
  views: z.number().int().nonnegative().default(0),
  createdAt: Timestamp,
  expiresAt: Timestamp,
});
export type SharedPage = z.infer<typeof SharedPageSchema>;
/** LABIB: a link's password as the person chooses it */
const SharePasswordSchema = z.string().min(SHARE_LIMITS.passwordMin).max(SHARE_LIMITS.passwordMax);
export const NoteInputSchema = z.object({
  title: z.string().trim().max(300).optional(),
  body: z.string().max(NOTE_BODY_MAX).optional(),
  tags: z.array(NoteTagSchema).max(30).optional(),
  shared: z.boolean().optional(),
  pinned: z.boolean().optional(),
});
export type NoteInput = z.infer<typeof NoteInputSchema>;
export const NotePatchSchema = NoteInputSchema;
export type NotePatch = z.infer<typeof NotePatchSchema>;
export const JoinRequestSchema = z.object({ id: z.string(), email: z.string(), name: z.string().optional(), at: z.number() });
// LABIB: the members panel (item 80): a team workspace's people as the computer's Labib account reads them, for the phone
// (the window reads `cloudAccount.team`). `panel`: the team's plan has the panel and the person asking is an admin, so
// `lastActiveAt` is told and `workspaces.suspendMember` works; without it the list is the simple one. The backend checks
// the admin and the plan by id; nothing here is trusted from the device. What a member may use, and their usage, come
// later as more optional fields of a member.
export const WorkspaceMemberSchema = z.object({
  id: z.string(), email: z.string(), role: z.enum(['admin', 'member']), status: z.enum(['active', 'invited', 'suspended']), since: z.number(),
  lastActiveAt: z.number().optional(), you: z.boolean().optional(), owner: z.boolean().optional(),
});
export type WorkspaceMember = z.infer<typeof WorkspaceMemberSchema>;
export const WorkspaceMembersSchema = z.object({ panel: z.boolean(), canManage: z.boolean(), members: z.array(WorkspaceMemberSchema) });
export type WorkspaceMembers = z.infer<typeof WorkspaceMembersSchema>;
// LABIB: one entry of the developer Inspector (labib/packages/inspector, `inspector.read`): a JSON-RPC message between
// Labib and a chat's agent (`acp`; `send`: to the agent), a bot's call through the bridge (`gateway`: the call `send`,
// its answer `recv`) or a moment of the session's life (`life`). `data` is the message as it passed, secrets redacted.
// `id` stays while a run of message or thought chunks grows into one entry; `seq` is bumped each time it grows.
export const InspectorEventSchema = z.object({
  id: z.number().int(),
  seq: z.number().int(),
  ts: Timestamp,
  threadId: z.string(),
  botId: z.string().optional(),
  source: z.enum(['acp', 'gateway', 'life']),
  dir: z.enum(['send', 'recv']).optional(),
  /** prompt, message, thought, tool, plan, update, permission, result, error, rpc, gateway, life */
  kind: z.string(),
  method: z.string().optional(),
  label: z.string(),
  rpcId: z.union([z.string(), z.number()]).optional(),
  durationMs: z.number().optional(),
  error: z.string().optional(),
  /** chunks merged into this entry */
  count: z.number().int().optional(),
  data: z.unknown(),
});
export type InspectorEvent = z.infer<typeof InspectorEventSchema>;
const InspectorStatusSchema = z.object({ enabled: z.boolean(), events: z.number().int(), threads: z.number().int() });
// LABIB: Labib's other chat channels (labib/packages/channels): Slack, Discord, WhatsApp and Microsoft Teams. Each is
// one app or bot of the person's own on that platform, wired to one of their bots. Its credentials stay on the computer:
// this shape only says which are saved (`saved`), never what they are.
export const ChatPlatformSchema = z.enum(['slack', 'discord', 'whatsapp', 'teams']);
export type ChatPlatform = z.infer<typeof ChatPlatformSchema>;
export const ChatChannelSchema = z.object({
  id: z.string().min(1), platform: ChatPlatformSchema, botId: Id.optional(), enabled: z.boolean().default(false),
  status: z.enum(['stopped', 'running', 'error']).default('stopped'), error: z.string().optional(),
  /** the platform's user ids that may talk to the bot (pairing adds one) */
  allowedUsers: z.array(z.string()).default([]), pairingCode: z.string().optional(),
  /** what the platform calls the bot (@name, a phone number) once connected */
  handle: z.string().optional(),
  saved: z.array(z.string()).default([]),
  /** its saved credentials can't be opened on this computer (the key that sealed them is gone or another): paste them again */
  locked: z.boolean().optional(),
  /** WhatsApp, Teams: where the platform must deliver (this computer's public address); absent without one */
  webhookUrl: z.string().optional(),
  /** WhatsApp: the verify token to type into Meta's webhook settings */
  verifyToken: z.string().optional(),
});
export type ChatChannel = z.infer<typeof ChatChannelSchema>;

// LABIB: the Browser tab of a bot's panel (labib/packages/webmcp, `web.tabs`)
// a page of the Labib browser, as the panel shows it
export const WebTabSchema = z.object({
  id: z.string(),              // the webmcp tab id
  threadId: Id,                // the chat it belongs to
  title: z.string(),
  url: z.string(),
  tools: z.number().int(),     // WebMCP tools the page offers now
  busy: z.boolean(),           // the bot is acting on it right now
  loading: z.boolean(),
  canBack: z.boolean(),
  canForward: z.boolean(),
  docked: z.boolean(),         // shown in the panel right now
});
export type WebTab = z.infer<typeof WebTabSchema>;
// a site a chat of the bot may use without asking (Remove takes it back)
export const WebSiteGrantSchema = z.object({ threadId: Id, site: z.string() });
export type WebSiteGrant = z.infer<typeof WebSiteGrantSchema>;
// LABIB: one synced Labib (docs/SYNC-PLAN.md): an operation as the copies swap them (desktop core `sync/ops.ts`)
export const SyncOpSchema = z.object({
  h: z.string().max(80), c: z.string().max(40), k: z.string().max(400), f: z.string().max(1100).optional(),
  v: z.unknown().optional(), d: z.literal(1).optional(),
});
export type SyncOpWire = z.infer<typeof SyncOpSchema>;
const SyncVector = z.record(z.string().max(40), z.string().max(80));
const Sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const SyncKeys = z.array(z.object({ id: z.string().regex(/^[0-9a-f]{16}$/), key: z.string().max(64), at: z.number() })).max(32);

export const Methods = {
  /*
   * LABIB: one synced Labib (docs/SYNC-PLAN.md, Phase 2): the person's computer swaps operations and files' bytes
   * with their cloud computer, which answers these (desktop core `sync/peer.ts` `localPeer`). The owner's own
   * devices only, never a team member's; `unavailable` where sync is off.
   */
  'sync.hello': { params: Empty, result: z.object({ node: z.string(), vector: SyncVector }) },
  // LABIB: Phase 4: the keys the synced secrets are sealed with, each side given the other's (owner devices only)
  'sync.keys': { params: z.object({ keys: SyncKeys }), result: z.object({ keys: SyncKeys }) },
  'sync.receive': { params: z.object({ ops: z.array(SyncOpSchema).max(2_000) }), result: z.object({ applied: z.number().int(), vector: SyncVector }) },
  'sync.missing': { params: z.object({ vector: SyncVector, limit: z.number().int().min(1).max(2_000) }), result: z.object({ ops: z.array(SyncOpSchema), more: z.boolean() }) },
  'sync.wanted': { params: Empty, result: z.array(Sha256) },
  /** what a copy holds, a line per collection, to compare two before one takes the other's place (docs/HOME-DESIGN.md) */
  'sync.digest': { params: Empty, result: z.object({ collections: z.record(z.string(), z.object({ count: z.number().int().nonnegative(), hash: z.string() })), wanted: z.number().int().nonnegative() }) },
  /** the phones the person removed on this cloud computer, by the id each paired as: their other computer removes them too */
  'sync.phonesRemoved': { params: Empty, result: z.array(z.string()) },
  'sync.blob': { params: z.object({ sha: Sha256, at: z.number().int().nonnegative(), len: z.number().int().min(1).max(4 * 1024 * 1024) }), result: z.object({ data: z.string(), total: z.number().int().nonnegative() }).nullable() },
  'sync.putBlob': { params: z.object({ sha: Sha256, at: z.number().int().nonnegative(), total: z.number().int().nonnegative(), data: z.string().max(6 * 1024 * 1024) }), result: z.object({ done: z.boolean(), next: z.number().int().nonnegative() }) },

  /* bots */
  'bots.list': { params: Empty, result: z.array(BotSchema) },
  /**
   * `greet`: the new bot speaks first: it says hello and asks what you'd like it to do and how (a turn with no user
   * message). Only the bot editors send it; a create without it starts nothing. `fast` unsent is `settings.defaultFast`.
   */
  'bots.create': { params: BotSchema.pick({ name: true, emoji: true, color: true, shape: true, characterId: true, avatarStyle: true, /* LABIB: */ folder: true, /* LABIB: its own voice */ voice: true, job: true, instructions: true, providerId: true, modelId: true, modeId: true, effort: true, computerUse: true, autoApprove: true, appsOff: true, chief: true, shared: true, /* LABIB: the ready agent it was hired from */ template: true, /* LABIB: its role line */ role: true }).partial({ emoji: true, color: true, shape: true, characterId: true, avatarStyle: true, folder: true, voice: true, job: true, instructions: true, modelId: true, modeId: true, effort: true, computerUse: true, autoApprove: true, appsOff: true, chief: true, shared: true, template: true, role: true }).extend({ greet: z.boolean().optional(), /** unsent: Settings' `defaultFast` (no default here, so that can apply) */ fast: z.boolean().optional() }), result: BotSchema },
  /** `patch.appsOff` replaces the bot's whole list of apps turned off (see `appsOn`) */
  'bots.update': { params: z.object({ id: Id, patch: patchOf(BotSchema.omit({ id: true, createdAt: true })).extend({ /* LABIB: its role line, checked; '' takes it off */ role: RoleText.optional() }) }), result: BotSchema },
  'bots.delete': { params: z.object({ id: Id, deleteWorkspace: z.boolean().default(false) }), result: z.object({ ok: z.literal(true) }) },
  /** makes a copy of a bot (setup, instructions, skills and routines switched off; no chats or memory) */
  'bots.duplicate': { params: z.object({ id: Id }), result: BotSchema },
  /**
   * Moving a bot between computers (this Mac and your AppuBot computer, either way): `export` packs one bot into a zip
   * of this computer's files (`/files/<id>?download=1`), which the device carries to the other computer (`POST
   * /api/files`) and `import`s there. Secrets never travel (see `BotBundleManifestSchema`).
   */
  'bots.export': {
    params: z.object({
      id: Id,
      /** only these parts (Settings › Transfer); absent = the whole bot */
      include: BotExportIncludeSchema.optional(),
      /** this computer's shared skills (`bots.exportable`) to add to the bot's own, by name (its own win a clash) */
      sharedSkills: z.array(z.string()).max(200).optional(),
    }),
    /** `included`: what was packed (a computer from before ignores `include` and says nothing: everything went in) */
    result: z.object({ file: FileAttachmentSchema, manifest: BotBundleManifestSchema, included: BotExportIncludedSchema.optional() }),
  },
  /** what a transfer could carry from this computer: each bot part by part with sizes, and its shared skills */
  'bots.exportable': { params: Empty, result: ExportableSchema },
  'bots.import': { params: z.object({ fileId: Id, /** the bot's name here (default: as it was) */ name: z.string().optional(), /** keep its routines running here (default on) */ routines: z.boolean().optional(),
    /** LABIB: the name to take when a bot here already has it ("Ada (copy)"; a number is added when that is taken too) */
    nameIfTaken: z.string().max(200).optional() }), result: BotImportResultSchema },
  // LABIB: sharing an agent (protocol `agentShare.ts`): what would go (`contents`), packed as a file (`file`, handed out
  // as `/files/<id>?download=1`) or as a link on a cloud computer (`link`, a share link of kind `agent`: Settings › Shared
  // pages lists and revokes it; `unavailable` elsewhere). The person's own click is the approval: the owner's and a full
  // device's (a team member's: their own agents), never a limited device's or a bot's. Adding one: `open` reads a link
  // (fetched only from `https://<id>.c.labib.bot/p/<key>`) or an uploaded file into a preview kept on this computer
  // (`fileId`), shown in full before `add` makes the agent from that same copy.
  'bots.share.contents': { params: z.object({ id: Id }), result: AgentShareContentsSchema },
  'bots.share.file': { params: z.object({ id: Id }), result: z.object({ file: FileAttachmentSchema, contents: AgentShareContentsSchema }) },
  'bots.share.link': {
    params: z.object({ id: Id, days: z.number().int().min(1).max(SHARE_LIMITS.daysMax).optional() }),
    result: z.object({ share: SharedPageSchema, contents: AgentShareContentsSchema }),
  },
  'bots.share.open': {
    params: z.object({ url: z.string().max(300).optional(), fileId: Id.optional() }),
    result: z.object({ fileId: Id, preview: AgentSharePreviewSchema, /** the computer it came from (a link's), for the preview's "from" */ from: z.string().optional() }),
  },
  'bots.share.add': {
    params: z.object({ fileId: Id, /** the name to take when an agent here already has it ("Ada (copy)") */ nameIfTaken: z.string().max(200).optional() }),
    result: z.object({ bot: BotSchema }),
  },
  // LABIB: Copy to… another workspace on this computer (labib/packages/workspaces `copy.ts`, through `WorkspacesHost`): the
  // bot is packed here (`bots.export`'s bundle) into that workspace's `pending-imports/`, and unpacked when it next opens,
  // with its face, its working folder and `nameIfTaken`. `removeAfter`: it goes from here once the bundle is safely
  // written. The owner's and a full phone's, as `workspaces.*` are (handlers.ts `checkRole`).
  'bots.copyToWorkspace': {
    params: z.object({ botId: Id, workspaceId: z.string(), include: BotExportIncludeSchema.optional(), removeAfter: z.boolean().default(false), nameIfTaken: z.string().max(200).optional() }),
    result: z.object({ workspace: WorkspaceSchema, removed: z.boolean() }),
  },
  /**
   * A bot's memory (MEMORY.md in its folder): what it keeps across its threads. Every new agent session starts with it
   * (the newest part when it is long, see `MEMORY_LOAD_MAX`).
   */
  'bots.memory.get': { params: z.object({ id: Id }), result: z.object({ memory: z.string(), path: z.string() }) },
  /** Replaces the whole memory; a blank one clears it (a fresh file). Sessions already running aren't restarted. */
  'bots.memory.set': { params: z.object({ id: Id, memory: z.string() }), result: z.object({ ok: z.literal(true) }) },
  /** About you (`ABOUT-YOU.md`): what every bot knows about the user */
  'user.about.get': { params: Empty, result: z.object({ about: z.string(), path: z.string() }) },
  'user.about.set': { params: z.object({ about: z.string().max(20_000) }), result: z.object({ ok: z.literal(true) }) },
  /**
   * All of a bot's threads as one history (Telegram chats aside), a page at a time from the newest backwards, in
   * conversation order (`compareMessages` in chat-core): what phones on older builds show, and what a bot reads with
   * `read_bot_history`. The apps show one thread at a time (`threads.history`). `before` is the oldest message the
   * caller has; `since` also returns everything from that time on (capped at 1000).
   */
  'bots.history': {
    params: z.object({
      id: Id,
      before: HistoryCursor.optional(),
      limit: z.number().int().min(1).max(500).default(100),
      since: Timestamp.optional(),
    }),
    result: z.object({ messages: z.array(MessageSchema), hasMore: z.boolean() }),
  },

  /*
   * characters: the library of custom characters bots can wear (`Bot.characterId`), on the computer, shared by all
   * bots. Computers that predate them answer `unknown_method` (and send no `characters` in the snapshot).
   */
  'characters.list': { params: Empty, result: z.array(CharacterSchema) },
  /**
   * Draw new characters from a description with the user's own agent (`providerId`, else `botId`'s, else the agent for
   * new bots): a hidden one-off session that nobody sees in a chat, no tools; up to about 90 s. Returns a few
   * candidates to pick from (none saved: `characters.save` keeps the one picked). `requestId` names it for
   * `characters.cancel`.
   */
  'characters.generate': {
    params: z.object({ prompt: z.string().trim().min(1).max(CHARACTER_PROMPT_MAX), providerId: Id.optional(), modelId: z.string().max(200).optional(), botId: Id.optional(), requestId: z.string().max(64).optional() }),
    result: z.object({ candidates: z.array(CharacterDraftSchema), providerId: Id }),
  },
  /** Stop a generation this device started (`requestId`; unsent: all of them). */
  'characters.cancel': { params: z.object({ requestId: z.string().max(64).optional() }).default({}), result: z.object({ ok: z.literal(true) }) },
  /** Keep a character in the library (validated and normalized again here; the face found when unsent). */
  'characters.save': {
    params: z.object({ name: z.string().max(200), body: z.string().min(1).max(CHARACTER_BODY_MAX), face: CharacterFaceSchema.partial().optional(), source: z.enum(['generated', 'imported']) }),
    result: CharacterSchema,
  },
  'characters.rename': { params: z.object({ id: Id, name: z.string().min(1).max(CHARACTER_NAME_MAX * 2) }), result: CharacterSchema },
  /** Remove it from the library; the bots that wore it go back to their shapes (`bots` of them). */
  'characters.delete': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true), bots: z.number().int() }) },

  /*
   * threads: a bot's conversations, each with an agent session of its own (resumed across restarts). Its current
   * thread (`currentChat`) takes turns that name no thread; a new one (`threads.start`) begins a fresh session that
   * knows only the bot's memory, which is what carries over. Telegram chats are threads of their own.
   */
  'threads.list': { params: z.object({ botId: Id.optional(), limit: z.number().default(100) }).default({ limit: 100 }), result: z.array(ThreadSchema) },
  /** kept for phones on older builds: returns the bot's current thread (made on first use), never a new one */
  'threads.create': { params: z.object({ botId: Id, title: z.string().optional(), cwd: z.string().optional() }), result: ThreadSchema },
  /**
   * A new thread for the bot, now its current one: its first turn starts a brand-new agent session (no resume, none
   * of the earlier conversation; the bot's memory comes along). While the current thread has no messages yet it is
   * returned instead. The thread it replaces, when its agent is idle, is asked in the background what to remember
   * (nothing of that shows in its chat), then its agent is let go (a later message there resumes it).
   */
  // LABIB: `fresh` (wave 5, the desktop's "+" tab): a new thread even where the current one is still empty (that one
  // is already on screen there); older computers ignore it and hand back the empty one. `quiet` (wave 5 fix): the bot
  // doesn't open it with a line of its own (no turn, no tokens); it speaks once the person has written
  'threads.start': { params: z.object({ botId: Id, fresh: z.boolean().optional(), quiet: z.boolean().optional() }), result: ThreadSchema },
  /**
   * LABIB: the agent's voice conversation (wave 4): the one thread its spoken calls go to (`Thread.voice`), made on
   * first use. It never becomes the agent's current chat, so voice turns stay out of its chat (the window's Home tab).
   */
  'threads.voice': { params: z.object({ botId: Id }), result: ThreadSchema },
  /**
   * LABIB: a call in the agent's voice conversation ended (its tab closed, End call, the agent left; the phone's call
   * screen): the agent is asked in a turn nobody sees what from the call to remember, as a chat left for another is.
   * Once its turns are done, and only when the call had turns since it last did (a second word is a no-op).
   */
  'threads.callEnded': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  /** One thread's messages, a page at a time from the newest backwards (conversation order); `before` is the oldest the caller has. */
  'threads.history': {
    params: z.object({ id: Id, before: HistoryCursor.optional(), limit: z.number().int().min(1).max(500).default(100) }),
    result: z.object({ messages: z.array(MessageSchema), hasMore: z.boolean() }),
  },
  'threads.get': { params: z.object({ id: Id }), result: z.object({ thread: ThreadSchema, messages: z.array(MessageSchema) }) },
  /**
   * a thread's slash commands: a paired device's thread lists, hello and `thread.*` events leave them out (`leanThread`:
   * ~11 KB per thread, the same for every thread of an agent), so it asks for the open thread's when it needs them
   */
  'threads.commands': { params: z.object({ id: Id }), result: z.object({ commands: z.array(SlashCommandSchema) }) },
  'threads.messages': { params: z.object({ id: Id, before: Timestamp.optional(), limit: z.number().default(200) }), result: z.array(MessageSchema) },
  'threads.rename': { params: z.object({ id: Id, title: z.string() }), result: ThreadSchema },
  // LABIB: `ifEmpty` (wave 5 fix, the desktop's closed tab of a thread never written in): only a thread with no
  // messages goes; one with any is kept (`kept`), so a stale window can't delete what was said
  'threads.delete': { params: z.object({ id: Id, ifEmpty: z.boolean().optional() }), result: z.object({ ok: z.literal(true), kept: z.boolean().optional() }) },
  'threads.deleteMessage': { params: z.object({ threadId: Id, messageId: Id }), result: z.object({ ok: z.literal(true) }) },
  'threads.setMode': { params: z.object({ id: Id, modeId: z.string() }), result: ThreadSchema },
  'threads.setModel': { params: z.object({ id: Id, modelId: z.string() }), result: ThreadSchema },
  /** Also becomes the bot's own `effort` (its next chats start with it). */
  'threads.setEffort': { params: z.object({ id: Id, effortId: z.string() }), result: ThreadSchema },
  /** Fast mode on/off (only where the thread's model offers it); also becomes the bot's own `fast`. */
  'threads.setFast': { params: z.object({ id: Id, fast: z.boolean() }), result: ThreadSchema },
  /** a thread's goal: pause or resume it, stop it, or clear a finished one away */
  'threads.goal': { params: z.object({ id: Id, action: z.enum(['pause', 'resume', 'stop', 'clear']) }), result: ThreadSchema },
  /**
   * Start a thread's agent now, without a message, so its models and modes (the composer's pickers) arrive before the
   * first turn: `threadId`, else the bot's current thread (made if it has none). Does nothing when it has them.
   */
  /**
   * `session`: start it even when it has them, so the next turn doesn't wait for the agent to start (voice mode); a
   * thread whose agent is up already is left alone.
   */
  'threads.warm': { params: z.object({ botId: Id, threadId: Id.optional(), session: z.boolean().optional() }), result: z.object({ ok: z.literal(true) }) },

  /* chat */
  /**
   * Message a bot. `threadId` continues that thread, which becomes the bot's current one (`Thread.lastActiveAt`);
   * without it the turn goes to the bot's current thread (`threads.chatFor`, made on first use).
   */
  'chat.send': {
    params: z.object({
      botId: Id.optional(), threadId: Id.optional(),
      text: z.string(), attachments: z.array(FileAttachmentSchema.pick({ id: true })).default([]), images: z.array(z.object({ mimeType: z.string(), data: z.string() })).default([]),
      /**
       * A voice message: `text` is what `voice.transcribe` heard, `recordingId` the recording it kept (`keep`) or one
       * uploaded (`POST /api/files`). The message carries it as a `voice` part for replay; the bot gets only the text,
       * and from the app (not Telegram) a line saying it was said aloud, so it answers to be heard.
       */
      voice: z.object({ recordingId: Id, durationMs: z.number().nonnegative() }).optional(),
      /**
       * Said aloud in voice mode: the message keeps only the words (no recording is stored or attached), and the bot
       * gets the line saying it was said aloud, so it answers to be heard.
       */
      spoken: z.boolean().optional(),
      /**
       * LABIB: sent from Pages (feedback 2026-12-20 #5): the bot is told which page the person is looking at (`title`) or
       * that they want a new one, and how a change reaches Pages; the message keeps only their words.
       */
      pages: z.object({ title: z.string().max(300).optional() }).optional(),
      /**
       * LABIB: sent from Jadawel's page (the owner, 2026-12-31): the bot is told which app the person is looking at, or
       * that they want a new one, and that they watch it being built; the message keeps only their words.
       */
      madeApp: z.object({ name: z.string().max(300).optional(), url: z.string().max(500).optional() }).optional(),
      /**
       * The sending device's own id for this message (a phone's local copy): sent again after a dropped connection, the
       * same message comes back instead of a second one, and the message carries it so the device knows its copy.
       */
      clientId: z.string().max(100).optional(),
    }).refine((p) => !!(p.botId || p.threadId), { message: 'botId or threadId is required' }),
    result: z.object({ userMessage: MessageSchema, agentMessageId: Id }),
  },
  /**
   * Stop: the running turn ends and so does every message waiting behind it. `keepQueued`: only the running turn ends,
   * and what waits behind it runs next (the chat's "Stop and read now" under a message a busy bot hasn't read yet);
   * with nothing waiting it does nothing.
   */
  /**
   * `messageId` (a computer that names `UNSEND_FEATURE`): only that message, while it still waits for the bot to finish
   * the job before it, is taken back; nothing else stops. `removed` says whether it was (it may have been read by then).
   * A message taken back, or dropped by a Stop, stays in the chat as one the bot never read (`unreadMark`).
   */
  'chat.cancel': { params: z.object({ threadId: Id, keepQueued: z.boolean().optional(), messageId: Id.optional() }), result: z.object({ ok: z.literal(true), removed: z.boolean().optional() }) },
  'chat.hold': { params: z.object({ threadId: Id, action: z.enum(['wait', 'send']), to: BackupModelSchema.optional(), remember: z.boolean().optional() }), result: z.object({ ok: z.literal(true) }) },
  /** `clientId`: as for `chat.send`, an answer sent again after a dropped connection is taken once (and answers ok) */
  'chat.answer': { params: z.object({ questionId: Id, answer: z.string(), clientId: z.string().max(100).optional() }), result: z.object({ ok: z.literal(true) }) },
  /**
   * Fill in a form card (`QuestionPart.form`): `values` by field id; a Vault card instead may pick an item already saved
   * (`savedId`). `decline` turns it down. A Vault card's secrets are only taken from this computer's window and the
   * owner's devices (as `vault.save`'s). Older apps answer a form with `chat.answer` (its words), which a Vault card refuses.
   */
  'chat.answerForm': {
    params: z.object({ questionId: Id, values: z.record(z.string(), FormValue).default({}), savedId: Id.optional(), decline: z.boolean().optional(), clientId: z.string().max(100).optional() }),
    result: z.object({ ok: z.literal(true) }),
  },
  /** the user's reaction on a message (a bot's reply), `null` takes it back; the bot hears about it on its next turn */
  'chat.react': { params: z.object({ threadId: Id, messageId: Id, emoji: z.string().min(1).max(16).nullable() }), result: z.object({ ok: z.literal(true) }) },
  // LABIB: what the user did on a bot's card (a `component` part, labib/packages/genui): ticked, added, pressed, typed;
  // the event's shape is @labib/genui's to check
  'chat.ui': { params: z.object({ threadId: Id, messageId: Id, componentId: Id, event: z.record(z.string(), z.unknown()) }), result: z.object({ ok: z.literal(true), rev: z.number() }) },

  /* permissions */
  'permissions.list': { params: Empty, result: z.array(PermissionRequestSchema) },
  // LABIB: a bot's outward actions (sending, posting, paying, deleting in the person's accounts) wait a few seconds in
  // the core with Undo (labib/packages/outward). `outward.list`: the ones counting down now (a phone that just
  // connected); `outward.undo`: the person's Undo, false when it had already gone. No bot may call either.
  // `netHold`: this computer also holds its agents' network sends (a cloud computer whose egress passed its self-test)
  // `outward.history`: the last ones that ended and what became of each, the newest first. No bot or limited device.
  // LABIB: the brake (labib/packages/outward `Brake`). `agents.stopAll`: every running and waiting turn, group and
  // workflow run ends, goals pause, and nothing starts by itself until `settings.agentsPaused` is off again.
  // `agents.brake`: why nothing starts by itself now, and how many such turns ran today. No bot may call either.
  'agents.stopAll': { params: Empty, result: z.object({ stopped: z.number().int().nonnegative() }) },
  'agents.brake': { params: Empty, result: z.object({ why: z.enum(['paused', 'limit']).nullable(), today: z.number().int().nonnegative(), limit: z.number().int().nonnegative() }) },
  'outward.list': { params: Empty, result: z.object({ items: z.array(OutwardHoldSchema), netHold: z.boolean().optional() }) },
  'outward.history': { params: Empty, result: z.object({ items: z.array(OutwardEntrySchema) }) },
  'outward.undo': { params: z.object({ id: Id }), result: z.object({ undone: z.boolean() }) },
  'permissions.respond': { params: z.object({ id: Id, optionId: z.string() }), result: z.object({ ok: z.literal(true) }) },

  /* providers */
  'providers.list': { params: Empty, result: z.array(ProviderSchema) },
  /**
   * The models and reasoning efforts an agent offers: from its latest chat, else read from a short session of its own
   * (agents only list them in a session; cached for a while). For the model and effort pickers.
   */
  'providers.choices': { params: z.object({ id: Id }), result: z.object({ models: z.array(SessionModelSchema), efforts: z.array(SessionModelSchema), modes: z.array(SessionModelSchema).default([]) }) },
  /**
   * The agents' plan limits (protocol `limits.ts`): what was last read, read again where `stale` (over 5 min old) or
   * `force`d (the Refresh button). `ids` narrows it. A `limited` phone gets the windows without the plan's name.
   */
  'providers.limits': { params: z.object({ ids: z.array(Id).optional(), refresh: z.enum(['stale', 'force']).optional() }).default({}), result: z.object({ limits: z.array(ProviderLimitsSchema) }) },
  /**
   * re-checks install, version and login; `ids` limits it to some providers (the result is always the whole list).
   * `signIn`: an agent with no login check of its own (the ACP registry's) is started once to see whether its login works.
   */
  'providers.refresh': { params: z.object({ ids: z.array(Id).optional(), signIn: z.boolean().optional() }).default({}), result: z.array(ProviderSchema) },
  'providers.upsert': { params: ProviderSchema.pick({ id: true, name: true, description: true, command: true, args: true, env: true, icon: true, enabled: true, installHint: true }).partial({ description: true, args: true, env: true, icon: true, enabled: true, installHint: true }), result: ProviderSchema },
  'providers.delete': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  /** `terminal`: the install line was opened in a terminal window, to finish there; else the install ran here and is over */
  'providers.install': { params: z.object({ id: Id }), result: z.object({ ok: z.boolean(), output: z.string(), terminal: z.boolean().optional() }) },
  /**
   * The ACP registry's agents that can run on this Mac, cached on the Mac (`refresh` fetches it again). `error` when
   * it could not be fetched (the last copy, if any, still comes back).
   */
  'providers.registry': {
    params: z.object({ refresh: z.boolean().optional() }).default({}),
    result: z.object({ agents: z.array(RegistryAgentSchema), fetchedAt: Timestamp.optional(), error: z.string().optional() }),
  },
  /**
   * Adds a registry agent as an agent of its own (or updates one added before to the registry's version): downloads
   * and checks its build when it ships one, then starts it once to learn its logins. Owner only.
   */
  'providers.addFromRegistry': { params: z.object({ id: z.string() }), result: ProviderSchema },
  'providers.authenticate': { params: z.object({ id: Id, methodId: z.string().optional() }), result: z.object({ ok: z.boolean(), message: z.string().optional() }) },
  /**
   * Saves the keys a login asks for (`authMethods[].vars`: an API key…) where only this user can read them, then signs
   * in with them: `authenticate` for an `agent` login, a short session for an `env_var` one. Owner only.
   */
  'providers.setKeys': {
    params: z.object({ id: Id, methodId: z.string(), values: z.record(z.string(), z.string().max(4096)) }),
    result: z.object({ ok: z.boolean(), message: z.string().optional() }),
  },
  /** forgets the keys saved for an agent (owner only) */
  'providers.clearKeys': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  /**
   * Looks for newer versions of the agents' CLIs (npm's `latest`, the ACP registry); results are cached for a few
   * hours, this call always fetches again. `ids` limits it to some providers (the result is always the whole list).
   */
  'providers.checkUpdates': { params: z.object({ ids: z.array(Id).optional() }).default({}), result: z.array(ProviderSchema) },
  /**
   * Updates an agent to `latestVersion` (`Provider.update.command`, or the registry's new build), then re-checks it.
   * Resolves when done (can take minutes); `provider.updated` shows it running meanwhile. Owner only.
   */
  'providers.update': { params: z.object({ id: Id }), result: z.object({ ok: z.boolean(), output: z.string(), message: z.string().optional() }) },
  /** signs the CLI out on this Mac (only when `Provider.canLogOut`), then re-checks it */
  'providers.logout': { params: z.object({ id: Id }), result: z.object({ ok: z.boolean(), message: z.string().optional() }) },
  /**
   * A sign-in run on this computer for a device that can't type into its terminal (a phone on an AppuBot Cloud
   * computer): the agent's own CLI login runs here, and what it prints (a link to open, a code to enter there, or a
   * prompt to paste a code into) comes back as `DeviceLogin`; `provider.login` events follow it. Codex: `codex login
   * --device-auth` (link + one-time code). Claude Code: `claude setup-token` under a pseudo-terminal, which prints a
   * link and asks for the code pasted back (`providers.deviceLogin.code`); a token from any computer goes through
   * `providers.setKeys` instead. One at a time per agent; `cancel` ends it. Phones and the window alike. `here`: the
   * sign-in is for this computer's own window (Settings › Agents on it): the agent opens its page in this computer's
   * browser itself and its own listener takes the return, while its link, code and paste prompt still come back.
   */
  'providers.deviceLogin.start': { params: z.object({ id: Id, methodId: z.string().optional(), here: z.boolean().optional() }), result: DeviceLoginSchema },
  'providers.deviceLogin.status': { params: z.object({ id: Id }), result: DeviceLoginSchema.nullable() },
  /** the code the login asked to have pasted (Claude Code's "Paste code here") */
  'providers.deviceLogin.code': { params: z.object({ id: Id, code: z.string().trim().min(1).max(2000) }), result: DeviceLoginSchema },
  'providers.deviceLogin.cancel': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  /**
   * The address a sign-in came back to (`DeviceLogin.relay`): checked against the running login (its port, path and
   * `state`), then handed to the agent's own listener on this computer, which finishes the sign-in itself (the code is
   * one-time; the agent's PKCE secret never leaves this computer).
   */
  'providers.deviceLogin.finish': { params: z.object({ id: Id, url: z.string().trim().min(1).max(16_384) }), result: DeviceLoginSchema },
  // LABIB: the account pool (contract 4, labib/packages/accounts, `CoreDeps.accounts`): an agent's accounts (its default
  // sign-in and its profiles, up to `ACCOUNTS_MAX`), the pool's switch, and Claude Code's cache and context settings.
  // On a team's computer each member has accounts of their own (their scope's), which only their bots use: they add,
  // rename, remove and pool them; an admin also sees which members have signed in (`members`), never their logins.
  // Never a limited device or a bot (handlers.ts `checkRole`); Claude Code's settings stay the computer's owner's/admins'.
  'accounts.list': { params: z.object({ providerId: Id }), result: z.object({ accounts: z.array(AgentAccountSchema), pool: z.boolean(), max: z.number(), members: z.array(AccountsMemberSchema).optional(), notice: AccountsNoticeSchema.optional() }) },
  /** a team's admin closes the one-time note (`accounts.list` `notice`) */
  'accounts.dismissNotice': { params: z.object({ notice: AccountsNoticeSchema }), result: z.object({ ok: z.literal(true) }) },
  /** a new profile folder, then its sign-in started (`providers.deviceLogin.start`, its own page here on this computer's window); `limit` at the 21st */
  'accounts.add': { params: z.object({ providerId: Id, label: z.string().trim().max(60).optional() }), result: z.object({ account: AgentAccountSchema, login: DeviceLoginSchema.optional() }) },
  /** a profile's account goes (its bots back on the default sign-in; its folder stays); the default sign-in can't */
  'accounts.remove': { params: z.object({ id: z.string() }), result: z.object({ ok: z.literal(true) }) },
  'accounts.rename': { params: z.object({ id: z.string(), label: z.string().trim().min(1).max(60) }), result: AgentAccountSchema },
  'accounts.pool': { params: z.object({ providerId: Id, on: z.boolean() }), result: z.object({ pool: z.boolean() }) },
  'agents.tuning.get': { params: z.object({ providerId: Id }), result: AgentTuningSchema },
  /** a key set to null goes back to Claude Code's default; running chats restart, resuming their conversation */
  'agents.tuning.set': { params: z.object({ providerId: Id, tuning: z.object({ promptCacheTtl: AgentTuningSchema.shape.promptCacheTtl.unwrap().nullable(), autoCompact: z.boolean().nullable(), autoCompactWindow: AgentTuningSchema.shape.autoCompactWindow.unwrap().nullable(), compactBeforeExpiry: z.boolean().nullable() }).partial() }), result: AgentTuningSchema },
  /**
   * Profile folders on this Mac not added yet: Synara's Claude profiles (`~/.synara/userdata/provider-homes`) and
   * `~/.claude-*` / `~/.codex-*` folders that hold a config.
   */
  'providers.profiles': { params: Empty, result: z.object({ found: z.array(FoundProfileSchema) }) },
  /**
   * Adds a profile of `of` (a `PROFILE_HOME_ENV` agent) as an agent of its own: `home` is an existing config folder
   * (a found one), else AppuBot makes a new empty one (then log in to it). Owner only.
   */
  'providers.addProfile': {
    params: z.object({ of: Id, name: z.string().trim().min(1).max(40), home: z.string().optional() }),
    result: ProviderSchema,
  },
  /** renames a profile, or (a built-in's id) its default profile (owner only) */
  'providers.renameProfile': { params: z.object({ id: Id, name: z.string().trim().min(1).max(40) }), result: ProviderSchema },

  /* custom models: model servers given to OpenCode (see endpoints.ts) */
  'endpoints.list': { params: Empty, result: z.array(ModelEndpointSchema) },
  /**
   * Asks a server which models it has (`GET <baseUrl>/models`). `id`: an endpoint saved before, whose key is used
   * when no `apiKey` is given. Owner only.
   */
  'endpoints.probe': {
    params: z.object({ id: Id.optional(), baseUrl: z.string().trim().min(1), apiKey: z.string().max(4096).optional() }),
    /** `baseUrl`: the address that answered (`/v1` added when the server wanted it) */
    result: z.object({ ok: z.boolean(), models: z.array(z.string()), baseUrl: z.string(), error: z.string().optional() }),
  },
  /**
   * Adds an endpoint (no `id`) or changes one; OpenCode gets it at its next start (running chats restart at their next
   * turn). `apiKey`: absent keeps the saved one, '' forgets it. Owner only.
   */
  'endpoints.save': {
    params: z.object({
      id: Id.optional(), kind: EndpointKind, name: z.string().trim().min(1).max(40), baseUrl: z.string().trim().min(1),
      apiKey: z.string().max(4096).optional(), models: z.array(z.string().trim().min(1)).min(1).max(200),
    }),
    result: ModelEndpointSchema,
  },
  'endpoints.delete': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },

  /* the vault (see vault.ts): owner only */
  'vault.list': { params: Empty, result: z.object({ items: z.array(VaultItemSchema), encrypted: z.boolean() }) },
  /**
   * Adds an item (no `id`) or changes one. `secrets`: a field left out keeps its saved value, '' clears it. A kind
   * can't change.
   */
  'vault.save': { params: VaultSaveSchema, result: VaultItemSchema },
  /**
   * Several items at once, in one write (a password file brought in, another computer's Vault carried over): each as
   * `vault.save` takes it. All or nothing: one that can't be saved refuses the lot, named by its place in the list.
   */
  'vault.saveMany': { params: z.object({ items: z.array(VaultSaveSchema).min(1).max(VAULT_SAVE_MANY_MAX) }), result: z.object({ items: z.array(VaultItemSchema) }) },
  'vault.delete': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  /** a saved secret, for the owner's editor (Show) */
  'vault.reveal': { params: z.object({ id: Id, field: VaultSecretField }), result: z.object({ value: z.string() }) },

  /* custom connectors: MCP servers the person adds (see connectors.ts); the computer's own window only */
  /** `encrypted`: the saved values are sealed with the computer's keychain */
  'connectors.list': { params: Empty, result: z.object({ connectors: z.array(ConnectorSchema), encrypted: z.boolean() }) },
  /** Adds a connector or changes one, then reaches it and reads its tools (its status says how that went). */
  'connectors.save': { params: ConnectorSaveSchema, result: ConnectorSchema },
  'connectors.remove': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  /** Reaches it again and reads its tools afresh. */
  'connectors.check': { params: z.object({ id: Id }), result: ConnectorSchema },
  /** One tool on or off for every bot. */
  'connectors.setTool': { params: z.object({ id: Id, tool: z.string().min(1), on: z.boolean() }), result: ConnectorSchema },
  /** Which bots may use it. */
  'connectors.setBots': { params: z.object({ id: Id, bots: ConnectorBots }), result: ConnectorSchema },
  /** Opens the server's own sign-in page in this computer's browser (it comes back to the gateway). */
  'connectors.signIn': { params: z.object({ id: Id }), result: z.object({ redirectUrl: z.string() }) },
  /** Forgets its sign-in here. */
  'connectors.signOut': { params: z.object({ id: Id }), result: ConnectorSchema },

  /* git and GitHub, carried from one of the person's computers to another (carry.ts): the computer's own window only */
  /** what this computer's git has to carry: its name and email, and whether a GitHub sign-in was found */
  'github.local': { params: Empty, result: GitLocalSchema },
  /** that GitHub sign-in's token, for the window to hand the other computer (as `vault.reveal` hands a secret) */
  'github.localToken': { params: Empty, result: z.object({ token: z.string() }) },
  'github.status': { params: Empty, result: GitSetupSchema },
  /** sets git's name and email here, signs git in to GitHub with the token, makes an SSH key of this computer's own */
  'github.setup': { params: GitSetupParamsSchema, result: GitSetupSchema },

  /* this computer's folders lent to the bots on another of the person's computers (carry.ts): its own window only */
  'macLink.status': { params: Empty, result: MacLinkStatusSchema },
  'macLink.setFolders': { params: z.object({ folders: z.array(z.string().min(1).max(1024)).max(MAC_LINK_FOLDERS_MAX) }), result: MacLinkStatusSchema },
  /** a token for another computer to read the lent folders with; this starts AppuBot Connect for it */
  // LABIB: `for: 'computer'`: this computer's apps and screen for the agents there instead (one link; it replaces the one before)
  'macLink.create': { params: z.object({ name: z.string().trim().min(1).max(120), for: z.enum(['files', 'computer']).optional() }), result: MacLinkGrantSchema },
  'macLink.revoke': { params: z.object({ id: Id }), result: MacLinkStatusSchema },
  /** a lent folder (as `status` lists it) switched to take the bots' changes, or back to read-only */
  'macLink.setWritable': { params: z.object({ folder: z.string().min(1).max(1024), on: z.boolean() }), result: MacLinkStatusSchema },
  /* the other end: the computer whose bots read them */
  'macFiles.status': { params: Empty, result: MacFilesStatusSchema },
  'macFiles.link': { params: MacFilesLinkParamsSchema, result: MacFilesStatusSchema },
  'macFiles.unlink': { params: Empty, result: MacFilesStatusSchema },
  /** asks the lending computer now: is it on, and which folders does it lend */
  'macFiles.check': { params: Empty, result: MacFilesCheckSchema },
  // LABIB: computer use is on the person's own computer, never on the cloud one: the cloud computer's end of that link
  'pcUse.status': { params: Empty, result: PcUseStatusSchema },
  'pcUse.link': { params: MacFilesLinkParamsSchema.extend({ platform: z.string().min(1).max(20) }), result: PcUseStatusSchema },
  'pcUse.unlink': { params: Empty, result: PcUseStatusSchema },
  /** asks that computer now: is it on, and may an agent use it */
  'pcUse.check': { params: Empty, result: PcUseCheckSchema },

  /* computer use */
  'computer.status': { params: Empty, result: ComputerStatusSchema },
  'computer.screenshot': { params: z.object({ maxWidth: z.number().optional(), quality: z.number().optional() }).default({}), result: ComputerFrameSchema },
  'computer.act': { params: z.object({ action: ComputerActionSchema, threadId: Id.optional() }), result: z.object({ ok: z.boolean(), frame: ComputerFrameSchema.optional(), text: z.string().optional() }) },
  /**
   * Several actions in one go (one agent turn instead of one per action): they run back to back without a picture in
   * between, the first failure stops the rest, and one look at the window (`look`) comes back at the end.
   */
  'computer.batch': {
    params: z.object({ steps: z.array(ComputerActionSchema).min(1).max(60), look: z.enum(['window', 'picture', 'none']).default('window'), threadId: Id.optional() }),
    result: z.object({ ok: z.boolean(), done: z.number().int(), frame: ComputerFrameSchema.optional(), text: z.string().optional() }),
  },
  'computer.pause': { params: Empty, result: ComputerStatusSchema },
  'computer.resume': { params: Empty, result: ComputerStatusSchema },
  'computer.setLiveView': { params: z.object({ enabled: z.boolean() }), result: ComputerStatusSchema },
  /**
   * Live view: this device starts (or stops) watching the screen. While it does, `computer.live` pictures come to it
   * alone, as fast as its link takes them. `live: false` where the computer can't stream its screen (then the
   * device shows the bots' screenshots instead). `screen` is the screen's size in points.
   * `video`: the codecs this device decodes (LIVE_VIDEO_CODECS); a computer that can stream one answers `video`
   * with the codec and sends `computer.liveVideo` frames instead of pictures. Otherwise (it can't, or it predates
   * video and drops the field) pictures come as before, and a device shows whichever arrives.
   */
  'computer.watch': {
    params: z.object({ on: z.boolean(), video: z.object({ codecs: z.array(z.string().max(16)).max(8) }).optional() }),
    result: z.object({
      ok: z.literal(true), live: z.boolean(), screen: z.object({ width: z.number(), height: z.number() }).optional(),
      video: z.object({ codec: z.string() }).optional(),
    }),
  },
  /** this device has shown live picture (or video frame) `seq`, and every one before it */
  'computer.liveAck': { params: z.object({ seq: z.number().int() }), result: z.object({ ok: z.literal(true) }) },
  /**
   * live video: this device's decoder needs a keyframe (it failed, or was made afresh): the frames until the next
   * keyframe are not sent to it. Only a device that got `computer.liveVideo` asks (so only a computer that has it).
   */
  'computer.liveKey': { params: Empty, result: z.object({ ok: z.literal(true) }) },
  /**
   * Live view's Watching / Take control: `on` takes control of the screen for this connection (its input goes to the
   * screen, and the bots' computer use waits), or renews it while held; `off` gives it back. Refused (`in_control`)
   * while someone else has it. Control also goes back when this connection stops watching or closes, and after
   * CONTROL_IDLE_MS without input. `mine`: this connection holds `control`.
   */
  'computer.control': {
    params: z.object({ on: z.boolean() }),
    result: z.object({ ok: z.literal(true), control: ScreenControlSchema.nullable(), mine: z.boolean() }),
  },
  /** the person watching uses the computer (live view): a click, a scroll, typing, a key, the clipboard; only while they have control (`computer.control`) */
  'computer.liveInput': { params: LiveInputSchema, result: z.object({ ok: z.literal(true), text: z.string().optional() }) },
  'computer.requestPermissions': { params: Empty, result: ComputerStatusSchema },
  'computer.openSettings': { params: z.object({ pane: z.enum(['accessibility', 'screen_recording', 'input_monitoring']) }), result: z.object({ ok: z.literal(true) }) },

  /* skills & teach */
  'skills.list': { params: z.object({ botId: Id.optional() }).default({}), result: z.array(SkillSchema) },
  'skills.get': { params: z.object({ botId: Id, name: z.string() }), result: SkillSchema },
  'skills.save': { params: z.object({ botId: Id, name: z.string(), description: z.string().default(''), body: z.string() }), result: SkillSchema },
  'skills.delete': { params: z.object({ botId: Id, name: z.string() }), result: z.object({ ok: z.literal(true) }) },
  /**
   * LABIB: a skill the person uploads (Marketplace › Skills › Upload skill), into each agent named: `package`, a
   * SKILL.md (`.md`) or a `.skill`/`.zip` package (SKILL.md at its root or in one top folder, with its other files), its
   * bytes in base64 (`SKILL_UPLOAD.packageMax` at most); or `from`, one agent's skill folder copied whole. A skill of
   * that name already there is `conflict` unless `replace`. Refused with `invalid_params` and a reason
   * (`skill:<reason>`, `SkillPackageReason`) when the package isn't a safe, valid skill.
   */
  'skills.install': {
    params: z.object({
      botIds: z.array(Id).min(1).max(100),
      package: z.object({ fileName: z.string().min(1).max(255), data: z.string().max(Math.ceil(SKILL_UPLOAD.packageMax / 3) * 4 + 4) }).optional(),
      from: z.object({ botId: Id, name: z.string().min(1).max(100) }).optional(),
      replace: z.boolean().default(false),
    }),
    result: z.array(SkillSchema),
  },
  /** one of this computer's shared skills (`bots.exportable`), its SKILL.md read */
  'skills.getShared': { params: z.object({ name: z.string() }), result: SharedSkillTextSchema },
  'teach.start': { params: z.object({ botId: Id, name: z.string(), goal: z.string().default('') }), result: TeachSessionSchema },
  'teach.stop': { params: z.object({ id: Id, cancel: z.boolean().default(false) }), result: TeachSessionSchema },
  'teach.status': { params: Empty, result: TeachSessionSchema.nullable() },
  /** whether teach.start records the user's clicks and keys here, or writes the skill from the description alone (why: `reason`) */
  'teach.support': { params: Empty, result: z.object({ recording: z.boolean(), reason: z.string().optional(), /** `live`: it records what you do on this computer's screen through live view or Open desktop (your AppuBot computer) */ how: z.enum(['input', 'live']).optional() }) },
  /** a viewer driving the screen another way (noVNC) tells the teach session what it did (your AppuBot computer) */
  'teach.input': { params: TeachInputSchema, result: z.object({ ok: z.literal(true) }) },

  /* routines */
  'routines.list': { params: Empty, result: z.array(RoutineSchema) },
  /** the runs that started in [from, to), oldest first */
  'routines.runs': { params: z.object({ from: Timestamp, to: Timestamp }), result: z.array(RoutineRunSchema) },
  'routines.create': { params: RoutineSchema.pick({ botId: true, name: true, prompt: true, schedule: true, enabled: true, deliverTo: true, once: true, timeZone: true, onLimit: true, onMissed: true, newThread: true }).partial({ enabled: true, deliverTo: true }), result: RoutineSchema },
  'routines.update': { params: z.object({ id: Id, patch: patchOf(RoutineSchema.omit({ id: true, createdAt: true })) }), result: RoutineSchema },
  'routines.delete': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  'routines.runNow': { params: z.object({ id: Id }), result: ThreadSchema },

  /* groups: bots that talk with each other in a room of their own (protocol groups.ts) */
  'groups.list': { params: Empty, result: z.array(GroupSchema) },
  'groups.create': { params: z.object({ name: z.string().min(1).max(80), botIds: z.array(Id).min(1).max(20), leadId: Id.optional(), /* LABIB: */ hopsMax: z.number().int().min(1).max(GROUP_HOPS_LIMIT).optional(), /* LABIB: the folder it works in, absolute (made when missing) */ folder: z.string().min(1).max(1024).optional(), /* LABIB: true: its members get no sidebar section (a restore or a transfer, which keep their own) */ noSection: z.boolean().optional() }), result: GroupSchema },
  /**
   * `leadId: ''` clears the lead (the first chief among the members leads, else nobody). `providerId`/`modelId`/`effort`:
   * the agent, model and effort every member answers the group on; `providerId: ''` goes back to each bot's own (and
   * clears the other two), `modelId: ''` is the agent's default.
   */
  'groups.update': { params: z.object({ id: Id, patch: patchOf(z.object({ name: z.string().min(1).max(80), botIds: z.array(Id).min(1).max(20), leadId: z.string(), providerId: z.string(), modelId: z.string(), effort: z.string(), pinned: z.boolean(), rosterFolder: z.string().max(FOLDER_NAME_MAX), /* LABIB: 0 goes back to the default, 3 per member */ hopsMax: z.number().int().min(0).max(GROUP_HOPS_LIMIT), /* LABIB: '' goes back to each member's own folder */ folder: z.string().max(1024), /* LABIB: the team's role line; '' takes it off */ role: RoleText })) }), result: GroupSchema },
  'groups.delete': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  'groups.deleteMessage': { params: z.object({ id: Id, chatId: Id.optional(), messageId: Id }), result: z.object({ ok: z.literal(true) }) },
  /** the room's messages, newest last; `before`: older than this moment */
  'groups.history': { params: z.object({ id: Id, chatId: Id.optional(), before: Timestamp.optional(), limit: z.number().int().min(1).max(500).default(100) }), result: z.object({ messages: z.array(GroupMessageSchema), hasMore: z.boolean() }) },
  /** the user posts to the room: @Name picks who answers (else the lead, or every member) */
  // LABIB: `attachments`, files uploaded first (`POST /api/files`): each member gets them in its inbox; with files the text may be empty
  'groups.send': { params: z.object({ id: Id, chatId: Id.optional(), text: z.string().max(20000).default(''), clientId: z.string().max(100).optional(), attachments: z.array(FileAttachmentSchema.pick({ id: true })).max(20).default([]) }), result: GroupMessageSchema },
  /** stop every member's turn on the room and the bots' exchange */
  'groups.stop': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  /** a group thread's goal (none named: the current thread's): pause or resume it, stop it, or clear a finished one away */
  'groups.goal': { params: z.object({ id: Id, chatId: Id.optional(), action: z.enum(['pause', 'resume', 'stop', 'clear']) }), result: GroupSchema },
  /** a new thread in the group, made current (an empty current one is reused); each member answers it in a new thread of its own */
  'groups.newChat': { params: z.object({ id: Id }), result: GroupSchema },
  /** make one of the group's threads current */
  'groups.useChat': { params: z.object({ id: Id, chatId: Id }), result: GroupSchema },
  /**
   * A group's room as another computer had it, into a group made here moments ago (a transfer): its threads, oldest
   * first, and their messages, kept as they were (nobody is asked to answer them). `fromId`: the group's id there; its
   * members' own threads for it (which came with the bots) follow it here. Refused with `conflict` once the room has
   * messages (an answer lost on the way: it is in already). A computer from before answers `unknown_method`.
   */
  'groups.restore': { params: z.object({ id: Id, fromId: Id.optional(), chats: z.array(GroupRestoreChatSchema).min(1).max(GROUP_RESTORE_CHATS_MAX) }), result: GroupSchema },

  /* channels */
  'channels.list': { params: Empty, result: z.array(ChannelSchema) },
  'channels.configure': { params: z.object({ id: z.string().min(1), token: z.string().optional(), botId: Id.optional(), enabled: z.boolean().optional(), allowedUsers: z.array(z.string()).optional() }), result: ChannelSchema },
  /** another Telegram bot (no token yet), answering as `botId` or the first bot without a handle of its own */
  'channels.add': { params: z.object({ botId: Id.optional() }), result: ChannelSchema },
  /** stops it and forgets its token; its chats stay as threads */
  'channels.remove': { params: z.object({ id: z.string().min(1) }), result: z.object({ ok: z.literal(true) }) },
  /* messengers (WhatsApp QR, iMessage vCard, Slack, Discord — alongside Labib's chatChannels.*) */
  'messengers.list': { params: Empty, result: z.array(MessengerSchema) },
  'messengers.add': { params: z.object({ kind: z.enum(MESSENGER_KINDS), botId: Id }), result: MessengerSchema },
  'messengers.configure': {
    params: z.object({
      id: z.string().min(1), enabled: z.boolean().optional(), tokens: z.record(z.string(), z.string()).optional(), allowed: z.array(ChannelPersonSchema).optional(),
      mode: z.enum(WHATSAPP_MODES).optional(), signIn: z.object({ phone: z.string().optional() }).optional(),
      handle: z.string().min(3).max(254).optional(),
      contactCard: z.boolean().optional(),
    }),
    result: MessengerSchema,
  },
  'messengers.signIn': { params: z.object({ id: z.string().min(1), redirectUri: z.string().min(1).max(500).optional() }), result: z.object({ url: z.string().optional() }) },
  'messengers.finishSignIn': {
    params: z.object({ code: z.string().optional(), state: z.string().optional(), error: z.string().optional() }),
    result: z.object({ ok: z.boolean(), messenger: MessengerSchema.optional() }),
  },
  'messengers.remove': { params: z.object({ id: z.string().min(1) }), result: z.object({ ok: z.literal(true) }) },
  'messengers.answer': { params: z.object({ id: z.string().min(1), userId: z.string().min(1), allow: z.boolean() }), result: MessengerSchema },
  // LABIB: Labib's other chat channels (`ChatChannelSchema`): all of them, and this computer's public address (null on a
  // computer without one: WhatsApp and Teams can't deliver there); a configure without `id` makes one of `platform`;
  // `credentials` set what they name ('' clears one) and are never read back
  'chatChannels.list': { params: Empty, result: z.object({ channels: z.array(ChatChannelSchema), publicUrl: z.string().nullable() }) },
  'chatChannels.configure': {
    params: z.object({
      id: z.string().min(1).optional(), platform: ChatPlatformSchema.optional(), botId: Id.optional(), enabled: z.boolean().optional(),
      credentials: z.record(z.string().max(64), z.string().max(4096)).optional(), allowedUsers: z.array(z.string().min(1).max(200)).max(100).optional(),
    }),
    result: ChatChannelSchema,
  },
  'chatChannels.remove': { params: z.object({ id: z.string().min(1) }), result: z.object({ ok: z.literal(true) }) },

  /*
   * apps (the user's own Composio account, signed in with OAuth): connected once for the whole computer; each bot gets
   * the connected apps it isn't barred from (`Bot.appsOff`, set with `bots.update`) through the bridge's apps tools
   */
  'apps.status': { params: Empty, result: AppsStatusSchema },
  /**
   * starts Composio's sign-in. Without `redirectUri` it opens in this computer's browser; a device signing in itself
   * gives its own return address (its app's link) and gets the page to open (`url`), then hands back what the browser
   * returned with `apps.finishSignIn`. The outcome comes as `apps.updated` either way.
   */
  'apps.signIn': {
    params: z.object({ redirectUri: z.string().min(1).max(500).optional() }).default({}),
    result: AppsStatusSchema.extend({ url: z.string().optional() }),
  },
  /** a device's sign-in came back: the `code`, `state` (or `error`) from its return address; whether it signed in */
  'apps.finishSignIn': {
    params: z.object({ code: z.string().max(4000).optional(), state: z.string().max(200).optional(), error: z.string().max(500).optional() }),
    result: z.object({ ok: z.boolean(), status: AppsStatusSchema }),
  },
  /** forgets the tokens on this computer (the connections stay in the Composio account) */
  'apps.signOut': { params: Empty, result: AppsStatusSchema },
  /** one page of the directory (shipped with the app): the toolkits of `slugs` (in that order), a search or a category */
  'apps.catalog': {
    params: z.object({
      search: z.string().optional(), category: z.string().optional(), slugs: z.array(z.string()).max(50).optional(),
      cursor: z.string().optional(), limit: z.number().int().min(1).max(200).default(60),
    }).default({ limit: 60 }),
    result: z.object({ categories: z.array(AppCategorySchema), toolkits: z.array(AppToolkitSchema), nextCursor: z.string().optional(), total: z.number().int().optional() }),
  },
  'apps.connections': { params: Empty, result: z.array(AppConnectionSchema) },
  /** LABIB: the apps agents made in Jadawel, the last changed first (none while it isn't connected) */
  'apps.made': { params: Empty, result: z.array(MadeAppSchema) },
  /**
   * starts connecting an app: Composio's link page in the browser; the gateway watches it and reports with
   * `apps.updated`. `open: 'caller'` opens nothing on the computer and leaves `redirectUrl` to the device that asked
   * (the phone's own browser). LABIB: `redirectUri` (with `caller`): the device's own return address, one of Labib's pages
   * (`APPS_RETURN_PAGE`), for an app on its own server; what comes back goes to `apps.finishSignIn`.
   */
  'apps.connect': { params: z.object({ slug: z.string().min(1), open: z.enum(['computer', 'caller']).optional(), redirectUri: z.string().min(1).max(500).optional() }), result: z.object({ redirectUrl: z.string().optional() }) },
  'apps.disconnect': { params: z.object({ connectedAccountId: z.string().min(1), slug: z.string().min(1) }), result: z.object({ ok: z.literal(true) }) },
  /** of an app with several accounts, the one the bots' calls use when they name none (`apps.updated` follows) */
  'apps.setDefault': { params: z.object({ connectedAccountId: z.string().min(1), slug: z.string().min(1) }), result: z.object({ ok: z.literal(true) }) },

  /* devices & pairing */
  'devices.list': { params: Empty, result: z.array(DeviceSchema) },
  'devices.revoke': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  'devices.rename': { params: z.object({ id: Id, name: z.string() }), result: DeviceSchema },
  /**
   * The calling phone's own notifications from this computer (protocol 2): its token, previews and kinds; null drops
   * them. `turnOn` (the user switched them on on the phone) also undoes this computer's switch for it.
   */
  'devices.setPush': { params: z.object({ push: PushRegistrationSchema.nullable(), turnOn: z.boolean().optional() }), result: z.object({ pushOn: z.boolean() }) },
  /** this computer's switch for one phone's notifications (protocol 2) */
  'devices.setNotifications': { params: z.object({ id: Id, on: z.boolean() }), result: DeviceSchema },
  /**
   * The calling phone is in front (it shows what happens itself, so nothing is pushed to it) or not (protocol 2). Said
   * again every `PRESENCE_EVERY_MS` while in front; older than `PRESENCE_TTL_MS` counts as not.
   * `desk`: the caller is the desktop app showing this computer (an AppuBot computer seen from the person's Mac), and
   * `foreground` says its person is at that Mac (its window in front, or the keyboard or mouse used lately): their
   * phones get no pushes meanwhile, as when they're at the computer the bots run on. Additive: older computers drop it.
   */
  'devices.presence': { params: z.object({ foreground: z.boolean(), desk: z.boolean().optional() }), result: z.object({ ok: z.literal(true) }) },
  'pairing.start': { params: z.object({ ttlSec: z.number().default(300) }).default({ ttlSec: 300 }), result: PairingInfoSchema },
  /** AppuBot Connect: the tunnel's state; `set` switches it on or off (owner only); `reset` forgets this computer's tunnel and gets a new hostname (owner only) */
  'connect.status': { params: Empty, result: ConnectStatusSchema },
  'connect.set': { params: z.object({ enabled: z.boolean() }), result: ConnectStatusSchema },
  'connect.reset': { params: Empty, result: ConnectStatusSchema },
  'pairing.cancel': { params: Empty, result: z.object({ ok: z.literal(true) }) },

  /* files */
  /** open one of AppuBot's own files (sent or received in a chat) in its default Mac app */
  'files.open': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  /** Where a visual reply (`page` part) loads from: the gateway path with a viewing key for that page only (this run). */
  'files.pageView': { params: z.object({ id: Id }), result: z.object({ path: z.string() }) },
  // LABIB: `pages`: only the pages in Pages (asked for, added or shared: `inPages`), for the rail's Pages (owner feedback,
  // 2026-12-19 #4, 2026-12-28 #5); a computer from before sends every file, so the window keeps only the pages itself too
  'files.list': { params: z.object({ threadId: Id.optional(), limit: z.number().default(50), pages: z.boolean().optional() }).default({ limit: 50 }), result: z.array(FileAttachmentSchema) },
  // LABIB: Add to Pages, Remove from Pages: the page a bot showed, with its earlier versions; nothing is deleted
  'files.setInPages': { params: z.object({ id: Id, inPages: z.boolean() }), result: FileAttachmentSchema },
  /** LABIB: Delete page (feedback 2026-12-29 #3): the page with every version of it, and its share link */
  'files.deletePage': { params: z.object({ id: Id }), result: z.object({ deleted: z.array(Id) }) },
  'files.sendToDevices': { params: z.object({ path: z.string(), caption: z.string().optional(), threadId: Id.optional() }), result: FileAttachmentSchema },

  // LABIB: MCP Apps (labib/packages/mcp-apps): what the window's frame of an `app` part asks the core. The computer's
  // own window only (handlers.ts). `call` and `message` act for the app, and are refused (`forbidden`) until the person
  // has allowed that app in that chat (`permission` with `grant`).
  /** where the app's frame loads from (this run's key for that app only), and what the view is told of its tool and sandbox */
  'mcpApps.view': {
    params: z.object({ appId: Id }),
    result: z.object({
      path: z.string(), tool: z.object({ name: z.string(), title: z.string().optional(), description: z.string().optional(), inputSchema: z.record(z.string(), z.unknown()) }),
      csp: z.object({ connectDomains: z.array(z.string()).optional(), resourceDomains: z.array(z.string()).optional(), frameDomains: z.array(z.string()).optional(), baseUriDomains: z.array(z.string()).optional() }),
      permissions: z.object({ camera: z.object({}).optional(), microphone: z.object({}).optional(), geolocation: z.object({}).optional(), clipboardWrite: z.object({}).optional() }),
      allow: z.string(), prefersBorder: z.boolean().optional(),
    }),
  },
  /** a tool of the app's own server, called for the app (`tools/call`): only one that is switched on and visible to apps */
  'mcpApps.call': { params: z.object({ appId: Id, name: z.string().min(1).max(128), arguments: z.record(z.string(), z.unknown()).default({}) }), result: z.record(z.string(), z.unknown()) },
  /** the app writes into its chat as the person (`ui/message`): text and pictures */
  'mcpApps.message': { params: z.object({ appId: Id, content: z.array(z.unknown()).min(1).max(20) }), result: z.object({ ok: z.literal(true) }) },
  /** whether the person has allowed the app to act in its chat; `grant: true` records their yes */
  'mcpApps.permission': { params: z.object({ appId: Id, grant: z.boolean().optional() }), result: z.object({ allowed: z.boolean() }) },

  /* agent bridge (called by the MCP bridge process on behalf of the running agent; role 'agent') */
  'agent.ask': { params: z.object({ question: z.string(), options: z.array(z.string()).default([]), timeoutSec: z.number().default(600) }), result: z.object({ answer: z.string().nullable() }) },
  /**
   * A form card in the chat (`ask_form`): the user fills in the fields and sends it. `values` null: no answer in time
   * (or the turn ended); `declined`: they turned it down.
   */
  'agent.askForm': {
    params: z.object({ question: z.string().min(1).max(2000), fields: z.array(FormFieldSchema).min(1).max(20), submit: z.string().max(40).optional(), timeoutSec: z.number().default(900) }),
    /** `answer`: the user answered in words instead (an older app, Telegram) */
    result: z.object({ values: z.record(z.string(), FormValue).nullable(), declined: z.boolean().optional(), answer: z.string().optional() }),
  },
  /** a separate chat message, now (its own bubble), from the bot in its running turn */
  'agent.say': { params: z.object({ text: z.string().min(1).max(4000) }), result: z.object({ ok: z.literal(true) }) },
  /**
   * LABIB: the caller writes its own role line (`set_role`, wave 2 item 3), or, with `group`, the role line of a team it
   * leads. `botId`, when given, must be the caller's own: no bot writes another's. The line shows under the name in
   * the agents list; the person may change it too.
   */
  'agent.setRole': {
    params: z.object({ role: RoleText.refine((t) => t.length > 0, 'Write a role line of a few words, like "SEO writer"'), botId: Id.optional(), group: z.string().min(1).optional() }),
    result: z.object({ ok: z.literal(true), role: z.string(), group: Id.optional() }),
  },
  /*
   * The user's connected apps (Composio), limited to the ones this bot may use: find tools for a task, read their
   * inputs, run them. Arguments and results are Composio's own (JSON), filtered by the gateway.
   */
  /**
   * Ask the user to connect an app (or turn one already connected on for this bot) on a card in the chat
   * (`apps_request`): its buttons run the connection (`apps.connect`) or the switch (`bots.update`), and the card
   * settles once the app is connected and on for the bot. `connected`/`on` say where it ended; `declined`: turned
   * down; neither and not connected: no answer in time, or answered in words (`answer`).
   */
  'agent.apps.request': {
    params: z.object({ slug: z.string().min(1).max(80), reason: z.string().max(500).optional(), timeoutSec: z.number().default(900) }),
    result: z.object({ slug: z.string(), name: z.string(), connected: z.boolean(), on: z.boolean(), declined: z.boolean().optional(), answer: z.string().optional(), note: z.string().optional() }),
  },
  'agent.apps.search': { params: z.object({ queries: z.array(z.object({ use_case: z.string().min(1).max(1024), known_fields: z.string().optional() })).min(1).max(10) }), result: z.object({ text: z.string() }) },
  'agent.apps.schemas': { params: z.object({ tool_slugs: z.array(z.string().min(1)).min(1).max(50) }), result: z.object({ text: z.string() }) },
  'agent.apps.execute': {
    params: z.object({ tools: z.array(z.object({ tool_slug: z.string().min(1), arguments: z.record(z.string(), z.unknown()), account: z.string().optional() })).min(1).max(50), thought: z.string().optional() }),
    result: z.object({ text: z.string(), isError: z.boolean().optional() }),
  },
  // LABIB: how an app the bot made in Jadawel looks, on a computer and a phone (labib/packages/wiring/src/appLook.ts)
  'agent.apps.look': {
    params: z.object({ url: z.string().min(1).max(300) }),
    result: z.object({ text: z.string(), isError: z.boolean().optional(), images: z.array(z.object({ data: z.string(), mimeType: z.string() })).max(2).optional() }),
  },
  /** The tools of the custom connectors this bot may use, as the bridge offers them (`<connector>__<tool>`). */
  'agent.connectors.tools': { params: Empty, result: z.object({ tools: z.array(ConnectorAgentToolSchema) }) },
  /** Runs one of them on its connector. */
  'agent.connectors.call': {
    params: z.object({ name: z.string().min(1).max(128), arguments: z.record(z.string(), z.unknown()).default({}) }),
    result: z.object({ content: z.array(ConnectorContentSchema), isError: z.boolean() }),
  },
  'agent.notify': { params: z.object({ title: z.string(), body: z.string().default('') }), result: z.object({ ok: z.literal(true) }) },
  'agent.sendFile': { params: z.object({ path: z.string(), caption: z.string().optional() }), result: FileAttachmentSchema },
  /** A visual reply: self-contained HTML shown in the chat (`page` part); local images by path are built in. */
  'agent.showPage': { params: z.object({ title: z.string().min(1).max(120), html: z.string().min(1).max(PAGE_HTML_MAX), /* LABIB: the person asked for a page (none: a visual answer) */ asked: z.boolean().optional() }), result: z.object({ ok: z.literal(true), bytes: z.number(), /* LABIB: the page's id, for share_page, and whether Pages has it */ id: Id.optional(), inPages: z.boolean().optional() }) },
  /**
   * Hear an audio or video file on this computer (a voice note or clip the user sent, a recording in the bot's
   * folder): its words, with this computer's speech model. `language` an ISO code ('auto' or unsent: the model finds it).
   */
  'agent.transcribe': { params: z.object({ path: z.string(), language: z.string().optional() }), result: z.object({ text: z.string(), durationMs: z.number() }) },
  /**
   * Send the user a voice message now: `text` read aloud with this computer's voice, as a voice note in their chat
   * (a `voice` part, `kind: 'reply'`) and on Telegram when the turn came from there. `caption`: words shown with it.
   */
  'agent.speak': {
    params: z.object({ text: z.string().min(1).max(VOICE_SPEAK_MAX_CHARS), language: SpeechLanguage.optional(), voice: SpeechVoice.optional(), caption: z.string().max(1000).optional() }),
    result: z.object({
      ok: z.literal(true), file: FileAttachmentSchema, durationMs: z.number(), language: SpeechLanguage,
      /** LABIB: the cloud provider failed and this computer read it instead (voice.speak's `notice`), for the bot to tell the person */
      notice: z.string().optional(),
    }),
  },
  /*
   * The calling bot's memory (MEMORY.md), shared by all its threads: `remember` adds a dated line (`added` false when
   * it already says that); `memory.update` replaces the one line containing `find` (an empty `text` removes it);
   * `memory.forget` removes every line containing `text`. `chars` is the memory's size afterwards.
   */
  'agent.remember': { params: z.object({ text: z.string() }), result: z.object({ ok: z.literal(true), path: z.string(), added: z.boolean(), chars: z.number().int() }) },
  'agent.memory.read': { params: Empty, result: z.object({ memory: z.string(), path: z.string(), chars: z.number().int() }) },
  'agent.memory.recall': {
    params: z.object({ query: z.string().min(1).max(2000), limit: z.number().int().min(1).max(20).default(8) }),
    result: z.object({ how: z.enum(['search', 'words']), results: z.array(z.object({ text: z.string(), day: z.string().nullable(), pinned: z.boolean() })) }),
  },
  'agent.memory.update': {
    params: z.object({ find: z.string().min(1), text: z.string() }),
    result: z.object({ ok: z.literal(true), path: z.string(), removed: z.string(), added: z.string().optional(), chars: z.number().int() }),
  },
  'agent.memory.forget': { params: z.object({ text: z.string().min(1) }), result: z.object({ ok: z.literal(true), path: z.string(), removed: z.array(z.string()), chars: z.number().int() }) },
  // LABIB: `waiting`: the skill isn't written yet, it waits for the person to keep it (labib/packages/learning)
  'agent.saveSkill': { params: z.object({ name: z.string(), description: z.string().default(''), body: z.string() }), result: SkillSchema.extend({ waiting: z.boolean().optional() }) },
  'agent.context': { params: Empty, result: z.object({ botId: Id, threadId: Id, botName: z.string(), workspace: z.string(), computerUse: z.boolean() }) },
  /*
   * A bot looking after itself and the other bots: its own profile and theirs, and their conversations (text only).
   * No `id` means the calling bot (from its token, never a parameter). The writable fields leave out what would grant
   * abilities (permission mode, agent, apps, computer use).
   */
  'agent.bots.list': { params: Empty, result: z.array(AgentBotSummarySchema) },
  'agent.bots.get': { params: z.object({ id: Id.optional() }), result: AgentBotDetailSchema },
  'agent.bots.update': { params: z.object({ id: Id.optional(), patch: AgentBotPatch }), result: AgentBotDetailSchema },
  /** a new bot, once the user allows it in the caller's chat (it starts quiet: no greeting) */
  /**
   * A bot's routines (prompts it runs on a schedule, in its current chat): its own without `botId`. Creating one, and
   * changing what one runs or when (or turning it on), wait for the user's "Allow" in the caller's chat.
   */
  'agent.routines.list': { params: z.object({ botId: Id.optional() }).default({}), result: z.array(RoutineSchema.extend({ when: z.string() })) },
  'agent.routines.create': {
    params: RoutineSchema.pick({ name: true, prompt: true, schedule: true }).extend({ botId: Id.optional(), deliverTo: RoutineSchema.shape.deliverTo.optional(), enabled: z.boolean().optional() }),
    result: RoutineSchema.extend({ when: z.string() }),
  },
  'agent.routines.update': { params: z.object({ id: Id, patch: patchOf(RoutineSchema.pick({ name: true, prompt: true, schedule: true, enabled: true, deliverTo: true })) }), result: RoutineSchema.extend({ when: z.string() }) },
  'agent.routines.delete': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  // LABIB: run a routine now (run_routine, item 75): the prompt the person already allowed goes to its agent's chat at
  // once, as its schedule would send it. The core refuses a routine starting itself and one that ran a moment ago.
  'agent.routines.run': { params: z.object({ id: Id }), result: RoutineSchema.extend({ when: z.string() }) },
  /**
   * Bots talking to each other. `message`: one bot, by id or name, gets `text` in its current chat as a message from
   * the caller (never the user) and answers; with `wait` (default) the reply comes back here, else only
   * `{reply: null}` at once. `broadcast` (a chief only): the same to every other bot (or `botIds`), replies gathered.
   */
  'agent.bots.message': {
    params: z.object({ bot: z.string().min(1), text: z.string().min(1).max(20000), wait: z.boolean().default(true) }),
    // LABIB: `later`: it waits for a free place on the cloud computer that only the caller's turn can give: its answer comes to the caller by itself
    result: z.object({ bot: z.object({ id: Id, name: z.string() }), threadId: Id, reply: z.string().nullable(), timedOut: z.boolean().default(false), later: z.boolean().optional() }),
  },
  'agent.bots.broadcast': {
    params: z.object({ text: z.string().min(1).max(20000), botIds: z.array(Id).optional(), wait: z.boolean().default(true) }),
    result: z.object({ replies: z.array(z.object({ bot: z.object({ id: Id, name: z.string() }), reply: z.string().nullable(), timedOut: z.boolean().default(false), later: z.boolean().optional() /* LABIB */ })) }),
  },
  /** the caller's groups (every group for a chief), each with its members' names and who leads */
  'agent.groups.list': { params: Empty, result: z.array(GroupSchema.extend({ members: z.array(z.object({ id: Id, name: z.string(), chief: z.boolean() })), lead: z.string().optional() })) },
  /** post to a group the caller is in (from its own chat; in a group turn its reply is posted by itself) */
  'agent.groups.post': { params: z.object({ group: z.string().min(1), text: z.string().min(1).max(20000) }), result: GroupMessageSchema },
  /** make a group, once the user allows it */
  /** the bot proposes a goal to work on by itself in this chat (an Allow card); answers once allowed or refused */
  'agent.goal.start': { params: z.object({ objective: z.string().min(1).max(2000), maxTurns: z.number().int().min(1).max(GOAL_TURNS_MAX).optional(), hours: z.number().positive().max(GOAL_HOURS_MAX).optional() }), result: z.object({ goal: GoalSchema }) },
  /** the bot ends its goal: achieved, or it can't go on without the user */
  'agent.goal.finish': { params: z.object({ status: z.enum(['done', 'blocked']), note: z.string().max(2000).default('') }), result: z.object({ goal: GoalSchema }) },
  'agent.groups.create': { params: z.object({ name: z.string().min(1).max(80), botIds: z.array(Id).min(1).max(20), leadId: Id.optional() }), result: GroupSchema },
  'agent.bots.create': {
    // no .partial() of BotSchema: Zod 4 would fill its defaults (computer use on, a fixed look) for what the bot left out
    params: z.object({
      name: z.string(), job: z.string().optional(), instructions: z.string().optional(), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
      shape: BotShape.optional(), providerId: Id.optional(), computerUse: z.boolean().optional(),
    }),
    result: AgentBotDetailSchema,
  },
  /** the vault's items as a bot may know them: names and what's not secret (contact info in full), never a secret */
  'agent.vault.list': { params: z.object({ kind: VaultKind.optional() }).default({}), result: z.object({ items: z.array(VaultItemSchema) }) },
  /**
   * Types a saved secret (or a contact field) into an app window, as computer_type would, without the bot seeing it.
   * The first use of an item in a chat waits for the user's "Allow". Nothing of the window comes back.
   */
  'agent.vault.fill': {
    params: z.object({
      id: Id,
      field: z.enum(['username', 'password', 'otp', 'number', 'cvc', 'expiry', 'cardholder', 'fullName', 'email', 'phone', 'company', 'address1', 'address2', 'city', 'region', 'postalCode', 'country']),
      pid: z.number().int(), windowId: z.number().int(), label: z.string().optional(), element: z.string().optional(),
    }),
    result: z.object({ ok: z.boolean(), text: z.string() }),
  },
  /**
   * Puts a saved API key in this bot's private keys file (`KEY=value` lines, this user only), after the user's "Allow"
   * the first time in a chat, and says where it is.
   */
  'agent.vault.key': { params: z.object({ id: Id }), result: z.object({ path: z.string(), envName: z.string() }) },
  /**
   * The user's own computer's files (carry.ts), for a bot on their AppuBot computer: the folders they lent (no
   * `path`), or what is in one. Fails with words when no computer is linked or it isn't on.
   */
  'agent.mac.list': { params: z.object({ path: z.string().max(2048).optional() }).default({}), result: z.object({ mac: z.string(), folders: z.array(MacFolderSchema).optional(), path: z.string().optional(), entries: LinkEntriesSchema.shape.entries.optional(), truncated: z.boolean().optional() }) },
  /** files and folders there whose name has `query` in it, under `path` or every lent folder */
  'agent.mac.find': { params: z.object({ query: z.string().trim().min(1).max(200), path: z.string().max(2048).optional() }), result: z.object({ mac: z.string(), entries: LinkEntriesSchema.shape.entries, truncated: z.boolean().optional() }) },
  /** copies one file from there into the bot's inbox here and says where it is */
  'agent.mac.fetch': { params: z.object({ path: z.string().min(1).max(2048) }), result: z.object({ path: z.string(), name: z.string(), bytes: z.number() }) },
  /**
   * saves a file there: a file in the bot's own folder here (`from`) or `text`, created or replacing what is at `path`,
   * only in a folder the user switched to take changes (decided there; a replaced file's old version goes to its Trash)
   */
  'agent.mac.put': {
    params: z.object({ path: z.string().min(1).max(2048), from: z.string().min(1).max(4096).optional(), text: z.string().max(MAC_PUT_TEXT_MAX).optional() })
      .refine((p) => (p.from === undefined) !== (p.text === undefined), { message: 'Give either from (a file in your folder) or text, not both.' }),
    result: LinkPutSchema.extend({ mac: z.string() }),
  },
  /**
   * Ask the user to add a login, card, API key or contact info to the Vault, on a card in the chat they fill in (or
   * pick one already saved). The secrets go straight into the Vault: the bot gets the item as `vault.list` shows it,
   * and the chat is allowed to use it (no second "Allow"). `item` null: declined (`declined`) or no answer in time.
   * `name`/`site`/`username`/`envName` fill the card in to start with.
   */
  'agent.vault.request': {
    params: z.object({
      kind: VaultKind,
      name: z.string().trim().min(1).max(80),
      reason: z.string().max(500).optional(),
      site: z.string().max(200).optional(),
      username: z.string().max(200).optional(),
      envName: z.string().max(80).optional(),
      timeoutSec: z.number().default(900),
    }),
    result: z.object({ item: VaultItemSchema.nullable(), declined: z.boolean().optional(), picked: z.boolean().optional() }),
  },
  /**
   * Ask the user to connect a Telegram bot to this bot on a card in the chat (`telegram_request`): the token is typed
   * in on the computer and never reaches the bot. `channel` is the connected Telegram bot (its handle and pairing
   * code); null: declined (`declined`), no answer in time, or answered in words.
   */
  'agent.telegram.request': {
    params: z.object({ reason: z.string().max(500).optional(), timeoutSec: z.number().default(900) }),
    result: z.object({ channel: ChannelSchema.nullable(), declined: z.boolean().optional(), already: z.boolean().optional() }),
  },
  /** the bot's reaction on the user's message in its thread (`messageId`, else their latest), `null` takes it back */
  'agent.react': { params: z.object({ emoji: z.string().min(1).max(16).nullable(), messageId: Id.optional() }), result: z.object({ ok: z.literal(true), messageId: Id }) },
  'agent.bots.history': {
    params: z.object({ id: Id.optional(), before: HistoryCursor.optional(), limit: z.number().int().min(1).max(100).default(30) }),
    result: z.object({ messages: z.array(AgentHistoryMessageSchema), hasMore: z.boolean() }),
  },
  // LABIB: the Office manager's tools (labib/packages/office-mcp). One method for all of them: the core answers it only
  // when the calling session's bot is the Office manager (handlers.ts), and what each tool is lives in Labib's package.
  'agent.office': {
    params: z.object({ tool: z.string().min(1).max(64), args: z.record(z.string(), z.unknown()).default({}) }),
    result: z.object({ text: z.string(), isError: z.boolean().optional() }),
  },
  // LABIB: a bot's cards (`show_component`, `update_component`, `read_component`: labib/packages/genui); its args are
  // @labib/genui's to check
  'agent.ui': {
    params: z.object({ op: z.enum(['show', 'update', 'read']), args: z.record(z.string(), z.unknown()).default({}) }),
    result: z.object({ text: z.string(), isError: z.boolean().optional() }),
  },
  // LABIB: learning from conversations (labib/packages/learning): the global switch, a bot's own, what it learned, Undo;
  // a lesson that waits is kept (`text`: the person's own wording of it, a skill's steps) or discarded. `get` with an `id`: only that one
  'learning.get': { params: z.object({ botId: Id.optional(), id: Id.optional() }).default({}), result: LearningStateSchema },
  'learning.keep': { params: z.object({ id: Id, text: z.string().max(100_000).optional() }), result: z.object({ ok: z.literal(true), item: LearnedItemSchema }) },
  'learning.discard': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true), item: LearnedItemSchema }) },
  'learning.update': { params: z.object({ enabled: z.boolean().optional(), botId: Id.optional(), learn: z.boolean().optional() }), result: LearningStateSchema },
  'learning.undo': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true), item: LearnedItemSchema, removed: z.boolean() }) },
  // LABIB: workspaces (labib/packages/workspaces, `CoreDeps.workspaces`): the owner's, on the computer or a full phone;
  // never a limited device's or a bot's (handlers.ts `checkRole`). `switch` answers first, then the whole computer moves
  // to the other workspace (the window reloads, phones reconnect); `busy` names a bot mid-turn, `force` stops its turns.
  // `delete`: a workspace never used goes at once, a used one is archived (restorable, purged after six months unused).
  'workspaces.list': { params: Empty, result: z.object({ items: z.array(WorkspaceSchema) }) },
  'workspaces.create': { params: z.object({ name: z.string().min(1).max(60), mark: WorkspaceMarkSchema, switchTo: z.boolean().default(true) }), result: WorkspaceSchema },
  'workspaces.update': { params: z.object({ id: z.string(), name: z.string().min(1).max(60).optional(), mark: WorkspaceMarkSchema.optional(), muted: z.boolean().optional() }), result: WorkspaceSchema },
  'workspaces.delete': { params: z.object({ id: z.string() }), result: z.object({ outcome: z.enum(['deleted', 'archived']) }) },
  'workspaces.restore': { params: z.object({ id: z.string() }), result: WorkspaceSchema },
  'workspaces.switch': { params: z.object({ id: z.string(), force: z.boolean().default(false) }), result: z.object({ ok: z.literal(true) }) },
  'workspaces.invite':   { params: z.object({ id: z.string() }), result: z.object({ code: z.string().regex(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/), link: z.string().url(), expiresAt: z.number() }) },
  'workspaces.join':     { params: z.object({ code: z.string().min(8).max(300) /* a code or the link */ }), result: z.object({ status: z.enum(['pending', 'joined']), workspace: WorkspaceSchema.optional(), team: z.string().optional() }) },
  'workspaces.requests': { params: z.object({ id: z.string() }), result: z.object({ requests: z.array(JoinRequestSchema) }) },
  'workspaces.answer':   { params: z.object({ id: z.string(), requestId: z.string(), approve: z.boolean() }), result: z.object({ ok: z.literal(true) }) },
  'workspaces.members':  { params: z.object({ id: z.string() }), result: WorkspaceMembersSchema },
  'workspaces.suspendMember': { params: z.object({ id: z.string(), memberId: z.string().min(1).max(80), suspended: z.boolean() }), result: WorkspaceMembersSchema },
  'workspaces.team':     { params: z.object({ name: z.string().min(1).max(60), mark: WorkspaceMarkSchema }), result: z.object({ status: z.enum(['created', 'checkout']), workspace: WorkspaceSchema.optional(), checkoutUrl: z.string().url().optional() }) },
  // LABIB: My tasks (labib/packages/tasks, `CoreDeps.tasks`). Who sees and changes what is decided in the core by the
  // caller's role, team member id and bot id (handlers.ts `checkRole`, labib/packages/tasks `rules.ts`), never by text:
  // a member sees their own tasks and the team's shared ones, an admin everyone's; a bot adds tasks for the person
  // (captured, kept or dismissed by them) and changes only tasks assigned to itself; only a person removes one.
  // `dismissed`: also list dismissed captures.
  'tasks.list': { params: z.object({ dismissed: z.boolean().default(false) }).default({ dismissed: false }), result: z.object({ items: z.array(TaskSchema) }) },
  'tasks.add': { params: TaskInputSchema, result: TaskSchema },
  'tasks.update': { params: z.object({ id: Id, patch: TaskPatchSchema }), result: TaskSchema },
  'tasks.remove': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true), removed: z.number().int() }) },
  // LABIB: My tasks' calendar sync, the person's alone (off by default): `app` the connected calendar timed tasks are
  // copied to, null when off; `apps` the calendars connected in Apps that it can use; `error` the last copy that failed
  'tasks.sync.get': { params: z.object({}).default({}), result: TaskSyncStateSchema },
  'tasks.sync.set': { params: z.object({ app: z.string().min(1).max(80).nullable() }), result: TaskSyncStateSchema },
  // LABIB: Notes (labib/packages/notes, `CoreDeps.notes`). Who sees and changes what is decided in the core by the
  // caller's role, team member id and bot id (labib/packages/notes `rules.ts`): a member sees their own notes and the
  // shared ones, an admin everyone's; a bot sees the notes of the member it runs for, makes notes marked as its own,
  // changes one only in a turn the person started, and never removes one. `query` searches titles, words and tags
  // (Arabic letters folded), `tag` keeps one tag's notes.
  'notes.list': { params: z.object({ query: z.string().max(200).optional(), tag: NoteTagSchema.optional() }).default({}), result: z.object({ items: z.array(NoteSummarySchema), tags: z.array(z.string()) }) },
  'notes.get': { params: z.object({ id: Id }), result: NoteSchema },
  'notes.add': { params: NoteInputSchema.default({}), result: NoteSchema },
  // `base`: the note's `updatedAt` the screen's edit starts from. When the note has changed since (another screen saved
  // first), the write is refused with `conflict` and nothing changes: the screen reads the note again. A bot's tools
  // send none and write over the latest text, which they read first.
  'notes.update': { params: z.object({ id: Id, patch: NotePatchSchema, base: Timestamp.optional() }), result: NoteSchema },
  'notes.remove': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  // LABIB: Share links (labib/packages/share), only on a cloud computer (elsewhere `unavailable`). A bot shares a page
  // it showed in one of its own chats (`pageId`, from show_page), and only once the person taps Share on the card the
  // core shows (`status`: `declined` or `unanswered` otherwise); it lists and revokes its own links. The person's
  // devices list and revoke every link (a team member's, those of their own bots).
  'agent.share.create': {
    params: z.object({ pageId: Id, days: z.number().int().min(1).max(SHARE_LIMITS.daysMax).optional() }),
    result: z.object({ status: z.enum(['shared', 'declined', 'unanswered']), share: SharedPageSchema.optional() }),
  },
  'agent.share.list': { params: z.object({}).default({}), result: z.object({ items: z.array(SharedPageSchema) }) },
  'agent.share.revoke': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  // `passwords`: this computer can protect a link and share a dashboard (one from before says nothing, and would drop them unsaid)
  'shares.list': { params: z.object({}).default({}), result: z.object({ items: z.array(SharedPageSchema), passwords: z.boolean().optional() }) },
  'shares.revoke': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
  // LABIB: a page shared by the person from the rail's Pages (2026-12-19 #4): their click is the approval, so there is no
  // card; the person's devices only (a team member their own bots' pages). The same page again: its live link.
  'shares.createPage': {
    params: z.object({ pageId: Id, days: z.number().int().min(1).max(SHARE_LIMITS.daysMax).optional(), password: SharePasswordSchema.optional() }),
    result: SharedPageSchema,
  },
  // LABIB: one dashboard shared by the computer's owner (owner feedback, 2026-12-29 #5): read-only, with the numbers it has
  // each time it is opened. The same dashboard again: its live link.
  'shares.createDashboard': {
    params: z.object({ boardId: Id, days: z.number().int().min(1).max(SHARE_LIMITS.daysMax).optional(), password: SharePasswordSchema.optional() }),
    result: SharedPageSchema,
  },
  // LABIB: a live link's password, set, changed or taken away (null)
  'shares.setPassword': { params: z.object({ id: Id, password: SharePasswordSchema.nullable() }), result: SharedPageSchema },

  // LABIB: an agent's reference files (labib/packages/knowledge, `CoreDeps.knowledge`). The person's window (the owner,
  // or a full phone: a team member only for their own agents) lists, adds, pins, removes and reads again an agent's
  // files by `botId`; an agent searches, outlines and reads only its own, by the bot id of its session (never a param).
  // `add` takes files already stored on this computer (`files.*` ids): never a path. `pin` adds the file as a reference
  // when it isn't one; `remove` drops it from that agent alone (its text goes when no agent keeps it).
  'knowledge.list': { params: z.object({ botId: Id }), result: z.object({ items: z.array(KnowledgeFileSchema) }) },
  'knowledge.add': { params: z.object({ botId: Id, fileIds: z.array(Id).min(1).max(50) }), result: z.object({ items: z.array(KnowledgeFileSchema) }) },
  'knowledge.pin': { params: z.object({ botId: Id, fileId: Id, pinned: z.boolean() }), result: z.object({ ok: z.literal(true) }) },
  'knowledge.remove': { params: z.object({ botId: Id, fileId: Id }), result: z.object({ ok: z.literal(true) }) },
  'knowledge.reindex': { params: z.object({ botId: Id, fileId: Id.optional() }), result: z.object({ ok: z.literal(true) }) },
  'agent.knowledge.search': {
    params: z.object({ query: z.string().trim().min(1).max(300), fileId: Id.optional(), limit: z.number().int().min(1).max(KNOWLEDGE_LIMITS.searchMax).default(5) }),
    result: z.object({ hits: z.array(KnowledgeHitSchema), indexing: z.number().int().nonnegative() }),
  },
  'agent.knowledge.outline': {
    params: z.object({ fileId: Id }),
    result: z.object({ fileId: Id, name: z.string(), status: KnowledgeStatusSchema, lines: z.number().int().nonnegative(), items: z.array(KnowledgeOutlineItemSchema) }),
  },
  'agent.knowledge.read': {
    params: z.object({ fileId: Id, startLine: z.number().int().positive(), endLine: z.number().int().positive() }),
    result: z.object({ fileId: Id, name: z.string(), startLine: z.number().int().positive(), endLine: z.number().int().nonnegative(), lines: z.number().int().nonnegative(), text: z.string(), header: z.string().optional(), cut: z.boolean() }),
  },

  // LABIB: the developer Inspector (labib/packages/inspector), for the computer's own window only (handlers.ts `checkRole`).
  // `read`: the entries after `after` (a `seq`), of one chat or of all; with `waitMs`, it waits that long for one to come
  // (the panel's live view). `set`: switch it on or off (off drops what it kept), or clear a chat's entries (or all).
  'inspector.read': {
    params: z.object({ threadId: Id.optional(), after: z.number().int().min(0).default(0), waitMs: z.number().int().min(0).max(25_000).default(0), limit: z.number().int().min(1).max(5000).default(1000) }),
    result: z.object({ enabled: z.boolean(), seq: z.number().int(), events: z.array(InspectorEventSchema), more: z.boolean() }),
  },
  'inspector.set': { params: z.object({ enabled: z.boolean().optional(), clear: z.boolean().optional(), threadId: Id.optional() }), result: InspectorStatusSchema },
  // LABIB: WebMCP (labib/packages/webmcp): the web pages a bot opens in a Labib window and the tools they offer. One
  // method for its four tools (`web_open`, `web_tools`, `web_call`, `web_close`), answered by `CoreDeps.web` (handlers.ts).
  'agent.web': {
    params: z.object({ tool: z.string().min(1).max(64), args: z.record(z.string(), z.unknown()).default({}) }),
    result: z.object({ text: z.string(), isError: z.boolean().optional(), image: z.object({ data: z.string(), mimeType: z.string() }).optional() }),
  },
  // LABIB: the Browser tab of a bot's panel (labib/packages/webmcp), for the computer's own window only (handlers.ts
  // `checkRole`): the bot's pages from all its chats and the sites they may use (`web.tabs`); a page laid live over the
  // panel at `bounds` (CSS px of the window's page; `tabId: null` takes it out, alive and hidden) (`web.dock`); the
  // address bar's buttons, the page's own window and closing it (`web.nav`); and Remove on an allowed site (`web.revoke`).
  'web.tabs':   { params: z.object({ botId: Id }), result: z.object({ tabs: z.array(WebTabSchema), sites: z.array(WebSiteGrantSchema) }) },
  'web.dock':   { params: z.object({ tabId: z.string().nullable(), bounds: z.object({ x: z.number(), y: z.number(), width: z.number(), height: z.number() }).optional(), radius: z.number().optional() }), result: z.object({ ok: z.literal(true) }) },
  'web.nav':    { params: z.object({ tabId: z.string(), action: z.enum(['back', 'forward', 'reload', 'stop', 'window', 'close']) }), result: z.object({ ok: z.literal(true) }) },
  'web.revoke': { params: z.object({ threadId: Id, site: z.string() }), result: z.object({ ok: z.literal(true) }) },

  /*
   * voice: speech on this computer, for every client. Models (`VOICE_MODELS`) download once on first use into
   * `<dataDir>/voice-models` and run on the CPU through sherpa-onnx; nothing is sent anywhere.
   */
  'voice.status': { params: Empty, result: VoiceStatusSchema },
  /** starts a model's download (returns at once; `voice.status` events follow its progress) */
  'voice.models.download': { params: z.object({ id: VoiceModelId }), result: VoiceStatusSchema },
  'voice.models.cancel': { params: z.object({ id: VoiceModelId }), result: VoiceStatusSchema },
  /** deletes a model's files from this computer (it downloads again on the next use) */
  'voice.models.remove': { params: z.object({ id: VoiceModelId }), result: VoiceStatusSchema },
  /**
   * Starts downloading what voice needs with the current settings (`settings.voice.sttModel`), if missing. `only:
   * 'voice'`: for a client that hears you itself (a phone's own recognizer); LABIB: nothing to download then, Labib's
   * server speaks.
   */
  'voice.prepare': { params: VoiceOnly, result: VoiceStatusSchema },
  /**
   * Loads the speech model the settings pick now (if it is downloaded), and keeps it loaded for
   * `VOICE_WARM_MS` after the last call: a client in a live conversation calls it on starting and every ~20 s, so no
   * turn waits for a model to load. Answers once both are loaded; `stt`/`tts`: which ones are. `only`: `'voice'`
   * leaves the speech model alone (the client hears you itself), `'speech'` the voice (it reads elsewhere).
   */
  'voice.warm': { params: VoiceWarmParams, result: z.object({ stt: z.boolean(), tts: z.boolean() }) },
  /**
   * Speech → text on this computer. `audio` is base64: 16 kHz mono 16-bit little-endian PCM (`pcm16`), an OGG/Opus
   * file (`ogg`: a Telegram voice note, a phone's recording), or anything else this computer decodes (`encoded` with
   * `mimeType`: WebM/Opus, MP3, M4A, WAV; the desktop app only). `language` overrides `settings.voice.language`.
   * `keep` stores the recording as a file (returned as `recording`) so the message can carry it (`chat.send` `voice`).
   * Any client may call this: a phone records, this computer hears. Fails with `voice_not_ready` while the model
   * is missing (download it with `voice.prepare`).
   */
  'voice.transcribe': {
    params: z.object({
      audio: z.string().min(1), format: z.enum(['pcm16', 'ogg', 'encoded']).default('pcm16'), mimeType: z.string().optional(),
      language: z.string().optional(), keep: z.boolean().default(false),
    }),
    result: z.object({ text: z.string(), durationMs: z.number(), recording: FileAttachmentSchema.optional(), /* LABIB: the cloud provider failed and this computer heard it instead (contract 3) */ notice: z.string().optional() }),
  },
  /**
   * Text → speech on this computer: an OGG/Opus file (base64 `audio`, `audio/ogg`) any client plays. Markdown is read
   * as words (code, tables and links' addresses are left out). LABIB: Labib's server reads it (no local voice).
   * `language` unsent: guessed from the text; `voice` is sent by older apps and left alone (LABIB). With `threadId` and `messageId` the audio is also stored and attached to that
   * message as a `voice` part (`kind: 'reply'`, always OGG), so every client can play it again. Fails with
   * `voice_not_ready` while the voice model is missing. LABIB: fails with `voice_unavailable` (`data.why`: a
   * `VoiceSpeechWhy`) when the reply can't be spoken: the caller shows its text instead. A live conversation's reading (voice mode) asks for `wav`
   * (16-bit PCM WAV at the voice's rate: no encoding, plays at once) and `live` (the voice model takes fewer passes:
   * about a third sooner, a little less polish).
   */
  // LABIB: spoken replies come from Labib's server, within the account's minutes (services/voiceSpeech.ts). What is
  // left, read from the server (`refresh`: now, not the last answer kept); never fails: `why` says what is in the way.
  'voice.allowance': { params: z.object({ refresh: z.boolean().optional() }), result: VoiceAllowanceSchema },
  /** LABIB: a hosted checkout for one more hour of spoken replies, opened by whoever asked (the window, the phone); the owner's own act */
  'voice.allowance.buy': { params: Empty, result: z.object({ checkoutUrl: z.string().url() }) },
  'voice.speak': {
    params: z.object({
      text: z.string().min(1).max(VOICE_SPEAK_MAX_CHARS), language: SpeechLanguage.optional(), voice: SpeechVoice.optional(), threadId: Id.optional(), messageId: Id.optional(),
      format: z.enum(['ogg', 'wav']).default('ogg'), live: z.boolean().default(false),
      /** LABIB: the bot whose reply this is, for its own voice (`Bot.voice`) when nothing ties the reading to a message (a call) */
      botId: Id.optional(),
      /**
       * LABIB: a call's reading, heard while it is made: an id the caller makes up. The audio then comes to this
       * connection as `voice.speak.audio` events with that id, in order, and the answer (once the reading is over)
       * says `streamed` with an empty `audio`. Only with `format: 'wav'` and no message; a computer that can't (one
       * from before, or one whose voice isn't Labib's server) answers with the whole `audio` as ever.
       */
      stream: z.string().min(8).max(64).optional(),
    }),
    result: z.object({
      audio: z.string(), mimeType: z.enum(['audio/ogg', 'audio/wav']), durationMs: z.number(), language: SpeechLanguage, file: FileAttachmentSchema.optional(),
      /** LABIB: the cloud provider failed and this computer read it instead (contract 3): one line, in the computer's language */
      notice: z.string().optional(),
      /** LABIB: the audio went out as `voice.speak.audio` events (`stream`); `cut`: it ended before its words did */
      streamed: z.boolean().optional(), cut: z.boolean().optional(),
      /** LABIB: how the reading went, for the call's timing line: the server's own times, and this computer's wait for the first audio and the last (ms) */
      timing: z.object({ server: CloudVoiceTimingSchema.optional(), firstMs: z.number().nullable(), totalMs: z.number() }).optional(),
    }),
  },
  /** LABIB: stop a streamed reading (the person talked over it): no more audio comes, and the server counts what it had made */
  'voice.speak.stop': { params: z.object({ stream: z.string().min(8).max(64) }), result: z.object({ ok: z.literal(true) }) },
  // LABIB: a live call (item 83): speech to speech with Gemini 4 Live through Labib's server, in the bot's voice
  // thread (services/voiceLive.ts). The window sends the mic as it comes and hears `voice.live.event`s on the
  // connection that started the call. Real work goes to the bot's own agent (`ask_agent` → a chat turn), so every
  // permission and tool is the chat's. Needs no speech model on the computer. Fails as `voice_unavailable` (`data.why`).
  'voice.live.start': {
    params: z.object({ botId: Id, threadId: Id.optional(), language: SpeechLanguage.optional() }),
    result: z.object({ sessionId: z.string(), threadId: Id, allowance: VoiceAllowanceSchema.optional() }),
  },
  /** the mic: base64 of 16-bit little-endian mono PCM at 16 kHz, about a tenth of a second at a time; `end`: it went quiet (muted) */
  'voice.live.audio': { params: z.object({ sessionId: z.string(), pcm: z.string().max(180_000), end: z.boolean().optional() }), result: z.object({ ok: z.literal(true) }) },
  'voice.live.stop': { params: z.object({ sessionId: z.string() }), result: z.object({ ok: z.literal(true) }) },
  /**
   * A stored recording or reading (a `voice` part's file: OGG/Opus, WebM, anything this computer decodes; a WAV is
   * answered as it is) as a WAV file this computer makes once and keeps (the same one answered next time), for a
   * player that can't take the original (iPhones: Ogg, WebM). Fails with `unsupported` where it can't be decoded.
   */
  'voice.convert': { params: z.object({ fileId: Id, format: z.enum(['wav']).default('wav') }), result: FileAttachmentSchema },
  // LABIB: cloud voice by API (contract 3, `apps/desktop/src/main/core/services/voiceCloud.ts`): the providers the person
  // adds in Settings › Voices (the key goes to the Vault, never back), a short check of one, its voices, and which one
  // hears and which one speaks. The owner's, on the computer or a full phone; a key is typed on the computer only.
  'voice.cloud.save':   { params: z.object({ provider: CloudVoiceProviderSchema.omit({ hasKey: true }), key: z.string().min(1).max(500).optional() }), result: CloudVoiceProviderSchema },
  'voice.cloud.delete': { params: z.object({ id: z.string() }), result: z.object({ ok: z.literal(true) }) },
  'voice.cloud.test':   { params: z.object({ id: z.string() }), result: z.object({ ok: z.boolean(), stt: z.boolean().optional(), tts: z.boolean().optional(), error: z.string().optional(), /* LABIB: what kind of failure, for the window to say in its language */ why: CloudVoiceFailure.optional() }) },
  'voice.cloud.voices': { params: z.object({ id: z.string() }), result: z.object({ voices: z.array(CloudVoiceInfoSchema) }) },
  'voice.cloud.use':    { params: z.object({ stt: z.string().nullable().optional(), tts: z.string().nullable().optional(), noticeSeen: z.boolean().optional() }), result: CloudVoiceSettingsSchema },
  // LABIB: a voice heard before it is picked: a short phrase read by a saved provider in `voice` (WAV), for a voice with no preview of its own (Google Live's)
  'voice.cloud.preview': { params: z.object({ id: z.string(), voice: z.string().max(200).optional(), language: SpeechLanguage.optional() }), result: z.object({ audio: z.string(), mimeType: z.literal('audio/wav'), durationMs: z.number() }) },

  // LABIB: photos by API (labib/packages/photos): the person's own key for a photo service (it goes to the Vault, never
  // back), its model, which service the agents use, and how many photos a day. `photos.test` only asks the service about
  // the key: it makes nothing and costs nothing. The owner's; a key is typed on the computer only.
  'photos.get':    { params: z.object({ /** the included photos read from the server now */ refresh: z.boolean().optional() }), result: PhotosNowSchema },
  'photos.save':   { params: z.object({ service: PhotoServiceId, key: z.string().min(1).max(500).optional(), /** null: the service's default again */ model: PhotoModelId.nullable().optional() }), result: PhotoSettingsSchema },
  'photos.delete': { params: z.object({ service: PhotoServiceId }), result: PhotoSettingsSchema },
  'photos.use':    { params: z.object({ /** null: none, and no agent has the tool */ service: PhotoServiceId.nullable().optional(), perDay: z.number().int().min(1).max(PHOTO_DAY_LIMIT.max).optional() }), result: PhotoSettingsSchema },
  'photos.test':   { params: z.object({ service: PhotoServiceId }), result: z.object({ ok: z.boolean(), why: PhotoFailure.optional(), error: z.string().optional() }) },
  'photos.models': { params: z.object({ service: PhotoServiceId }), result: z.object({ models: z.array(PhotoModelSchema) }) },
  // LABIB: an agent's `generate_photo`: made by the service in use, shown in its chat, saved in its outbox
  'agent.photos.make': {
    params: z.object({
      prompt: z.string().trim().min(1).max(PHOTO_CALL_LIMITS.promptChars), shape: PhotoShape.optional(), count: z.number().int().min(1).max(PHOTO_CALL_LIMITS.count).default(1),
      /** pictures to work from: absolute paths the agent may use */ pictures: z.array(z.string().min(1).max(4000)).max(PHOTO_CALL_LIMITS.pictures).default([]),
      name: z.string().max(80).optional(), caption: z.string().max(500).optional(),
    }),
    result: z.object({ paths: z.array(z.string()), model: z.string(), left: z.number().int().nonnegative(), /** made from Labib's included photos (`left` of those), not with the person's own key (`left` today) */ included: z.boolean().optional(), /** some of them failed, and why */ missed: z.string().optional() }),
  },

  /* settings & system */
  'settings.get': { params: Empty, result: SettingsSchema },
  'settings.update': { params: patchOf(SettingsSchema), result: SettingsSchema },
  // LABIB: how well agents are kept to their folders here (Settings › Agent capabilities › Folders)
  'fileAccess.status': { params: Empty, result: FileAccessStatusSchema },
  // LABIB: the folders of this computer, for its person to choose where an agent works from another screen: names of
  // folders inside the home folder only (labib/packages/file-access `browseFolders`); no `path`: the home folder
  'folders.browse': {
    params: z.object({ path: z.string().min(1).max(4096).optional() }).default({}),
    result: z.object({ path: z.string(), parent: z.string().optional(), folders: z.array(z.object({ name: z.string(), path: z.string() })), more: z.literal(true).optional() }),
  },
  'system.info': { params: Empty, result: SystemInfoSchema },
  'system.openPath': { params: z.object({ path: z.string() }), result: z.object({ ok: z.literal(true) }) },
  'system.ping': { params: Empty, result: z.object({ pong: z.literal(true), ts: Timestamp }) },
  'system.load': { params: Empty, result: SystemLoadSchema },
  /** a test notification: `shown` once the OS took it, else `error` (macOS: AppuBot not allowed to notify) */
  'system.testNotification': { params: Empty, result: z.object({ shown: z.boolean(), error: z.string().optional() }) },
  /** whether the OS shows AppuBot's notifications (re-read each time) */
  'system.notificationAccess': { params: Empty, result: z.object({ access: NotificationAccessSchema }) },
  /** asks the OS to allow them (macOS shows its prompt once; after that it only says what the user chose) */
  'system.requestNotifications': { params: Empty, result: z.object({ access: NotificationAccessSchema }) },
  /** the OS's notification settings for AppuBot (macOS: System Settings › Notifications › AppuBot) */
  'system.openNotificationSettings': { params: Empty, result: z.object({ ok: z.literal(true) }) },
  /** looks for an AppuBot update now (and downloads it); the result is where that left off, `system.updated` follows */
  'system.checkForUpdate': { params: Empty, result: AppUpdateStatusSchema },
  /** quits AppuBot, installs the downloaded update and opens it again (only once `ready`) */
  'system.installUpdate': { params: Empty, result: z.object({ ok: z.literal(true) }) },
  /** how much the agents on this computer were used, from their own history, with an estimated API cost (Settings › Usage) */
  'usage.summary': { params: z.object({ range: UsageRange.default('7d'), scope: UsageScope.default('all') }), result: UsageSummarySchema },
  /** how much room AppuBot's files, logs, voice models and downloaded agents take (Settings › Storage) */
  'storage.summary': { params: Empty, result: StorageSummarySchema },
  /** deletes what the storage settings say is too old now (and files no chat can show any more); the new summary */
  'storage.clean': { params: Empty, result: StorageSummarySchema },
  /** what one part holds, each with its size (files and logs newest first, the rest biggest first) */
  'storage.list': { params: z.object({ part: StoragePartId }), result: z.object({ entries: z.array(StorageEntrySchema) }) },
  /**
   * deletes the picked entries of a part the way their own pages do (Voice's model remove, Agents' remove, the
   * Library's file delete); what went, what didn't (`error`: the first reason) and the new summary
   */
  'storage.remove': {
    params: z.object({ part: StoragePartId, ids: z.array(z.string().min(1).max(512)).min(1).max(5000) }),
    result: z.object({ removed: z.array(z.string()), failed: z.array(z.string()), error: z.string().optional(), summary: StorageSummarySchema }),
  },

  /* power (the Mac) */
  /**
   * Stay awake with the lid closed. Turning it on the first time asks for the Mac's password once (a narrow rule for
   * `pmset disablesleep`), so it only works from the Mac; afterwards any full-access device may switch it.
   * `forgetRule` also removes that rule (asks for the password again).
   */
  'power.setLidClosed': { params: z.object({ on: z.boolean(), forgetRule: z.boolean().optional() }), result: PowerStatusSchema },

  /* AppuBot Cloud: the Mac's account (`cloudAccount.*`, owner only) and the cloud computer's export (cloud.ts) */
  ...CloudGatewayMethods,
  /* Encrypted all-in-one backups (`backup.*`) */
  ...BackupMethods,
  ...OneLabibMethods, // LABIB
  ...LabibBridgeMethods, // LABIB: Labib in Chrome (labib/packages/bridge): sign-in requests to answer, tabs shared from the browser
  /* Persistent Dashboard board (`dashboard.*`, `agent.dashboard.*`) */
  ...DashboardMethods,
  // LABIB: Meetings (meetings.ts)
  ...MeetingMethods,
  /** Every chat's messages searched for words (`search.messages`). */
  'search.messages': {
    params: z.object({ query: z.string().trim().min(1).max(200), botId: Id.optional(), limit: z.number().int().min(1).max(200).default(60) }),
    result: z.object({ hits: z.array(MessageSearchHitSchema), indexing: z.boolean() }),
  },
  /* Centralized Media & File Library (`files.library*`, `files.folders*`, `agent.library.*`) */
  ...LibraryMethods,
  /* Visual Workflows & AI Workflow Builder (`workflows.*`, `agent.workflows.*`) */
  ...WorkflowMethods,
  ...AgentWorkflowMethods,
  ...WorkflowChatMethods,
  /* Local API Keys & MCP Server mode (`api.*`) */
  'api.status': { params: Empty, result: ApiStatusSchema },
  'api.createKey': { params: z.object({ botId: Id }), result: ApiKeyGrantSchema },
  'api.revokeKey': { params: z.object({ botId: Id }), result: ApiStatusSchema },
  'api.set': { params: z.object({ mcp: z.boolean().optional(), tailscale: z.boolean().optional() }), result: ApiStatusSchema },
  /* Password Managers (1Password / Bitwarden) */
  'vault.managers': { params: Empty, result: z.object({ managers: z.array(PasswordManagerStateSchema) }) },
  'vault.managers.connect': { params: z.object({ id: PasswordManagerId, token: z.string().trim().min(1).max(4096) }), result: PasswordManagerStateSchema },
  'vault.managers.disconnect': { params: z.object({ id: PasswordManagerId }), result: z.object({ ok: z.literal(true) }) },
} as const;

export type MethodName = keyof typeof Methods;
export type MethodParams<M extends MethodName> = z.input<(typeof Methods)[M]['params']>;
export type MethodResult<M extends MethodName> = z.output<(typeof Methods)[M]['result']>;

/* =====================================================================
 * Events: name -> payload
 * ===================================================================== */
export const Events = {
  'bot.updated': BotSchema,
  'bot.deleted': z.object({ id: Id }),
  /** a custom character was saved or renamed (the library's, `characters.*`) */
  'character.updated': CharacterSchema,
  'character.removed': z.object({ id: Id }),
  'thread.updated': ThreadSchema,
  'thread.deleted': z.object({ id: Id }),
  'message.created': MessageSchema,
  /**
   * The message events below carry `rev`, the message's `Message.rev` once the change is made: a client holding that
   * revision or a later one (a `threads.history` page read after it) has it already and skips it.
   */
  /** append text to the part at `partIndex` (text/thought) - creates the part if missing */
  'message.delta': z.object({ threadId: Id, messageId: Id, partIndex: z.number(), partType: z.enum(['text', 'thought']), delta: z.string(), rev: MessageRev }),
  /** replace/insert a whole part (tool_call updates, images, files, plan, question) */
  'message.part': z.object({ threadId: Id, messageId: Id, partIndex: z.number(), part: PartSchema, rev: MessageRev }),
  /** a message's reactions changed (the whole list) */
  'message.reactions': z.object({ threadId: Id, messageId: Id, reactions: z.array(ReactionSchema), rev: MessageRev }),
  /**
   * `nothingNew`: a routine's run whose reply had nothing to say (chat-core `isNothingNewRun`: "✓", "No new items"): the
   * chat folds it away, so it neither marks the thread unread nor becomes its preview, and no notice went out for it
   */
  'message.completed': z.object({ threadId: Id, messageId: Id, status: z.enum(['complete', 'cancelled', 'error']), stopReason: z.string().optional(), error: z.string().optional(), rev: MessageRev, nothingNew: z.boolean().optional(), followUps: z.array(z.string()).optional() }),
  'message.deleted': z.object({ threadId: Id, messageId: Id }),
  'permission.requested': PermissionRequestSchema,
  'permission.resolved': z.object({ id: Id, optionId: z.string(), by: z.string().optional() }),
  'question.asked': z.object({ threadId: Id, messageId: Id, questionId: Id, question: z.string(), options: z.array(z.string()), form: QuestionFormSchema.optional() }),
  'computer.status': ComputerStatusSchema,
  'computer.frame': ComputerFrameSchema,
  /** a live picture, to a device watching (`computer.watch`) only */
  'computer.live': LiveFrameSchema,
  /** a live video frame, to a device watching with `video` only */
  'computer.liveVideo': LiveVideoSchema,
  /** why a watching device gets no pictures right now (`blocked: null` once they flow again): the screen is locked */
  'computer.liveState': z.object({ blocked: z.enum(['locked']).nullable() }),
  /** `point` is where the action landed, normalised 0..1 in the image of `target` (or the whole screen when absent) */
  'computer.action': z.object({
    threadId: Id.optional(), action: ComputerActionSchema, ts: Timestamp, ok: z.boolean(), summary: z.string().optional(),
    point: z.object({ x: z.number(), y: z.number() }).optional(),
    target: z.object({ pid: z.number().int(), windowId: z.number().int() }).optional(),
  }),
  'provider.updated': ProviderSchema,
  'providers.updated': z.array(ProviderSchema),
  /** the agents' plan limits moved (read again, or heard from a session): every agent's, as `providers.limits` answers */
  'providers.limits': z.array(ProviderLimitsSchema),
  /** a device login moved (`providers.deviceLogin.*`): its link and code came, it finished or failed */
  'provider.login': DeviceLoginSchema,
  'skill.updated': SkillSchema,
  'skill.deleted': z.object({ botId: Id, name: z.string() }),
  'teach.updated': TeachSessionSchema,
  'routine.updated': RoutineSchema,
  'routine.deleted': z.object({ id: Id }),
  'group.updated': GroupSchema,
  'group.removed': z.object({ id: Id }),
  /** a message posted to a group's room */
  'group.message': GroupMessageSchema,
  'group.messageDeleted': z.object({ groupId: Id, chatId: Id.optional(), messageId: Id }),
  'channel.updated': ChannelSchema,
  'messenger.updated': MessengerSchema,
  'messenger.removed': z.object({ id: z.string() }),
  'channel.removed': z.object({ id: z.string() }),
  /** the key, a connection or a pending sign-in changed (refetch `apps.connections`) */
  'apps.updated': AppsStatusSchema,
  /** a custom connector was added, changed, reached or removed: all of them */
  'connectors.updated': z.object({ connectors: z.array(ConnectorSchema) }),
  'device.updated': DeviceSchema,
  'device.deleted': z.object({ id: Id }),
  'pairing.updated': PairingInfoSchema.nullable(),
  'connect.status': ConnectStatusSchema,
  'file.created': FileAttachmentSchema.extend({ botId: Id.optional() }),
  /** LABIB: a page was put in Pages or taken out (`inPages`) */
  'file.updated': FileAttachmentSchema,
  /** the Library's folders or which file is in which changed (read `files.folders` again) */
  'library.folders': z.object({}),
  'settings.updated': SettingsSchema,
  'system.updated': SystemInfoSchema,
  /** a speech model's download moved, finished or failed; a transcription or reading started or ended */
  'voice.status': VoiceStatusSchema,
  /** LABIB: the spoken-replies allowance moved (a reading was counted, an hour was bought, the account changed) */
  'voice.allowance': VoiceAllowanceSchema,
  /**
   * LABIB: the next piece of a streamed reading (`voice.speak`'s `stream`), to the connection that asked only:
   * base64 of 16-bit little-endian mono PCM at `sampleRate`, `seq` from 0.
   */
  'voice.speak.audio': z.object({ stream: z.string(), seq: z.number().int().nonnegative(), audio: z.string(), sampleRate: z.number().int().positive() }),
  /**
   * LABIB: what happens in a live call (`voice.live.start`), to the connection that started it only. `audio`: the next
   * piece of the voice (base64 of 16-bit little-endian mono PCM at `sampleRate`); `interrupted`: the person talked over
   * it, so what still waits to play is dropped; the transcripts are the words so far of the turn being said;
   * `toolStart`/`toolDone`: the bot's agent is doing real work (its cards land in the thread); `ended`: the call is over.
   */
  'voice.live.event': z.discriminatedUnion('type', [
    z.object({ sessionId: z.string(), type: z.literal('audio'), seq: z.number().int().nonnegative(), audio: z.string(), sampleRate: z.number().int().positive() }),
    z.object({ sessionId: z.string(), type: z.literal('inputTranscript'), text: z.string(), final: z.boolean().optional() }),
    z.object({ sessionId: z.string(), type: z.literal('outputTranscript'), text: z.string(), final: z.boolean().optional() }),
    z.object({ sessionId: z.string(), type: z.literal('interrupted') }),
    z.object({ sessionId: z.string(), type: z.literal('turnComplete') }),
    z.object({ sessionId: z.string(), type: z.literal('toolStart'), id: z.string(), task: z.string(), messageId: Id.optional() }),
    z.object({ sessionId: z.string(), type: z.literal('toolDone'), id: z.string(), ok: z.boolean(), messageId: Id.optional(), cards: z.number().int().nonnegative().optional() }),
    z.object({ sessionId: z.string(), type: z.literal('ended'), why: z.enum(['stopped', 'allowance', 'signed_out', 'unreachable', 'off', 'failed']), message: z.string().optional(), allowance: VoiceAllowanceSchema.optional() }),
  ]),
  /** `kind`: what it is about when the apps also show that themselves (the desktop's own toast for a question or an approval) */
  'notification': z.object({ id: Id, title: z.string(), body: z.string(), threadId: Id.optional(), groupId: Id.optional(), workflowId: Id.optional(), workflowStep: Id.optional(), level: z.enum(['info', 'success', 'warning', 'error']).default('info'), kind: z.enum(['question', 'approval']).optional(), ts: Timestamp }),
  // LABIB: a bot's pages in the Labib browser changed (opened, closed, title, address, loading, busy, docked) or a site
  // was allowed or removed: the Browser tab reads `web.tabs` again (at most one every 150 ms per bot)
  'web.tabs.changed': z.object({ botId: Id }),
  /** LABIB: the workspaces on this computer changed (made, renamed, marked, muted, archived, restored, deleted) */
  'workspaces.updated': z.object({ items: z.array(WorkspaceSchema) }),
  // LABIB: an agent's accounts changed (added, removed, renamed, signed in, pooled, their bots or a skip): read `accounts.list` again
  'accounts.updated': z.object({ providerId: Id }),
  // LABIB: My tasks changed (added, edited, ticked off, kept, dismissed, removed): read `tasks.list` again. Carries no
  // task, so a team member's window never hears another member's private one
  'tasks.changed': z.object({ at: Timestamp }),
  // LABIB: a bot's outward action started its countdown (`outward.pending`), and how it ended (`outward.settled`):
  // it ran (`done`/`failed`), the person pressed Undo, or its turn was stopped first
  'outward.pending': OutwardHoldSchema,
  'outward.settled': z.object({ id: Id, threadId: Id, botId: Id, kind: OutwardKindSchema, outcome: z.enum(['done', 'failed', 'undone', 'stopped']), by: z.string().optional() }),
  // LABIB: Notes changed (made, edited, removed): read `notes.list` again, and the open note when `id` is it. Carries no
  // words, so a team member's window never hears another member's private note
  'notes.changed': z.object({ at: Timestamp, id: Id.optional() }),
  // LABIB: an agent's reference files changed (one added, pinned, removed, or its reading finished)
  'knowledge.changed': z.object({ at: Timestamp, botId: Id }),
  /* AppuBot Cloud: the Mac's account view changed, a cloud notice came (cloud.ts) */
  ...CloudGatewayEvents,
  /* Encrypted all-in-one backups status event */
  ...BackupEvents,
  ...OneLabibEvents, // LABIB
  ...LabibBridgeEvents, // LABIB: Labib in Chrome (labib/packages/bridge)
  /* Persistent Dashboard events */
  ...DashboardEvents,
  // LABIB: Meetings (meetings.ts)
  ...MeetingEvents,
  /* Visual Workflows & AI Builder events */
  ...WorkflowEvents,
  ...WorkflowChatEvents,
} as const;

export type EventName = keyof typeof Events;
export type EventPayload<E extends EventName> = z.output<(typeof Events)[E]>;

/* =====================================================================
 * HTTP (REST) endpoints served by the gateway alongside the WebSocket
 *   POST /api/pair           { code, device }           -> { token, deviceId, role }
 *   GET  /api/health                                     -> { ok, version, hostName }
 *   POST /api/files          multipart (token header)    -> FileAttachment
 *   GET  /files/:id?token=   -> file bytes (also Authorization: Bearer)
 *   GET  /ws?token=          -> WebSocket (token may also come in the connect frame)
 *   GET  /secure             -> WebSocket carrying the end-to-end channel (connect.ts); everything above, inside it
 * From the local network only /api/health and /secure answer: the rest goes through /secure, so no token or pairing
 * code crosses the Wi-Fi in the clear (this computer, Tailscale and AppuBot Connect are reached as before).
 * ===================================================================== */
export const PairRequestSchema = z.object({ code: z.string().length(6), device: DeviceIdentitySchema });
/**
 * The most devices one computer keeps paired (on a team's AppuBot computer, per person): a new one past it is refused
 * at `/api/pair` (409) until one is removed; a device paired before (the same `device.id`) pairs again in its own place.
 */
export const PAIRED_DEVICES_MAX = 3;
/** The most computers one phone keeps paired: pairing another asks to remove one first (the phone's own rule). */
export const PAIRED_COMPUTERS_MAX = 3;
export const PairResponseSchema = z.object({ token: z.string(), deviceId: Id, role: z.enum(['owner', 'full', 'limited']), hostName: z.string(), serverVersion: z.string() });
export type PairRequest = z.infer<typeof PairRequestSchema>;
export type PairResponse = z.infer<typeof PairResponseSchema>;

export const PAIR_URL_SCHEME = 'labib://pair';
export interface PairUrlInfo {
  hosts: string[];
  port: number;
  code: string;
  hostName: string;
  /**
   * The Mac's X25519 public key, base64url (`k`): the phone pins it for the end-to-end channel, on the same Wi-Fi and
   * through AppuBot Connect alike. Every QR from a Mac that has it carries it.
   */
  connectKey?: string;
  /** AppuBot Connect room (`r`), only while Connect is on, and only with the key */
  connectId?: string;
}
// LABIB: the doc says what the link holds, as built (labib://, `h` always, `r` only beside `k`, no token)
/**
 * The pairing link the QR holds: `labib://pair?h=<addresses, comma-separated>&p=<port>&c=<pairing code>&n=<computer's
 * name>[&r=<Connect room>][&k=<public key>]`. `h` is always written (empty for a computer reached only through
 * Connect); `r` only when `k` is there too. No token or secret: `c` is the six-digit pairing code the computer shows,
 * which expires (30 s to an hour) and allows a few tries; `k` is the computer's X25519 public key (base64url), which the
 * phone pins. Anyone who sees the link while the code lasts can pair, so it is shown only on the computer's screen.
 */
export function buildPairUrl(info: PairUrlInfo): string {
  const q = new URLSearchParams({ h: info.hosts.join(','), p: String(info.port), c: info.code, n: info.hostName });
  if (info.connectId && info.connectKey) q.set('r', info.connectId);
  if (info.connectKey) q.set('k', info.connectKey);
  return `${PAIR_URL_SCHEME}?${q.toString()}`;
}
export function parsePairUrl(url: string): PairUrlInfo | null {
  if (!url.startsWith(PAIR_URL_SCHEME)) return null;
  const q = new URL(url.replace('labib://', 'https://x/')).searchParams;
  const hosts = (q.get('h') ?? '').split(',').filter(Boolean);
  const port = Number(q.get('p'));
  const code = q.get('c') ?? '';
  const room = q.get('r') ?? '';
  const key = q.get('k') ?? '';
  const keyOk = /^[A-Za-z0-9_-]{43}$/.test(key);
  const connect = keyOk ? { connectKey: key, ...(/^[a-z2-7]{26}$/.test(room) ? { connectId: room } : {}) } : {};
  if ((!hosts.length && !('connectId' in connect)) || !Number.isFinite(port) || code.length !== 6) return null;
  return { hosts, port, code, hostName: q.get('n') ?? 'Labib', ...connect };
}

/** A thread as paired devices get it in lists, the hello and events: without its slash commands (`threads.commands`). */
export function leanThread<T extends { commands?: unknown }>(t: T): T {
  if (!t.commands || (Array.isArray(t.commands) && !t.commands.length)) return t;
  const { commands: _c, ...rest } = t;
  return rest as T;
}
