/**
 * The Labib account on the phone: signing in, the plans, a payment page, and the pairing of the person's own cloud
 * computer. The backend (labib/server, docs/contracts/backend-api.md) keeps the account and does the work: it makes the
 * computer once the payment is confirmed, the same way for a plan bought on the web, the desktop or here. This keeps
 * the session, reads the account, and hands the pairing to the app.
 *
 * No Expo or React Native in here: what the phone gives (its secure store, its random bytes, its browser) comes in as
 * `CloudDeps`, so the whole flow runs in tests.
 */
import { CloudApi, CloudApiError, startPkce, type PkceCrypto } from '@appubot/client';
import type { CloudAccountView, CloudCatalog, CloudOverview, CloudTeam, DeviceIdentity } from '@appubot/protocol';
import { codedError } from './conn';
import { pairInfoOf, payingAfter, payingIsOver, pathOf, type Paying, type PlanPick, type StartPath } from './cloudStart';
import type { Lang } from './i18n';
import { createStore, type Store } from './observable';
import type { PairInfo } from './pairing';

export interface CloudState {
  /** what was kept has been read */
  booted: boolean;
  signedIn: boolean;
  /** the account as last read, in the shape the desktop and the web version have it; `error`: the last read failed */
  view: CloudAccountView | null;
  /** the way in the person chose on the first screen */
  path: StartPath | null;
  pick: PlanPick | null;
  paying: Paying | null;
}

/** where a word is kept: the secure store for the session, plain storage for the rest */
export interface WordStore { get(key: string): Promise<string | null>; set(key: string, value: string): Promise<void>; delete(key: string): Promise<void> }

export interface CloudDeps {
  baseUrl: string;
  fetch?: typeof fetch;
  secret: WordStore;
  plain: WordStore;
  device(): Promise<DeviceIdentity>;
  language(): Lang;
  crypto: PkceCrypto;
  /** pairs this phone with a computer and opens it (platform/app.ts `pairWith`) */
  pairWith(info: PairInfo): Promise<unknown>;
  now?(): number;
}

const K = { token: 'labib.account.session', signIn: 'labib.account.signIn', kept: 'labib.account.v1' } as const;
/** the backend's grant works for five minutes and its page for longer: after this a return is no longer this sign-in's */
const SIGN_IN_MS = 15 * 60_000;
/** the plans and prices are read again after this */
const CATALOG_MS = 60 * 60_000;

interface Kept { path?: StartPath; pick?: PlanPick; paying?: Paying }
interface PendingSignIn { verifier: string; state: string; until: number }

function parse<T>(raw: string | null): T | null {
  if (!raw) return null;
  try { const v: unknown = JSON.parse(raw); return v && typeof v === 'object' ? (v as T) : null; } catch { return null; }
}

/** what an overview says, as the window's own view of an account (`paired` is the phone's to know: core/cloudStart.ts `pairedWith`) */
export const viewOf = (o: CloudOverview, catalog: CloudCatalog | undefined, now: number): CloudAccountView => ({
  signedIn: true, paired: false, account: o.account, computer: o.computer, readAt: now,
  ...(catalog ? { catalog } : {}),
  teams: o.teams.map((t) => ({ team: t.team, paired: false, ...(t.computer ? { computer: t.computer } : {}) })),
});

export class CloudAccount {
  readonly store: Store<CloudState> = createStore<CloudState>({ booted: false, signedIn: false, view: null, path: null, pick: null, paying: null });
  private api: CloudApi;
  private catalog: { at: number; value: CloudCatalog } | null = null;
  private reading: Promise<void> | null = null;
  /** sign-ins being finished, by their state: the browser's answer may come twice (its own return, and the link) */
  private finishing = new Map<string, Promise<void>>();
  /** a computer being opened, by its team: two asks are one pairing */
  private connecting = new Map<string, Promise<string[]>>();
  /** a session's number: what an older one still had under way changes nothing */
  private session = 0;

  constructor(private deps: CloudDeps) {
    this.api = new CloudApi({
      baseUrl: deps.baseUrl,
      ...(deps.fetch ? { fetch: deps.fetch } : {}),
      language: () => deps.language(),
      onUnauthorized: () => { if (this.store.get().signedIn) void this.forget(); },
    });
  }

