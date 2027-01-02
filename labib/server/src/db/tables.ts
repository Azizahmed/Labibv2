import type { RequestDevice, RequestKind } from '@labib/bridge';
import type { CloudBackup, CloudInterval, CloudNotice, CloudPlanId, CloudRegion, CloudRepair, CloudShape } from '@appubot/protocol';

/**
 * The tables, and nothing else (docs/PLAN.md, 5.2): accounts and their sessions, paired devices, teams and invites,
 * subscriptions (and the payments and webhook events that move them), cloud computers with their states, and the access
 * log. NO chats, NO memory: those live on the computer. The same definitions give the SQL (`db/pg.ts`) and the in-memory
 * repository (`db/memory.ts`), so the two cannot drift.
 */
export type ColType = 'text' | 'int' | 'bigint' | 'bool' | 'json';
export interface Col { type: ColType; nullable?: boolean }
export interface TableDef<T> {
  name: string;
  /** every key of the row (the TS key; the column is its snake_case) */
  cols: { [K in keyof T & string]-?: Col };
  unique?: string[][];
  index?: string[][];
}
const t = (nullable = false): Col => ({ type: 'text', nullable });
const n = (nullable = false): Col => ({ type: 'bigint', nullable });
const i = (nullable = false): Col => ({ type: 'int', nullable });
const b = (nullable = false): Col => ({ type: 'bool', nullable });
const j = (nullable = false): Col => ({ type: 'json', nullable });

export interface AccountRow {
  id: string; email: string; phone: string | null; name: string | null; createdAt: number; emailVerified: boolean;
  /** the owner's IANA time zone, from the apps' `x-appubot-time-zone` header */
  timeZone: string | null; locale: string | null;
  /** the operator suspended this account (abuse review) */
  suspended: boolean; deletedAt: number | null;
}
export const accounts: TableDef<AccountRow> = {
  name: 'accounts',
  cols: { id: t(), email: t(), phone: t(true), name: t(true), createdAt: n(), emailVerified: b(), timeZone: t(true), locale: t(true), suspended: b(), deletedAt: n(true) },
  unique: [['email'], ['phone']],
};

export interface SessionRow {
  /** sha256 of the token: the token itself is never stored */
  id: string; accountId: string; deviceName: string; devicePlatform: string; createdAt: number; expiresAt: number; revokedAt: number | null; lastSeenAt: number;
}
export const sessions: TableDef<SessionRow> = {
  name: 'sessions',
  cols: { id: t(), accountId: t(), deviceName: t(), devicePlatform: t(), createdAt: n(), expiresAt: n(), revokedAt: n(true), lastSeenAt: n() },
  index: [['accountId']],
};

export interface OtpRow {
  id: string; identifier: string; channel: 'email' | 'sms'; codeHash: string; createdAt: number; expiresAt: number; attempts: number; consumedAt: number | null;
}
export const otps: TableDef<OtpRow> = {
  name: 'otp_challenges',
  cols: { id: t(), identifier: t(), channel: t(), codeHash: t(), createdAt: n(), expiresAt: n(), attempts: i(), consumedAt: n(true) },
  index: [['identifier']],
};

export interface GrantRow {
  /** sha256 of the one-time code handed to the app through the deep link */
  id: string; accountId: string; challenge: string; state: string; redirect: string; createdAt: number; expiresAt: number; usedAt: number | null;
}
export const grants: TableDef<GrantRow> = {
  name: 'auth_grants',
  cols: { id: t(), accountId: t(), challenge: t(), state: t(), redirect: t(), createdAt: n(), expiresAt: n(), usedAt: n(true) },
};

/** A browser asking the person's Labib apps to let it in (services/appRequests.ts); rows go after a day. */
export interface AppRequestRow {
  /** sha256 of the id the browser holds */
  id: string;
  /** what the account's apps call it by: knowing it doesn't let anyone poll or redeem */
  handle: string;
  kind: RequestKind;
  /** a keyed hash of the address asked for: only the limits read it */
  subject: string;
  /** null: no account has that address (the row is there all the same) */
  accountId: string | null;
  challenge: string; publicKey: string; device: RequestDevice;
  status: 'waiting' | 'approved' | 'refused' | 'cancelled';
  /** a computer's pairing, sealed for the browser's key: this server can't open it */
  sealed: string | null;
  createdAt: number; expiresAt: number; answeredAt: number | null; usedAt: number | null;
}
export const appRequests: TableDef<AppRequestRow> = {
  name: 'app_requests',
  cols: { id: t(), handle: t(), kind: t(), subject: t(), accountId: t(true), challenge: t(), publicKey: t(), device: j(), status: t(), sealed: t(true), createdAt: n(), expiresAt: n(), answeredAt: n(true), usedAt: n(true) },
  unique: [['handle']],
  index: [['subject', 'createdAt'], ['accountId', 'status']],
};

export interface TeamRow { id: string; name: string; logins: 'own' | 'shared'; createdAt: number; deletedAt: number | null }
export const teams: TableDef<TeamRow> = {
  name: 'teams',
  cols: { id: t(), name: t(), logins: t(), createdAt: n(), deletedAt: n(true) },
};

export interface TeamMemberRow { id: string; teamId: string; accountId: string; role: 'admin' | 'member'; since: number }
export const teamMembers: TableDef<TeamMemberRow> = {
  name: 'team_members',
  cols: { id: t(), teamId: t(), accountId: t(), role: t(), since: n() },
  unique: [['teamId', 'accountId']],
  index: [['accountId']],
};

