/** What the background and the side panel say to each other. The background holds the state; the panel draws it. */
import type { EventName, MethodName, MethodParams, MethodResult, Snapshot } from '@appubot/protocol';
import type { Conn } from '@labib/mobile/src/core/conn';

export type Lang = 'en' | 'ar';
export type Theme = 'system' | 'light' | 'dark';

export interface Settings {
  /** none: the browser's own */
  lang?: Lang;
  theme: Theme;
  /** a tab stays shared after the agent's turn ends */
  keepShared: boolean;
  /** an agent sees the page the person is on as they write, and may open others beside it */
  page: boolean;
  /** each new site is asked about first; off, only passwords, codes, payments, files and sign-ins are */
  askSites: boolean;
  x: { on: boolean; /** without the @ */ handle: string; computerId?: string; botId?: string };
}

export interface Account { email: string | null; phone?: string | null; name?: string | null }

/** a failure as the panel words it: `code` picks the words, `message` is what the other side said */
export interface Failure { code: string; message?: string; retryAfter?: number }

export type SignInView =
  | { step: 'start'; busy?: 'apps' | 'web' | 'code'; error?: Failure }
  /** the request is with the person's apps */
  | { step: 'waiting'; identifier: string; code: string; expiresAt: number; ended?: 'expired'; resendAt: number; busy?: boolean; error?: Failure }
  | { step: 'code'; identifier: string; expiresAt: number; resendAt: number; busy?: 'verify' | 'resend'; error?: Failure };

/** getting a computer after the sign-in */
export type ConnectView =
  | { step: 'idle'; error?: Failure }
  | { step: 'pairing'; name: string; /** a cloud computer asleep takes minutes */ slow?: boolean }
  | { step: 'asking'; code: string; expiresAt: number; ended?: 'expired' };

export interface CloudChoice { key: string; team?: string; name: string; state: string; ready: boolean; pairedId?: string }
export interface ComputerView { id: string; name: string; cloud: boolean; active: boolean; pairedAt: number }

export type SensitiveKind = 'password' | 'code' | 'payment' | 'download' | 'upload' | 'sign-in';
export type Ask = { id: string; /** -1: a tab it wants to open */ tabId: number; botId: string; botName: string; site: string; createdAt: number } & (
  | { kind: 'site' }
  | { kind: 'sensitive'; what: SensitiveKind; /** the element or the file, as the page names it */ label: string }
);
export type AskAnswer = 'once' | 'always' | 'deny';

export interface SharedView { tabId: number; botId: string; botName: string; threadId?: string; title: string; url: string; icon?: string; working: boolean; keep: boolean; /** by itself, with a message or by the agent (background/sharing.ts) */ auto: boolean }
export interface AllowedSite { site: string; at: number }

export type XStatus = 'waiting' | 'sending' | 'failed' | 'sent';
export interface XItemView { id: string; text: string; postUrl?: string; author?: string; status: XStatus; attempts: number; nextAt?: number; error?: string; createdAt: number }

export interface PanelState {
  settings: Settings;
  browserLang: Lang;
  account: Account | null;
  signIn: SignInView;
  connect: ConnectView;
  /** the person picks the computer themselves; else Labib opens the one their agents are on */
  byHand: boolean;
  cloud: { loading: boolean; items: CloudChoice[]; error?: Failure };
  computers: ComputerView[];
  conn: Conn | null;
  shared: SharedView[];
  /** the computer's Labib is older than the page in front going with a message (background/sharing.ts) */
  old: boolean;
  asks: Ask[];
  sites: AllowedSite[];
  x: XItemView[];
}

/** what the panel may ask of the background, besides the computer's own methods */
export interface BackgroundApi {
  'signIn.apps': [{ identifier: string }, void];
  'signIn.resend': [undefined, void];
  'signIn.cancel': [undefined, void];
  'signIn.web': [undefined, void];
  'signIn.code': [{ identifier: string }, void];
  'signIn.verify': [{ code: string }, void];
  'signOut': [undefined, void];
  'cloud.refresh': [undefined, void];
  /** to where the agents are, found again */
  'connect.home': [undefined, void];
  /** no more of that: the person picks */
  'connect.choose': [undefined, void];
  'connect.cloud': [{ key: string }, void];
  'connect.ask': [undefined, void];
  'connect.cancel': [undefined, void];
  'computers.use': [{ id: string }, void];
  'computers.remove': [{ id: string }, void];
  'computers.retry': [undefined, void];
  /** before each message: the tab in front of the panel's window goes with it */
  'page.attach': [{ botId: string; threadId: string; windowId?: number }, void];
  'share.start': [{ tabIds: number[]; botId: string; threadId?: string }, void];
  'share.stop': [{ tabId?: number }, void];
  'share.keep': [{ tabId: number; keep: boolean }, void];
  'share.show': [{ tabId: number }, void];
  'ask.answer': [{ id: string; answer: AskAnswer }, void];
  'sites.remove': [{ site: string }, void];
  'x.retry': [{ id: string }, void];
  'x.cancel': [{ id: string }, void];
  'settings.set': [{ patch: Partial<Settings> }, void];
  'mic.open': [undefined, void];
  'file.read': [{ url: string }, { type: string; base64: string }];
}
export type BackgroundCall = keyof BackgroundApi;

export type ToBackground =
  | { t: 'call'; id: number; name: BackgroundCall; args: unknown }
  | { t: 'rpc'; id: number; method: MethodName; params: unknown }
  /** the panel's window shows or hides */
  | { t: 'seen'; on: boolean };
export type ToPanel =
  | { t: 'state'; state: PanelState }
  | { t: 'event'; event: EventName; payload: unknown }
  /** the computer's lists as they are now; none: no computer is connected */
  | { t: 'hello'; snapshot: Snapshot | null; computerId: string | null; resumed: boolean }
  | { t: 'reply'; id: number; ok: true; value: unknown }
  | { t: 'reply'; id: number; ok: false; error: Failure };

export type Rpc = <M extends MethodName>(method: M, params?: MethodParams<M>, o?: { timeoutMs?: number }) => Promise<MethodResult<M>>;

/* ---------- content scripts ---------- */
export interface OverlayState { on: boolean; working: boolean; name: string; label: string; stop: string; rtl: boolean; avatar: string }
export type ToTab =
  | { labib: 'overlay'; state: OverlayState }
  /** the agent's mouse goes there (the page's own pixels); `down`: and presses */
  | { labib: 'pointer'; x: number; y: number; down: boolean }
  | { labib: 'tool'; id: string; name: string; input: string };
export type FromTab =
  | { labib: 'stop' }
  | { labib: 'tools'; json: string }
  | { labib: 'tool-done'; id: string; ok: boolean; text: string }
  | { labib: 'tool-person' }
  | { labib: 'x-config' }
  | { labib: 'x-reply'; reply: XReply };
export interface XReply { text: string; postUrl?: string; author?: string; postText?: string; thread: string[] }