  private now(): number { return this.deps.now?.() ?? Date.now(); }
  private patch(p: Partial<CloudState>): void { this.store.set((s) => ({ ...s, ...p })); }

  /** What was kept from the last time: the session, and a payment that was under way. */
  async boot(): Promise<void> {
    const [token, raw] = await Promise.all([this.deps.secret.get(K.token).catch(() => null), this.deps.plain.get(K.kept).catch(() => null)]);
    const kept = parse<Kept>(raw) ?? {};
    if (token) this.api.setToken(token);
    this.patch({ booted: true, signedIn: !!token, path: pathOf(kept.path), pick: kept.pick ?? null, paying: kept.paying ?? null });
  }

  private keep(): Promise<void> {
    const { path, pick, paying } = this.store.get();
    const kept: Kept = { ...(path ? { path } : {}), ...(pick ? { pick } : {}), ...(paying ? { paying } : {}) };
    return this.deps.plain.set(K.kept, JSON.stringify(kept)).catch(() => undefined);
  }

  choosePath(path: StartPath): void { this.patch({ path }); void this.keep(); }
  choosePlan(pick: PlanPick): void { this.patch({ pick }); void this.keep(); }

  /* ---------- signing in ---------- */

  private async cloudDevice(): Promise<{ name: string; platform: 'ios' | 'android' }> {
    const d = await this.deps.device();
    return { name: d.name.slice(0, 80) || 'Phone', platform: d.platform === 'ios' ? 'ios' : 'android' };
  }

  /** A code to an email: the same for a new account and one that is there. */
  askCode(email: string): Promise<void> {
    return this.api.askSignInCode(email.trim(), this.deps.language());
  }

  async signInWithCode(email: string, code: string): Promise<void> {
    const r = await this.api.signInWithCode(email.trim(), code, await this.cloudDevice());
    await this.signedIn(r.token);
  }

  /** Google's page for this phone, in the browser: it comes back with `labib://cloud/signed-in` (`finishSignIn`). */
  async startGoogle(): Promise<string> {
    const p = await startPkce(this.deps.baseUrl, undefined, this.deps.crypto, this.deps.language());
    // kept: Android may end the app while the browser is in front
    const pending: PendingSignIn = { verifier: p.verifier, state: p.state, until: this.now() + SIGN_IN_MS };
    await this.deps.secret.set(K.signIn, JSON.stringify(pending));
    return p.url.replace('/sign-in?', '/auth/google/start?');
  }

  /** The browser came back. Only for the sign-in this phone started, and once. */
  finishSignIn(back: { code: string; state: string }): Promise<void> {
    const going = this.finishing.get(back.state);
    if (going) return going;
    const done = (async () => {
      const pending = parse<PendingSignIn>(await this.deps.secret.get(K.signIn).catch(() => null));
      if (!pending || pending.state !== back.state || pending.until < this.now()) throw codedError('stale');
      await this.deps.secret.delete(K.signIn).catch(() => undefined);
      const r = await this.api.redeemGrant(back.code, pending.verifier, await this.cloudDevice());
      await this.signedIn(r.token);
    })();
    this.finishing.set(back.state, done);
    return done;
  }

  private async signedIn(token: string): Promise<void> {
    this.session += 1;
    this.reading = null;
    this.api.setToken(token);
    await this.deps.secret.set(K.token, token);
    this.patch({ signedIn: true, view: null });
    await this.refresh();
  }

  /** The session ends here and at the backend. The computers this phone is paired with stay paired. */
  async signOut(): Promise<void> {
    await this.api.signOut().catch(() => undefined);
    await this.forget();
  }

  private async forget(): Promise<void> {
    this.session += 1;
    this.reading = null;
    this.api.setToken(null);
    this.patch({ signedIn: false, view: null, paying: null, pick: null });
    await Promise.all([this.deps.secret.delete(K.token).catch(() => undefined), this.keep()]);
  }

  /* ---------- the account ---------- */

  /** The account, its computer and its teams, read again; asks at once share one read. Never throws: the view carries the failure. */
  refresh(): Promise<void> {
    if (!this.store.get().signedIn) return Promise.resolve();
    if (this.reading) return this.reading;
    const session = this.session;
    const read = this.read(session).finally(() => { if (this.reading === read) this.reading = null; });
    this.reading = read;
    return read;
  }