export interface TeamInviteRow {
  id: string; teamId: string; email: string; role: 'admin' | 'member'; tokenHash: string; invitedBy: string; since: number; expiresAt: number;
  status: 'open' | 'accepted' | 'revoked' | 'declined';
  /** whether its last email went out; null: an invite from before this was kept */
  mail?: 'sent' | 'failed' | null;
}
export const teamInvites: TableDef<TeamInviteRow> = {
  name: 'team_invites',
  cols: { id: t(), teamId: t(), email: t(), role: t(), tokenHash: t(), invitedBy: t(), since: n(), expiresAt: n(), status: t(), mail: t(true) },
  index: [['teamId'], ['email']],
};

export interface ScheduledChange { plan: CloudPlanId; interval: CloudInterval; at: number; seats?: number }
/** a plan the owner gave for nothing from the admin website: who gave it, when, and its last moment (null: until it is ended by hand) */
export interface FreePlan { by: string; at: number; until: number | null }
export interface SubscriptionRow {
  id: string; ownerKind: 'account' | 'team'; ownerId: string; plan: CloudPlanId; interval: CloudInterval;
  status: 'pending' | 'active' | 'past_due' | 'on_hold' | 'paused' | 'cancelled' | 'failed' | 'expired';
  periodStart: number; periodEnd: number; seats: number | null; cancelAtPeriodEnd: boolean; scheduledChange: ScheduledChange | null;
  trialEndsAt: number | null; pastDueEndsAt: number | null;
  /** EdfaPay's token for charging the saved card again (assumption: see adapters/payment/edfapay.ts) */
  recurringToken: string | null;
  region: CloudRegion; endedAt: number | null; createdAt: number; updatedAt: number;
  /** given for nothing (`BillingService.giveFree`): never charged, its periods roll on by themselves; null: a plan that is paid for */
  free?: FreePlan | null;
}
export const subscriptions: TableDef<SubscriptionRow> = {
  name: 'subscriptions',
  cols: {
    id: t(), ownerKind: t(), ownerId: t(), plan: t(), interval: t(), status: t(), periodStart: n(), periodEnd: n(), seats: i(true), cancelAtPeriodEnd: b(),
    scheduledChange: j(true), trialEndsAt: n(true), pastDueEndsAt: n(true), recurringToken: t(true), region: t(), endedAt: n(true), createdAt: n(), updatedAt: n(),
    free: j(true),
  },
  unique: [['ownerKind', 'ownerId']],
  index: [['status', 'periodEnd']],
};

/**
 * The offer price a subscription holds (services/offer.ts), beside `subscriptions` for the reason `team_spaces` is
 * beside `teams`. `id` is the subscription's. `monthsLeft`: the billing months still to charge at `priceHalalas`
 * (null: no limit); the row goes when they are spent, or when the subscription leaves the offer's plan.
 */
export interface SubscriptionOfferRow { id: string; priceHalalas: number; monthsLeft: number | null; since: number }
export const subscriptionOffers: TableDef<SubscriptionOfferRow> = {
  name: 'subscription_offers',
  cols: { id: t(), priceHalalas: i(), monthsLeft: i(true), since: n() },
};

export interface PaymentMeta {
  plan?: CloudPlanId; interval?: CloudInterval; members?: number; teamName?: string; region?: CloudRegion;
  /**
   * A plan change paid now: what to apply when it is approved, also when that comes late. `period`: the end of the period
   * it was made in; `from`: what the plan was then; `newCycle`: a new paid period starts with it.
   */
  change?: { plan: CloudPlanId; interval: CloudInterval; seats?: number; period?: number; newCycle?: boolean; from?: { plan: CloudPlanId; interval: CloudInterval; seats: number | null } };
  /** a renewal: the period that had ended (its end), the plan it pays for, and the offer's months left after it (absent: the offer isn't touched, or ends with the plan) */
  renews?: { period: number; plan: CloudPlanId; interval: CloudInterval; seats?: number; monthsLeft?: number | null; /** another plan than before */ moved?: boolean };
  /**
   * The money is there and what it paid for is written on the subscription; or `lost`: why nothing could be done with it.
   * While the order is still `pending`, what follows (the computer, telling the operators) is yet to be done.
   */
  settled?: { at: number; lost?: string };
  /** when the gateway was last asked what became of it: a charge nobody answered, or a payment page nothing was heard of */
  askedAt?: number;
  /** a payment page: when its person came back from it with success (the first time) */
  returnedAt?: number;
  /** and when the gateway's list was last read after that and had no payment for it */
  heardAt?: number;
  /** a payment page the gateway lists as paid, and what it pays for isn't started yet: every round goes on with it */
  paidThere?: boolean;
  /** a payment of a page that nothing can be started for (its transaction): another amount, or given back. It isn't looked up again */
  passed?: string;
  /** a plan started without a saved card: its webhook, which has the card's token, hasn't come */
  noCard?: boolean;
  trial?: boolean;
  /** the discount code it was made with (`ops_records`, src/ops/codes.ts) */
  code?: string;
  /** charged (or, with `trial`, to be charged) at an offer's price: the price, and for a checkout the months it was promised for (0: no limit) */
  offer?: { priceHalalas: number; months?: number };
  returnTo?: string;
  /** a checkout started in the web version: the payment page's return goes to /app */
  web?: boolean;
  /** an order for spoken replies (`purpose: 'voice_hour'`): the seconds it buys */
  voiceSeconds?: number;
  /** an order for a pack of photos (`purpose: 'photo_pack'`): how many it buys */
  photos?: number;
  /** the one refund the gateway allows (`BillingService.refund`) */
  refund?: { id: string; amountHalalas: number; at: number };
  /**
   * A refund the gateway was asked for (written down before it is asked) and hasn't confirmed: it may have been made, so it
   * is never asked for again by itself. `askedAt`: when its list was last looked at; `refused`: it said no, nothing went back.
   */
  refunding?: { at: number; amountHalalas: number; askedAt?: number; refused?: true };
  /** nothing may be started for it, so all of it goes back (`giveBack`): its account is being deleted, or what `forTeam` says */
  leaving?: true;
  /** it goes back because of the team it was for: its payer isn't on it any more, or the team was deleted since the page was opened */
  forTeam?: 'left' | 'gone';
  /** all of it went back, and that ended the plan it paid for: when (the subscription's `endedAt`, written in one step with it) */
  ended?: number;
  /** a checkout whose card was taken off its team's plan: when (`forgetTeamCard`) */
  cardOff?: number;
  /** and why: its person took it off, or isn't on the team any more. Absent: an admin made them a member or suspended them */
  cardOffWhy?: 'own' | 'left';
  /** a team made as a workspace: its mark; a team restored from its archive: its id (the same team comes back) */
  mark?: { colour: number; pattern: number };
  teamId?: string;
  /**
   * What this payment paid for and didn't get: the computer it set up, or the resize a plan change or renewal asked for,
   * which the host refused or which never worked. Kept so it is refunded or done by hand (`refund`); nothing is undone by itself.
   * `handled`: an operator did it by hand, so it waits for nobody; what failed stays written.
   */
  notApplied?: { what: 'create' | 'resize'; computerId: string; at: number; why: 'refused' | 'failed'; shape?: CloudShape; handled?: { at: number; by: string } };
}
export interface PaymentRow {
  /** the order id we gave the provider (`ord_…`) */
  id: string; subscriptionId: string | null; ownerKind: 'account' | 'team' | null; ownerId: string | null; accountId: string;
  purpose: 'checkout' | 'renewal' | 'upgrade' | 'voice_hour' | 'photo_pack'; amount: number; currency: string; status: 'pending' | 'approved' | 'declined';
  providerTxnId: string | null; meta: PaymentMeta; createdAt: number; updatedAt: number;
  /** since when a refund of it is under way or owed, until it is known to be made (null, or absent: none is) */
  refundDue?: number | null;
}
export const payments: TableDef<PaymentRow> = {
  name: 'payments',
  cols: { id: t(), subscriptionId: t(true), ownerKind: t(true), ownerId: t(true), accountId: t(), purpose: t(), amount: n(), currency: t(), status: t(), providerTxnId: t(true), meta: j(), createdAt: n(), updatedAt: n(), refundDue: n(true) },
  index: [['accountId'], ['subscriptionId']],
};

/** a webhook delivery already seen (the idempotency key), so a retry changes nothing */
export interface PaymentEventRow { id: string; receivedAt: number }
export const paymentEvents: TableDef<PaymentEventRow> = { name: 'payment_events', cols: { id: t(), receivedAt: n() } };

export type ComputerState = 'provisioning' | 'running' | 'asleep' | 'waking' | 'stopped' | 'on-hold' | 'export-only' | 'suspended' | 'failed' | 'deleted';
export interface ComputerRow {
  id: string; ownerKind: 'account' | 'team'; ownerId: string;
  /** the sandbox's id at CranL */
  providerId: string | null;
  state: ComputerState; region: CloudRegion; shape: CloudShape; publicUrl: string | null; hostName: string; version: number | null;
  noticeSeq: number; lastHeartbeatAt: number | null;
  /** the computer's earliest routine, so the sweep wakes it in time (heartbeat `nextWakeAt`) */
  nextWakeAt: number | null;
  /** the last time a client or the computer said it was in use: the idle pause counts from it */
  lastActiveAt: number; progress: string | null; message: string | null; exportUntil: number | null;
  /** the computer's X25519 public key (base64url), from bootstrap */
  controlKey: string | null;
  repair: CloudRepair | null; resizing: boolean; suspended: boolean;
  createdAt: number; deletedAt: number | null;
  /** opened for copying while on hold or after the plan ended (nothing runs there); null: closed */
  openState?: 'starting' | 'ready' | null;
  /** it closes then, unless its owner asks again */
  openUntil?: number | null;
  /** the last reminder sent that it will be deleted (services/keptMail.ts); null: none yet */
  reminded?: number | null;
  /** the last heartbeat said an agent works there: a plan's end waits for it (`ComputerService.runStop`) */
  agentBusy?: boolean | null;
  /** the server the owner picked for it, by name (a free plan): it is made there or nowhere. Null: the one with the most room */
  wantHost?: string | null;
  /** the move under way (services/moves.ts) while the computer is down for it: nothing else touches its machine then */
  moving?: string | null;
  /** which backend token is its own (context.ts `backendTokenFor`): each move gives the next; null: the first */
  tokenGen?: number | null;
  /** the addresses it had on the hosts it was moved from: a device paired there knows it by them (`computer.movedFrom`) */
  movedFrom?: string[] | null;
}
export const computers: TableDef<ComputerRow> = {
  name: 'computers',
  cols: {
    id: t(), ownerKind: t(), ownerId: t(), providerId: t(true), state: t(), region: t(), shape: j(), publicUrl: t(true), hostName: t(), version: i(true), noticeSeq: i(),
    lastHeartbeatAt: n(true), nextWakeAt: n(true), lastActiveAt: n(), progress: t(true), message: t(true), exportUntil: n(true), controlKey: t(true), repair: j(true),
    resizing: b(), suspended: b(), createdAt: n(), deletedAt: n(true),
    openState: t(true), openUntil: n(true), reminded: i(true), agentBusy: b(true), wantHost: t(true), moving: t(true), tokenGen: i(true), movedFrom: j(true),
  },
  unique: [['ownerKind', 'ownerId']],
  index: [['state']],
};