  private async read(session: number): Promise<void> {
    try {
      const [o, catalog] = await Promise.all([this.api.overview(), this.plans()]);
      if (session !== this.session) return;
      const now = this.now();
      const view = viewOf(o, catalog, now);
      const { paying } = this.store.get();
      const over = !!paying && payingIsOver(view, paying, now);
      this.patch({ view, ...(over ? { paying: null } : {}) });
      if (over) void this.keep();
    } catch (e) {
      // (a 401 has signed this phone out already)
      if (session !== this.session) return;
      const error = e instanceof CloudApiError ? e.code : 'internal';
      const was = this.store.get().view;
      this.patch({ view: was?.account ? { ...was, error } : { signedIn: true, paired: false, error } });
    }
  }

  /** The plans; the ones read before when they can't be read now. */
  private async plans(): Promise<CloudCatalog | undefined> {
    const kept = this.catalog;
    if (kept && this.now() - kept.at < CATALOG_MS) return kept.value;
    try {
      const value = await this.api.catalog();
      this.catalog = { at: this.now(), value };
      return value;
    } catch { return kept?.value; }
  }

  /** A team's invitation for this account's email. */
  async acceptInvite(inviteId: string): Promise<void> {
    await this.api.acceptInvite({ inviteId });
    await this.refresh();
  }

  /** Someone asked onto a team this person runs. Answers the team as it is then. */
  async invite(team: string, email: string): Promise<CloudTeam> {
    const session = this.session;
    const now = await this.api.invite(team, email.trim().toLowerCase());
    const { view } = this.store.get();
    if (session === this.session && view?.teams) this.patch({ view: { ...view, teams: view.teams.map((t) => (t.team.id === team ? { ...t, team: now } : t)) } });
    return now;
  }

  /* ---------- paying ---------- */

  /** The payment page for a plan, to open in the browser. The price is the backend's: nothing here sets it. */
  async checkout(pick: PlanPick & { plan: string }): Promise<string> {
    const work = pick.kind === 'work';
    const r = await this.api.checkout({
      plan: pick.plan as Parameters<CloudApi['checkout']>[0]['plan'], interval: pick.interval,
      ...(work && pick.members ? { members: pick.members } : {}), ...(work && pick.company?.trim() ? { teamName: pick.company.trim() } : {}),
    });
    const teams = (this.store.get().view?.teams ?? []).map((t) => t.team.id);
    this.patch({ pick, paying: { order: r.sessionId, openedAt: this.now(), teams } });
    await this.keep();
    return r.checkoutUrl;
  }

  /** The payment page's own return. What is true of the plan is then read from the account. */
  async checkoutBack(back: { status: NonNullable<Paying['back']>; order: string }): Promise<void> {
    this.patch({ paying: payingAfter(this.store.get().paying, back, this.now()) });
    await this.keep();
    await this.refresh();
  }

  /** The person goes back to the plans: the payment didn't go through, and they know. */
  dropPaying(): void { this.patch({ paying: null }); void this.keep(); }

  /** The account's own page (plan, card, cancelling), signed in; good for a while, so made when it is opened. */
  async portal(): Promise<string> { return (await this.api.portal()).url; }

  /* ---------- the computer ---------- */

  /**
   * This phone paired with a cloud computer of the account, and opened. The backend wakes it first, so this can take
   * minutes. As its owner on the person's own; on a team's, as their role there says. Answers the names of devices that
   * made room for this one.
   */
  connect(team?: string): Promise<string[]> {
    const going = this.connecting.get(team ?? '');
    if (going) return going;
    const done = this.pairUp(team).finally(() => this.connecting.delete(team ?? ''));
    this.connecting.set(team ?? '', done);
    return done;
  }

  private async pairUp(team?: string): Promise<string[]> {
    const id = (await this.deps.device()).id;
    const p = await this.api.pair(await this.cloudDevice(), team ? undefined : 'owner', team, id);
    await this.deps.pairWith(pairInfoOf(p, id));
    return (p.replaced ?? []).map((d) => d.name).filter(Boolean);
  }
}