/**
 * One computer's move from a host of ours to another (services/moves.ts). `step` is where it is; what each step needs to be
 * run again is in the row, so any process can take it up after a crash. The row stays afterwards: what was moved, by whom,
 * and until when the old copy is kept.
 */
export type MoveStep = 'queued' | 'reserving' | 'waiting' | 'closing' | 'saving' | 'copying' | 'filling' | 'checking' | 'switching' | 'opening' | 'retiring' | 'returning' | 'done' | 'failed' | 'cancelled' | /** going back to the old copy, and gone back */ 'backing' | 'undone';
export interface MoveRow {
  id: string; computerId: string;
  /** the computer's id while the move is under way (one at a time per computer), null after */
  live: string | null;
  fromHost: string; /** null: the one with the most room, picked when its turn comes */ toHost: string | null;
  fromProviderId: string; fromUrl: string; toProviderId: string | null; toUrl: string | null;
  step: MoveStep; /** its state before it was closed, to go back to */ was: ComputerState | null;
  askedBy: string; /** the same for every computer of one drain */ batch: string | null;
  /** why it failed or was refused: the console says `code` in the owner's language */
  error: { code: string; message: string } | null; /** the owner asked to stop it */ cancel: boolean;
  /** going back to the old copy although the new computer can't be stopped (its server is gone) */ force: boolean;
  /** the backend token's generation of the computer it makes, and of the one it leaves */
  gen: number; fromGen: number;
  archive: { backupId: string; sizeBytes: number; sha256: string; contentBytes: number | null } | null; fromArch: string | null;
  /** a hash of the devices paired with it, to compare after */
  print: string | null;
  /** when the new computer first called this server with its own token */
  seenAt: number | null;
  tries: number; /** a server or the computer hasn't answered since then */ quietAt: number | null; createdAt: number; /** when this step began */ stepAt: number; startedAt: number | null; /** when it was closed, and when it was back */ closedAt: number | null; backAt: number | null; finishedAt: number | null;
  /** the copy on the old host: kept until then; `deleted`: gone; `lost`: its host couldn't be reached to delete it */
  copy: 'kept' | 'deleted' | 'lost' | null; keepUntil: number | null;
  /** which of the two is the copy left behind (the new one, once somebody went back to the old copy) */
  leftId: string | null;
  /** its server is lost: brought back from this copy in the store off the servers (services/offsite.ts); null or unset: a move */
  fromCopy?: OffsiteCopy | null;
}
export const moves: TableDef<MoveRow> = {
  name: 'computer_moves',
  cols: {
    id: t(), computerId: t(), live: t(true), fromHost: t(), toHost: t(true), fromProviderId: t(), fromUrl: t(), toProviderId: t(true), toUrl: t(true), step: t(), was: t(true), askedBy: t(), batch: t(true),
    error: j(true), cancel: b(), force: b(), gen: i(), fromGen: i(), archive: j(true), fromArch: t(true), print: t(true), seenAt: n(true), tries: i(), quietAt: n(true), createdAt: n(), stepAt: n(), startedAt: n(true), closedAt: n(true),
    backAt: n(true), finishedAt: n(true), copy: t(true), keepUntil: n(true), leftId: t(true), fromCopy: j(true),
  },
  unique: [['live']],
  index: [['computerId'], ['batch']],
};

/** a nightly copy in the store off the servers (services/offsite.ts), as it was sent; `store`: which store and bucket */
export interface OffsiteCopy { store: string; object: string; backupId: string; /** when the nightly copy was made, and when it was in the store */ backupAt: number; doneAt: number; sizeBytes: number; storedBytes: number; sha256: string; arch: string | null }
/** the one on its way there */
export interface OffsiteNext {
  step: 'opening' | 'sending' | 'checking'; store: string; object: string; uploadId: string | null; /** the key of the work on its server */ work: string;
  providerId: string; backupId: string; backupAt: number; sizeBytes: number; arch: string | null; sent: { etags: string[]; storedBytes: number; sizeBytes: number; sha256: string } | null;
  tries: number; /** how often a server or the store didn't answer */ troubles: number; startedAt: number; stepAt: number;
}
export interface OffsiteTrash { store: string; object: string; uploadId: string | null; at: number }
/**
 * A computer's copy off its server: one row per computer, with the key it is encrypted with (sealed under SERVER_SECRET;
 * null: destroyed, the computer was deleted). A table of its own, so the version of this server before it isn't touched by it.
 */
export interface OffsiteRow {
  id: string; key: string | null; copy: OffsiteCopy | null; next: OffsiteNext | null; /** the server `next` keeps busy */ live: string | null;
  /** what is to be deleted from the store, and how many */ trash: OffsiteTrash[]; trashed: number;
  /** what went wrong last, since the last good copy */ error: string | null; failedAt: number | null; fails: number;
  forgottenAt: number | null; /** the machine it was then: another one may use the row again */ forgottenId: string | null; createdAt: number; updatedAt: number;
}
export const offsiteCopies: TableDef<OffsiteRow> = {
  name: 'offsite_copies',
  cols: { id: t(), key: t(true), copy: j(true), next: j(true), live: t(true), trash: j(), trashed: i(), error: t(true), failedAt: n(true), fails: i(), forgottenAt: n(true), forgottenId: t(true), createdAt: n(), updatedAt: n() },
  index: [['live']],
};

export interface NoticeRow { id: string; computerId: string; seq: number; at: number; bot: string; kind: CloudNotice['kind']; threadId: string | null }
export const notices: TableDef<NoticeRow> = {
  name: 'computer_notices',
  cols: { id: t(), computerId: t(), seq: i(), at: n(), bot: t(), kind: t(), threadId: t(true) },
  index: [['computerId']],
};

export interface PairingRow {
  id: string; computerId: string; accountId: string; deviceId: string; name: string; platform: string; role: 'owner' | 'full';
  /** a team's computer: the person it was paired for (so removing them revokes it) */
  memberId: string | null; pairedAt: number; lastSeenAt: number;
}
export const pairings: TableDef<PairingRow> = {
  name: 'pairings',
  cols: { id: t(), computerId: t(), accountId: t(), deviceId: t(), name: t(), platform: t(), role: t(), memberId: t(true), pairedAt: n(), lastSeenAt: n() },
  unique: [['computerId', 'deviceId']],
  index: [['computerId']],
};

export interface AccessLogRow { id: string; computerId: string; at: number; action: string; actor: 'system' | 'user' | 'support'; reason: string | null }
export const accessLog: TableDef<AccessLogRow> = {
  name: 'access_log',
  cols: { id: t(), computerId: t(), at: n(), action: t(), actor: t(), reason: t(true) },
  index: [['computerId', 'at']],
};

export interface JobRow {
  id: string; key: string | null; kind: string; payload: Record<string, unknown>; runAt: number; attempts: number;
  status: 'queued' | 'running' | 'done' | 'failed'; lastError: string | null; createdAt: number; lockedUntil: number | null;
}
export const jobs: TableDef<JobRow> = {
  name: 'jobs',
  cols: { id: t(), key: t(true), kind: t(), payload: j(), runAt: n(), attempts: i(), status: t(), lastError: t(true), createdAt: n(), lockedUntil: n(true) },
  unique: [['key']],
  index: [['status', 'runAt']],
};

/**
 * Which cloud computer a relay room belongs to (docs/PLAN.md, 5.4): written when the computer asks for a relay pass
 * (`POST /v1/connect/ticket` with its backend token, the only time this server sees the room's key), read when the relay
 * asks to wake the computer because a phone joined an empty room. `id` is the room.
 */
export interface RelayRoomRow { id: string; computerId: string; accountId: string; updatedAt: number }
export const relayRooms: TableDef<RelayRoomRow> = {
  name: 'relay_rooms',
  cols: { id: t(), computerId: t(), accountId: t(), updatedAt: n() },
  index: [['computerId']],
};

/**
 * A team as a workspace (protocol cloud.ts "team workspaces"): the mark it was made with, and its archive. A table of its
 * own beside `teams`, because tables are made with CREATE TABLE IF NOT EXISTS: a column added to `teams` would never
 * reach a database made before it. `id` is the team's id. Archived by its owner: the plan ends, the computer stops and is
 * kept until `purgeAt` (six months), when the team is purged.
 */
export interface TeamSpaceRow { id: string; mark: { colour: number; pattern: number } | null; archivedAt: number | null; purgeAt: number | null; archivedBy: string | null }
export const teamSpaces: TableDef<TeamSpaceRow> = {
  name: 'team_spaces',
  cols: { id: t(), mark: j(true), archivedAt: n(true), purgeAt: n(true), archivedBy: t(true) },
};

/**
 * What the admins set for one member of a team (the members panel), beside `team_members` for the reason `team_spaces`
 * is beside `teams`. `id` is the member row's (`<teamId>:<accountId>`); it goes when the member does. Suspended: still
 * on the team and in their seat, off its computer. `lastActiveAt`: their devices' last use of the team's computer as it
 * was when they were suspended (the pairings that say it go then). What a member may use comes later, as columns of a
 * table beside this one.
 */
export interface TeamMemberStateRow { id: string; teamId: string; accountId: string; suspendedAt: number | null; suspendedBy: string | null; lastActiveAt: number | null }
export const teamMemberStates: TableDef<TeamMemberStateRow> = {
  name: 'team_member_states',
  cols: { id: t(), teamId: t(), accountId: t(), suspendedAt: n(true), suspendedBy: t(true), lastActiveAt: n(true) },
  index: [['teamId'], ['accountId']],
};

/** a team's join code (`XXXX-XXXX`, an alphabet without look-alikes): one active per team, for JOIN_CODE_TTL_DAYS */
export interface JoinCodeRow { id: string; teamId: string; code: string; createdBy: string; since: number; expiresAt: number; status: 'active' | 'replaced' }
export const joinCodes: TableDef<JoinCodeRow> = {
  name: 'team_join_codes',
  cols: { id: t(), teamId: t(), code: t(), createdBy: t(), since: n(), expiresAt: n(), status: t() },
  unique: [['code']],
  index: [['teamId']],
};

/** someone asked to join a team by its code: the owner or an admin accepts or declines; unanswered, it lapses */
export interface JoinRequestRow {
  id: string; teamId: string; accountId: string; codeId: string; at: number; expiresAt: number;
  status: 'pending' | 'accepted' | 'declined'; answeredBy: string | null; answeredAt: number | null;
}
export const joinRequests: TableDef<JoinRequestRow> = {
  name: 'team_join_requests',
  cols: { id: t(), teamId: t(), accountId: t(), codeId: t(), at: n(), expiresAt: n(), status: t(), answeredBy: t(true), answeredAt: n(true) },
  index: [['teamId'], ['accountId']],
};

/** a way into an account other than its email's code: `google:<sub>` (Google's account id); one account may have several */
export interface IdentityRow { id: string; accountId: string; provider: 'google'; subject: string; email: string; createdAt: number }
export const identities: TableDef<IdentityRow> = {
  name: 'account_identities',
  cols: { id: t(), accountId: t(), provider: t(), subject: t(), email: t(), createdAt: n() },
  index: [['accountId']],
};
/** an account's password, hashed (services/passwords.ts); the row's id is the account's */
export interface PasswordRow { id: string; hash: string; updatedAt: number }
export const passwords: TableDef<PasswordRow> = {
  name: 'account_passwords',
  cols: { id: t(), hash: t(), updatedAt: n() },
};

/**
 * The operator panel (src/panel). Who may sign in is PANEL_OPERATORS in the environment, never a row here: this table
 * holds only an operator's second step (the TOTP secret, sealed under SERVER_SECRET) and the last code step used.
 */
export interface PanelOperatorRow { id: string; email: string; secret: string; lastStep: number; enrolledAt: number }
export const panelOperators: TableDef<PanelOperatorRow> = {
  name: 'panel_operators',
  cols: { id: t(), email: t(), secret: t(), lastStep: n(), enrolledAt: n() },
  unique: [['email']],
};
/** a panel session, made after the second step; `id` is the sha256 of its token, `webSessionId` the account session it rides on */
export interface PanelSessionRow { id: string; email: string; accountId: string; webSessionId: string; createdAt: number; expiresAt: number; lastSeenAt: number; revokedAt: number | null }
export const panelSessions: TableDef<PanelSessionRow> = {
  name: 'panel_sessions',
  cols: { id: t(), email: t(), accountId: t(), webSessionId: t(), createdAt: n(), expiresAt: n(), lastSeenAt: n(), revokedAt: n(true) },
  index: [['accountId']],
};
/** everything an operator did in the panel (and the enrolment command): who, what, to whom, from where. Rows are only ever added. */
export interface PanelAuditRow {
  id: string; at: number;
  /** the operator's email, or `cli` for the commands run on the server */
  operator: string; action: string; targetKind: 'account' | 'team' | 'operator' | 'computer' | 'record' | 'payment' | null; targetId: string | null;
  detail: Record<string, unknown> | null; ip: string | null;
}
export const panelAudit: TableDef<PanelAuditRow> = {
  name: 'panel_audit',
  cols: { id: t(), at: n(), operator: t(), action: t(), targetKind: t(true), targetId: t(true), detail: j(true), ip: t(true) },
  index: [['at'], ['targetId']],
};

export type { CloudBackup };
/**
 * Spoken replies: what an account has had read aloud, in milliseconds, by what paid for it. One row per account (its
 * id), changed only through `Repo.voiceCharge` (atomic). `planWindowStart`: the plan month `planUsedMs` counts in.
 * A team has a row too (its id): only the plan's month, for what the team's computer read aloud (services/voice.ts).
 */
export interface VoiceUsageRow { id: string; freeUsedMs: number; planUsedMs: number; planWindowStart: number | null; boughtUsedMs: number; updatedAt: number }
export const voiceUsage: TableDef<VoiceUsageRow> = { name: 'voice_usage', cols: { id: t(), freeUsedMs: n(), planUsedMs: n(), planWindowStart: n(true), boughtUsedMs: n(), updatedAt: n() } };

/** Spoken replies bought on top: one row per paid order (its id is the order's, so a webhook delivered twice adds once) */
export interface VoicePurchaseRow { id: string; accountId: string; seconds: number; amount: number; currency: string; paidAt: number }
export const voicePurchases: TableDef<VoicePurchaseRow> = { name: 'voice_purchases', cols: { id: t(), accountId: t(), seconds: n(), amount: n(), currency: t(), paidAt: n() }, index: [['accountId']] };

/**
 * Included photos: how many an account has had made, by what paid for them. One row per account (its id), changed only
 * through `Repo.changePhotoUsage` (atomic); `planWindowStart` is the plan month `planUsed` counts in. A team has a row
 * too (its id): only the plan's month, for the team's computer (services/photos.ts).
 */
export interface PhotoUsageRow { id: string; freeUsed: number; planUsed: number; planWindowStart: number | null; boughtUsed: number; updatedAt: number }
export const photoUsage: TableDef<PhotoUsageRow> = { name: 'photo_usage', cols: { id: t(), freeUsed: n(), planUsed: n(), planWindowStart: n(true), boughtUsed: n(), updatedAt: n() } };

/** Packs of photos bought on top: one row per paid order (its id is the order's, so a webhook delivered twice adds once) */
export interface PhotoPurchaseRow { id: string; accountId: string; photos: number; amount: number; currency: string; paidAt: number }
export const photoPurchases: TableDef<PhotoPurchaseRow> = { name: 'photo_purchases', cols: { id: t(), accountId: t(), photos: n(), amount: n(), currency: t(), paidAt: n() }, index: [['accountId']] };

/**
 * Compute hosts (VPS servers running labib-hostd), persisted in Postgres so operators can add, drain or remove
 * servers directly from the website's technical console without restarting CranL. Bootstrapped from COMPUTE_HOSTS.
 */
export interface ComputeHostRow {
  /** host name like 'host1', 'host2' (a-z0-9-, 1..30) */
  id: string;
  url: string;
  /** HOSTD_TOKEN sealed under SERVER_SECRET (panel/totp.ts sealSecret); never returned to browsers */
  token: string;
  state: 'active' | 'draining' | 'removed';
  region: string;
  provider: string;
  computerDomain: string;
  createdAt: number;
  createdBy: string;
}
export const computeHosts: TableDef<ComputeHostRow> = {
  name: 'compute_hosts',
  cols: { id: t(), url: t(), token: t(), state: t(), region: t(), provider: t(), computerDomain: t(), createdAt: n(), createdBy: t() },
};

/** Single-use 15-minute enrollment tokens issued by the technical admin console for one-command VPS setup (`enrol.sh`). */
export interface HostEnrolTokenRow {
  /** sha256 of the raw enrollment token */
  id: string;
  hostName: string;
  region: string;
  provider: string;
  computerDomain: string;
  createdAt: number;
  expiresAt: number;
  usedAt: number | null;
  createdBy: string;
}
export const hostEnrolTokens: TableDef<HostEnrolTokenRow> = {
  name: 'host_enrol_tokens',
  cols: { id: t(), hostName: t(), region: t(), provider: t(), computerDomain: t(), createdAt: n(), expiresAt: n(), usedAt: n(true), createdBy: t() },
};

/**
 * The runner lease (docs/SYNC-PLAN.md, Phase 3; services/runner.ts): which copy of an account's one Labib runs its
 * routines and goals. `id` is the account; `holder` is a computer's copy id, null for the account's cloud computer.
 */
export interface RunnerRow {
  id: string; holder: string | null; holderName: string | null;
  /** up by one each time the lease moves */
  epoch: number;
  /** a computer's lease lapses here; null while the cloud computer holds it (its never lapses) */
  expiresAt: number | null;
  /** scheduled runs due up to here were some holder's; `fromAt` is what it was when the holder now took it */
  coveredTo: number; fromAt: number;
  /** what the computer said of its work as it last renewed: what the cloud computer is woken for */
  nextDueAt: number | null; working: boolean;
  /** when the cloud computer got the lease last, and when it last asked: null until sync is on there */
  cloudSince: number | null; cloudSeenAt: number | null;
  updatedAt: number;
  /**
   * Where the account's home is (docs/HOME-DESIGN.md), since when, and for `computer` which copy, by name. Null: it
   * never moved, and the lease above decides.
   */
  home?: 'cloud' | 'computer' | null; homeSince?: number | null; homeCopy?: string | null; homeName?: string | null;
}
export const runners: TableDef<RunnerRow> = {
  name: 'runners',
  cols: {
    id: t(), holder: t(true), holderName: t(true), epoch: i(), expiresAt: n(true), coveredTo: n(), fromAt: n(), nextDueAt: n(true), working: b(),
    cloudSince: n(true), cloudSeenAt: n(true), updatedAt: n(), home: t(true), homeSince: n(true), homeCopy: t(true), homeName: t(true),
  },
  index: [['expiresAt']],
};

/**
 * The sealed shelf (docs/SYNC-PLAN.md, Phase 4; services/sealed.ts): an account's synced secrets as its own copies sealed
 * them. `id` is the account; `rev` goes up by one with each text kept. The key is never here.
 */
export interface SealedRow { id: string; rev: number; data: string; updatedAt: number }
export const sealed: TableDef<SealedRow> = {
  name: 'sealed',
  cols: { id: t(), rev: i(), data: t(), updatedAt: n() },
};

/**
 * What is wrong now, for the operators (services/alerts.ts): one row per problem, so a restart doesn't tell it again and of
 * several processes one sends the mail. No names and no emails of customers: ids only.
 */
export interface AlertItem { key: string; text: string; at: number; /** it has been told */ told: boolean }
export interface AlertRow {
  /** the problem: `host:<name>:down`, `job:computer.create`… */
  id: string; title: string;
  /** what it happened to: the newest, `MAX_ITEMS` at most */
  items: AlertItem[];
  /** how many times it was seen since it opened */
  seen: number;
  openedAt: number; lastSeenAt: number;
  /** nothing is told until it has been there this long (a server that restarts isn't a problem) */
  confirmMs: number;
  /** over once it hasn't been seen for this long; null: over some minutes after it was said to be (`clearSince`) */
  quietMs: number | null; clearSince: number | null;
  closedAt: number | null;
  /** when it was last told, in the log or by mail, and how many mails about it went out since it opened */
  lastToldAt: number | null; mails: number;
  /** the mail being sent, kept until it is: a process that dies in between leaves it for the next */
  outbox: {
    key: string; subject: string; text: string; /** who hasn't got it */ to: string[]; lockedUntil: number;
    /** it has its places among the day's emails */ counted?: boolean; /** the day had none left: it goes with the next digest */ later?: boolean;
  } | null;
}
export const alerts: TableDef<AlertRow> = {
  name: 'alerts',
  cols: {
    id: t(), title: t(), items: j(), seen: i(), openedAt: n(), lastSeenAt: n(), confirmMs: n(), quietMs: n(true), clearSince: n(true), closedAt: n(true),
    lastToldAt: n(true), mails: i(), outbox: j(true),
  },
};

/** when something last happened, for whoever asks: `worker` (it is alive), `watch`, `backup:<computer>` (services/watch.ts) */
export interface PulseRow { id: string; at: number }
export const pulses: TableDef<PulseRow> = { name: 'pulses', cols: { id: t(), at: n() } };

/**
 * An account whose deletion was asked for (services/deletion.ts). `id` is the account's. `asking` lasts one write, `waiting`
 * until `deleteAt` (it can be called off: `undone`, then the row goes), `running` while it is deleted, `done` stays: that it
 * was asked for and when it was done, and nothing about the person.
 */
export interface AccountDeletionRow {
  id: string; askedAt: number; deleteAt: number; by: 'person' | 'operator';
  /** the account's email wasn't proved to be theirs when they asked: if its owner turns up since, this request isn't theirs */
  unproved: boolean;
  status: 'asking' | 'waiting' | 'undone' | 'running' | 'done';
  /** the subscriptions whose renewal this stopped, to start again if it is called off */
  stopped: string[];
  startedAt: number | null; doneAt: number | null;
}
export const accountDeletions: TableDef<AccountDeletionRow> = {
  name: 'account_deletions',
  cols: { id: t(), askedAt: n(), deleteAt: n(), by: t(), unproved: b(), status: t(), stopped: j(), startedAt: n(true), doneAt: n(true) },
  index: [['status', 'deleteAt']],
};

/** which of OpenCode's free models people's agents start on, as an operator chose in the panel (services/freeModels.ts): one row, `opencode` */
export interface FreeModelsRow { id: string; first: string; second: string | null; /** the operator's email */ changedBy: string; changedAt: number }
export const freeModels: TableDef<FreeModelsRow> = { name: 'free_models', cols: { id: t(), first: t(), second: t(true), changedBy: t(), changedAt: n() } };

/**
 * What the operators keep in the panel (src/ops/kinds.ts says each kind's statuses and fields): complaints, customers'
 * files, costs, invoices and the rest, one row each. `data` holds the kind's own fields. NO chats and no agent memory: a
 * problem report holds only what its person wrote and saw before sending it.
 */
export interface OpsRecordRow {
  id: string; /** what people call it: T-0001 */ ref: string; kind: string; status: string; title: string;
  /** the customer it is about */
  accountId: string | null;
  /** the operator who has it (their email) */
  assignee: string | null;
  dueAt: number | null; /** in the smallest unit of its currency */ amount: number | null;
  data: Record<string, unknown>; /** an operator's email, or `customer`, or `labib` */ createdBy: string; createdAt: number; updatedAt: number; closedAt: number | null;
}
export const opsRecords: TableDef<OpsRecordRow> = {
  name: 'ops_records',
  cols: { id: t(), ref: t(), kind: t(), status: t(), title: t(), accountId: t(true), assignee: t(true), dueAt: n(true), amount: n(true), data: j(), createdBy: t(), createdAt: n(), updatedAt: n(), closedAt: n(true) },
  unique: [['ref']],
  index: [['kind', 'updatedAt'], ['accountId'], ['closedAt', 'dueAt']],
};
/** what happened to a record: `in` from the customer, `out` to them, `note` among operators, `change` by itself */
export interface OpsEventRow { id: string; recordId: string; at: number; by: string; kind: 'in' | 'out' | 'note' | 'change'; text: string; data: Record<string, unknown> | null }
export const opsEvents: TableDef<OpsEventRow> = {
  name: 'ops_events',
  cols: { id: t(), recordId: t(), at: n(), by: t(), kind: t(), text: t(), data: j(true) },
  index: [['recordId', 'at']],
};
/** staff an owner let into the panel from the panel itself, beside PANEL_OPERATORS; never as an owner. `id` is their email */
export interface PanelMemberRow { id: string; role: string; addedBy: string; addedAt: number; removedAt: number | null }
export const panelMembers: TableDef<PanelMemberRow> = { name: 'panel_members', cols: { id: t(), role: t(), addedBy: t(), addedAt: n(), removedAt: n(true) } };

export const ALL_TABLES = [opsRecords, opsEvents, panelMembers, alerts, pulses, freeModels, accountDeletions, subscriptionOffers, voiceUsage, voicePurchases, photoUsage, photoPurchases, accounts, sessions, otps, grants, teams, teamMembers, teamInvites, subscriptions, payments, paymentEvents, computers, notices, pairings, accessLog, jobs, relayRooms, teamSpaces, joinCodes, joinRequests, identities, passwords, teamMemberStates, panelOperators, panelSessions, panelAudit, computeHosts, hostEnrolTokens, runners, sealed, appRequests, moves, offsiteCopies] as const;
