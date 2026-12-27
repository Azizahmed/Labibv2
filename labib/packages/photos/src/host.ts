/**
 * Photos by API in the core (`CoreDeps.photos`, apps/desktop/src/main/core/context.ts `PhotosHost`), on the desktop app
 * and the cloud computer alike.
 *
 * - **Keys** are Vault items (`Photos: OpenRouter`), sealed as every secret is. They never come back on the wire, in a
 *   log or in an error: the settings only say `hasKey`, and what counts is the Vault (an item deleted there is no key).
 * - **Whose photos.** With a service in use and its key saved, the person's own, at that service. With none, the ones their
 *   Labib account includes (`PhotosServer`): Labib's server makes them with a key of its own and counts them.
 * - **Who has the tool.** With either of those, every agent but the ones that make photos themselves on the person's plan
 *   (Codex with ChatGPT's, Antigravity with Google's).
 * - **Money.** A photo on their own key is paid for by the person at the service, so a day has a limit (`perDay`), counted
 *   here in `photos-day.json`: taken before the request goes out, and given back when the service turned it down.
 * - **A finished photo** is written in the bot's outbox and handed over as `send_file` hands a file: it shows in the
 *   chat, and goes to the messenger the turn came from.
 */
import { closeSync, mkdirSync, openSync, readFileSync, realpathSync, renameSync, statSync, writeFileSync, writeSync } from 'node:fs';
import { join, sep } from 'node:path';
import {
  CLOUD_PHOTO_PICTURES_MAX_CHARS, PHOTO_DEFAULT_MODEL, PHOTO_SERVICES, PhotoSettingsSchema, providerBase,
  type CloudPhotoAllowance, type CloudPhotoMakeRequest, type CloudPhotoMakeResponse, type MethodParams, type MethodResult, type PhotoServiceId, type PhotoSettings,
} from '@appubot/protocol';
import { PhotoError, type ServiceCall } from './http';
import { SERVICES } from './services';

interface VaultItem { id: string; kind: string; envName?: string; secrets: readonly string[] }

/** what the host needs of the core, as a structural type (the core's `CoreCtx` satisfies it) */
export interface PhotosCore {
  paths: { dataDir: string };
  deps: { fetch?: typeof fetch; agentOwn?: (path: string) => void };
  log: { warn(msg: string, ...a: unknown[]): void };
  s: {
    settings: { get(): { photos?: PhotoSettings }; update(patch: Record<string, never>): unknown };
    vault: {
      list(): { items: readonly VaultItem[] };
      save(item: { id?: string; kind: 'apiKey'; name: string; envName: string; secrets?: { key: string } }): unknown;
      delete(id: string): unknown;
      reveal(id: string, field: 'key'): { value: string };
    };
    bots: { get(id: string): { id: string; workspace: string } | undefined; /** every bot's instructions written again */ rescaffold(): void };
    files: {
      checkDeliverablePath(path: string, botThread?: string): string;
      sendToDevices(path: string, caption: string | undefined, threadId: string | undefined, fromBot?: boolean): unknown;
    };
  };
}

/** the photos a Labib account includes, made and counted by Labib's server; a refusal's `code` is the server's own */
export interface PhotosServer {
  /** this computer has an account to make them for */
  signedIn(): boolean;
  allowance(): Promise<CloudPhotoAllowance>;
  make(req: CloudPhotoMakeRequest): Promise<CloudPhotoMakeResponse>;
}
interface ServerCalls { photoAllowance(): Promise<CloudPhotoAllowance>; photoMake(req: CloudPhotoMakeRequest): Promise<CloudPhotoMakeResponse> }
/** the server as the core reaches it for spoken replies: as the signed-in account, or a cloud computer for its owner */
export const labibServer = (line: { signedIn(): boolean; asServer<T>(fn: (api: ServerCalls) => Promise<T>): Promise<T> }): PhotosServer => ({
  signedIn: () => line.signedIn(),
  allowance: () => line.asServer((api) => api.photoAllowance()),
  make: (req) => line.asServer((api) => api.photoMake(req)),
});

export interface PhotosHostApi {
  /** `refresh`: the included photos asked for now, not the last answer kept */
  get(refresh?: boolean): Promise<MethodResult<'photos.get'>>;
  /** signed in or out: the account may include photos */
  accountChanged(): void;
  save(p: MethodParams<'photos.save'>): PhotoSettings;
  remove(p: MethodParams<'photos.delete'>): PhotoSettings;
  use(p: MethodParams<'photos.use'>): PhotoSettings;
  test(p: MethodParams<'photos.test'>): Promise<MethodResult<'photos.test'>>;
  models(p: MethodParams<'photos.models'>): Promise<MethodResult<'photos.models'>>;
  /** an agent's call: `who` is its session's, from the core */
  make(who: { botId: string; threadId: string }, p: MethodParams<'agent.photos.make'>): Promise<MethodResult<'agent.photos.make'>>;
  /** whether an agent on this provider gets the tool now */
  offered(providerId: string): boolean;
  /** every saved key (the Inspector looks for them by value: labib/packages/wiring `knownSecrets`) */
  keys(): string[];
}

export interface PhotosHostOptions {
  /** the core's own error (`RpcError`), so the gateway answers with the code */
  fail: (code: string, message: string) => Error;
  now?: () => number;
  timeoutMs?: number;
  /** absent: only the person's own key makes photos */
  server?: PhotosServer;
}

/** the core's data folder holds the day's count */
export const PHOTOS_DAY_FILE = 'photos-day.json';
/** a photo takes a model from a few seconds to a couple of minutes */
export const MAKE_TIMEOUT_MS = 4 * 60_000;
const ASK_TIMEOUT_MS = 20_000;
/** how long the server's last answer about the included photos is told again without asking */
const INCLUDED_FRESH_MS = 30_000;
const MAX_PICTURE_BYTES = 12 * 1024 * 1024;

/** the variable a service's key sits under in the Vault */
export const envNameOf = (service: PhotoServiceId): string => (service === 'openrouter' ? 'LABIB_PHOTOS_OPENROUTER' : 'LABIB_PHOTOS_MUSE');
/** agents with a photo maker of their own, on the plan the person already pays for */
const MAKE_THEIR_OWN: ReadonlySet<string> = new Set(['codex', 'antigravity-acp']);

/** no photo came, and the service may charge for it all the same: it still counts */
const maybePaid = (e: unknown): boolean => e instanceof PhotoError && (e.kind === 'timeout' || e.kind === 'reply');

/** a picture's kind, from its first bytes; undefined for anything else, whatever its name says */
export function pictureKind(b: Buffer): { mimeType: string; ext: string } | undefined {
  if (b.length < 16) return undefined;
  if (b.readUInt32BE(0) === 0x89504e47) return { mimeType: 'image/png', ext: 'png' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { mimeType: 'image/jpeg', ext: 'jpg' };
  if (b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') return { mimeType: 'image/webp', ext: 'webp' };
  return undefined;
}

/** a file name from the agent's: letters of any language, digits and dashes, no path in it */
export function photoName(name: string | undefined): string {
  const clean = (name ?? '').normalize('NFC').replace(/\.(?:png|jpe?g|webp)$/i, '').replace(/[^\p{L}\p{M}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60);
  return clean || 'photo';
}

/** what the agent reads when the service failed: what it can say, and whether trying again makes sense */
const TELL: Readonly<Record<PhotoError['kind'], string>> = {
  auth: 'The service refused the key. Ask the user to check it in Settings › Photos; don\'t try again before that.',
  credit: 'The account at the service has no credit left. Tell the user to add some there; don\'t try again before that.',
  busy: 'The service is taking too many requests. Wait a minute, then try once more.',
  server: 'The service had a problem of its own. Try once more, then tell the user.',
  timeout: 'The service took too long. Try once more, then tell the user.',
  network: 'The service couldn\'t be reached. Try once more, then tell the user.',
  rejected: 'The service turned this request down. Read why, and change the request.',
  region: 'The service isn\'t offered in this country. Tell the user another one can be picked in Settings › Photos.',
  setup: 'There is nothing to make photos with. The user signs in to Labib for the photos their account includes, or adds a key in Settings › Photos.',
  reply: 'The service answered with no photo. Try once more with other words, then tell the user.',
};

/** the same for a photo the account includes, by the server's code */
const INCLUDED: Readonly<Record<string, string>> = {
  photo_allowance_ended: 'The photos in the user\'s Labib plan are used up. Tell them they can buy more in Settings › Billing, or use a key of their own in Settings › Photos. Don\'t try again before that.',
  photo_unavailable: 'Labib\'s photo service couldn\'t make it. No photo was used up. Try once more, then tell the user.',
  cloud_unreachable: 'Labib\'s server couldn\'t be reached. Try once more, then tell the user.',
  rate_limited: 'Too many photos at once. Wait a few seconds, then try once more.',
  signed_out: TELL.setup, unauthorized: TELL.setup,
  invalid_request: 'This request was turned down and no photo was used up. Read why, and change the request.',
};

export function createPhotosHost<S extends { photos?: PhotoSettings }>(core: PhotosCore & { store: { settings: { get(): S; set(v: S): void } } }, o: PhotosHostOptions): PhotosHostApi {
  const now = o.now ?? Date.now;
  const cfg = (): PhotoSettings => core.s.settings.get().photos ?? PhotoSettingsSchema.parse({});

  /* ---------- the keys ---------- */
  const keyItem = (service: PhotoServiceId): VaultItem | undefined => {
    try { return core.s.vault.list().items.find((i) => i.kind === 'apiKey' && i.envName === envNameOf(service)); } catch { return undefined; }
  };
  const hasKey = (service: PhotoServiceId): boolean => !!keyItem(service)?.secrets.includes('key');
  const keyOf = (service: PhotoServiceId): string | null => {
    const item = keyItem(service);
    if (!item?.secrets.includes('key')) return null;
    try { return core.s.vault.reveal(item.id, 'key').value; } catch { return null; }
  };
  const call = (key: string, timeoutMs: number): ServiceCall => ({ key, fetch: core.deps.fetch ?? fetch, timeoutMs });

  /** the settings as they are now: the Vault says which keys there are */
  const current = (): PhotoSettings => {
    const c = cfg();
    return { ...c, openrouter: { ...c.openrouter, hasKey: hasKey('openrouter') }, muse: { ...c.muse, hasKey: hasKey('muse') } };
  };
  /**
   * The photo settings replaced whole: `settings.update` merges deeply and can't take a pick off, so the store is written
   * first and `settings.update({})` then says so (its event). The agents are told of the tool when it comes or goes.
   */
  let told = false;
  const write = (next: PhotoSettings): PhotoSettings => {
    const photos = PhotoSettingsSchema.parse({ ...next, openrouter: { ...next.openrouter, hasKey: hasKey('openrouter') }, muse: { ...next.muse, hasKey: hasKey('muse') } });
    core.store.settings.set({ ...core.store.settings.get(), photos });
    core.s.settings.update({});
    tell();
    return photos;
  };

  const ownKey = (): boolean => { const { use } = cfg(); return !!use && hasKey(use); };

  /* ---------- the photos the account includes ---------- */
  let included: CloudPhotoAllowance | undefined;
  let includedAt = 0;
  /** the server has no included photos: it is from before them, or they aren't turned on */
  let includedOff = false;
  const signedIn = (): boolean => !!o.server?.signedIn();
  const note = (a: CloudPhotoAllowance): void => { included = a; includedAt = now(); includedOff = !a.available; tell(); };
  const askIncluded = async (refresh: boolean): Promise<void> => {
    if (!o.server || !signedIn()) { included = undefined; tell(); return; }
    if (!refresh && included && now() - includedAt < INCLUDED_FRESH_MS) return;
    try { note(await o.server.allowance()); } catch (e) {
      included = undefined;
      if ((e as { code?: unknown }).code === 'not_found') { includedOff = true; tell(); }
      core.log.warn('photos: the included ones couldn’t be read', e instanceof Error ? e.message : String(e));
    }
  };

  const ready = (): boolean => ownKey() || (signedIn() && !includedOff);
  /** the agents are told of the tool when it comes or goes */
  const tell = (): void => { if (ready() !== told) { told = ready(); core.s.bots.rescaffold(); } };

  /* ---------- the day's count ---------- */
  const dayFile = join(core.paths.dataDir, PHOTOS_DAY_FILE);
  const today = (): string => { const d = new Date(now()); return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`; };
  /** kept in memory too, so a disk that can't be written doesn't lift the limit */
  let count: { day: string; made: number } | null = null;
  const made = (): number => {
    if (!count) {
      try {
        const j = JSON.parse(readFileSync(dayFile, 'utf8')) as { day?: unknown; made?: unknown };
        if (typeof j.day === 'string' && typeof j.made === 'number' && j.made >= 0) count = { day: j.day, made: Math.floor(j.made) };
      } catch { /* none made yet */ }
    }
    if (count?.day !== today()) count = { day: today(), made: 0 };
    return count.made;
  };
  const add = (n: number): void => {
    count = { day: today(), made: Math.max(0, made() + n) };
    try {
      writeFileSync(`${dayFile}.tmp`, JSON.stringify(count));
      renameSync(`${dayFile}.tmp`, dayFile);
    } catch (e) { core.log.warn('photos: the day’s count wasn’t saved', e instanceof Error ? e.message : String(e)); }
  };

  /** a failure, logged without the key */
  const failed = (service: PhotoServiceId, what: string, e: unknown): PhotoError => {
    const err = e instanceof PhotoError ? e : new PhotoError('reply', 'The answer couldn’t be used.');
    core.log.warn(`photos: ${SERVICES[service].name} couldn’t ${what}: ${err.kind}, ${err.message}`);
    return err;
  };

  /** a picture the agent works from, as a `data:` address: a real picture, from a folder the bot may use */
  const picture = (path: string, threadId: string): string => {
    const real = core.s.files.checkDeliverablePath(path, threadId);
    if (statSync(real).size > MAX_PICTURE_BYTES) throw o.fail('invalid_params', `That picture is larger than ${MAX_PICTURE_BYTES / 1024 / 1024} MB. Make it smaller first: ${path}`);
    const bytes = readFileSync(real);
    const kind = pictureKind(bytes);
    if (!kind) throw o.fail('invalid_params', `Not a PNG, JPEG or WebP picture: ${path}`);
    return `data:${kind.mimeType};base64,${bytes.toString('base64')}`;
  };

  /**
   * The photo in the bot's outbox, under a name nothing has yet. The folder is the agent's own, and on a cloud computer
   * the core may write where the agent can't: a folder that really leads elsewhere is refused, and a link is never followed.
   */
  const keep = (workspace: string, name: string, bytes: Buffer): string => {
    const kind = pictureKind(bytes);
    if (!kind) throw new PhotoError('reply', 'The answer wasn’t a photo.');
    const outbox = join(workspace, 'outbox');
    if (mkdirSync(outbox, { recursive: true })) core.deps.agentOwn?.(outbox);
    const real = realpathSync(outbox);
    if (!real.startsWith(realpathSync(workspace) + sep)) throw o.fail('forbidden', 'The outbox folder leads out of your own folder.');
    for (let n = 1; n < 1000; n++) {
      const path = join(real, `${name}${n > 1 ? `-${n}` : ''}.${kind.ext}`);
      let fd: number;
      try { fd = openSync(path, 'wx', 0o644); } catch (e) { if ((e as NodeJS.ErrnoException).code === 'EEXIST') continue; throw e; }
      try { for (let at = 0; at < bytes.length;) at += writeSync(fd, bytes, at); } finally { closeSync(fd); }
      core.deps.agentOwn?.(path);
      return path;
    }
    throw o.fail('internal', 'The outbox is full of photos by that name. Give this one another name.');
  };

  /** one finished photo: in the bot's outbox and the chat */
  const deliver = (workspace: string, who: { threadId: string }, p: { name?: string; caption?: string }, bytes: Buffer): string => {
    const path = keep(workspace, photoName(p.name), bytes);
    core.s.files.sendToDevices(path, p.caption, who.threadId, true);
    return path;
  };

  /** photos the account includes: the server makes and counts each one, and gives back what didn't come */
  const makeIncluded = async (server: PhotosServer, workspace: string, who: { threadId: string }, p: MethodParams<'agent.photos.make'>, pictures: string[]): Promise<MethodResult<'agent.photos.make'>> => {
    if (pictures.reduce((n, x) => n + x.length, 0) > CLOUD_PHOTO_PICTURES_MAX_CHARS) throw o.fail('invalid_params', 'Those pictures are too large together: 18 MB at most. Make them smaller first, or use fewer.');
    const results = await Promise.allSettled(Array.from({ length: p.count ?? 1 }, () => server.make({ prompt: p.prompt, ...(p.shape ? { shape: p.shape } : {}), ...(pictures.length ? { pictures } : {}) })));
    const paths: string[] = [];
    let error: unknown;
    let model = '';
    for (const r of results) {
      if (r.status === 'rejected') { error ??= r.reason; continue; }
      model = r.value.model;
      // several finish in any order: the smallest count is the last one
      if (!included || r.value.allowance.remaining <= included.remaining || r.value.allowance.bought.photos !== included.bought.photos) note(r.value.allowance);
      try { paths.push(deliver(workspace, who, p, Buffer.from(r.value.photo, 'base64'))); } catch (e) { error ??= e; }
    }
    const code = String((error as { code?: unknown } | undefined)?.code ?? '');
    const why = error === undefined ? '' : error instanceof Error ? error.message : String(error);
    if (error !== undefined) core.log.warn(`photos: an included one wasn’t made: ${code || 'error'}, ${why}`);
    if (code === 'photo_allowance_ended') includedAt = 0;
    if (!paths.length) {
      const line = INCLUDED[code];
      if (!line) throw error;
      throw o.fail(code === 'invalid_request' ? 'invalid_params' : 'unavailable', code === 'invalid_request' ? `${line} (${why})` : line);
    }
    return { paths, model, left: included?.remaining ?? 0, included: true, ...(error === undefined ? {} : { missed: INCLUDED[code] ?? why }) };
  };

  told = ready();
  // known soon after the start, so an agent isn't given a tool its server doesn't have
  if (signedIn()) void askIncluded(true);

  return {
    async get(refresh = false) {
      await askIncluded(refresh);
      return { ...current(), today: made(), signedIn: signedIn(), ...(included ? { included } : {}) };
    },

    accountChanged() {
      included = undefined;
      includedOff = false;
      if (signedIn()) void askIncluded(true);
      tell();
    },

    save(p) {
      const key = p.key?.trim();
      const c = cfg();
      const item = keyItem(p.service);
      if (key) {
        if (/\s/.test(key)) throw o.fail('invalid_params', 'A key has no spaces in it. Copy it again.');
        core.s.vault.save({ ...(item ? { id: item.id } : {}), kind: 'apiKey', name: `Photos: ${SERVICES[p.service].name}`, envName: envNameOf(p.service), secrets: { key } });
      }
      const mine = { ...c[p.service] };
      if (p.model === null) delete mine.model;
      else if (p.model) mine.model = p.model;
      // the first key is the one in use: nothing more to press
      return write({ ...c, [p.service]: mine, ...(key && !(c.use && hasKey(c.use)) ? { use: p.service } : {}) });
    },

    remove(p) {
      const item = keyItem(p.service);
      if (item) core.s.vault.delete(item.id);
      const { use, ...rest } = cfg();
      const other = PHOTO_SERVICES.find((s) => s !== p.service && hasKey(s));
      const next = use === p.service ? other : use;
      return write({ ...rest, ...(next ? { use: next } : {}) });
    },

    use(p) {
      const { use, ...rest } = cfg();
      if (p.service && !hasKey(p.service)) throw o.fail('invalid_params', 'Save a key for that service first.');
      const next = p.service === undefined ? use : p.service ?? undefined;
      return write({ ...rest, ...(next ? { use: next } : {}), ...(p.perDay ? { perDay: p.perDay } : {}) });
    },

    async test(p) {
      const key = keyOf(p.service);
      if (!key) return { ok: false, why: 'setup' };
      try {
        await SERVICES[p.service].check(call(key, ASK_TIMEOUT_MS));
        return { ok: true };
      } catch (e) {
        const err = failed(p.service, 'check the key', e);
        return { ok: false, why: err.kind, error: err.message };
      }
    },

    async models(p) {
      try {
        return { models: await SERVICES[p.service].models(call('', ASK_TIMEOUT_MS)) };
      } catch (e) {
        throw o.fail('unavailable', failed(p.service, 'list its models', e).message);
      }
    },

    offered(providerId) {
      return ready() && !MAKE_THEIR_OWN.has(providerBase(providerId));
    },

    keys: () => PHOTO_SERVICES.map(keyOf).filter((k): k is string => !!k),

    async make(who, p) {
      const c = cfg();
      const service = c.use;
      const key = service && keyOf(service);
      if ((!service || !key) && !signedIn()) throw o.fail('unavailable', TELL.setup);
      const bot = core.s.bots.get(who.botId);
      if (!bot) throw o.fail('not_found', 'This agent isn’t here any more.');
      const count = p.count ?? 1;
      const pictures = (p.pictures ?? []).map((path) => picture(path, who.threadId));
      if (!service || !key) return makeIncluded(o.server!, bot.workspace, who, p, pictures);
      const left = c.perDay - made();
      if (left < count) {
        throw o.fail('forbidden', left > 0
          ? `Only ${left} more ${left === 1 ? 'photo' : 'photos'} today: the user's limit is ${c.perDay} a day. Ask for fewer, or tell them the limit is in Settings › Photos.`
          : `The day's ${c.perDay} photos are used up. The limit is the user's own, in Settings › Photos: tell them, and don't try again today unless they raise it.`);
      }
      const model = c[service].model ?? PHOTO_DEFAULT_MODEL[service];
      add(count);
      const results = await Promise.allSettled(Array.from({ length: count }, () =>
        SERVICES[service].make(call(key, o.timeoutMs ?? MAKE_TIMEOUT_MS), { model, prompt: p.prompt, pictures, ...(p.shape ? { shape: p.shape } : {}) })));
      const paths: string[] = [];
      let error: unknown;
      let unmade = 0;
      for (const r of results) {
        if (r.status === 'rejected') { error ??= r.reason; if (!maybePaid(r.reason)) unmade++; continue; }
        try {
          paths.push(deliver(bot.workspace, who, p, r.value));
        } catch (e) { error ??= e; }
      }
      // one that came and couldn't be kept was still paid for, and one we stopped waiting for may have been
      if (unmade) add(-unmade);
      if (!paths.length) {
        if (!(error instanceof PhotoError)) throw error;
        const err = failed(service, 'make a photo', error);
        throw o.fail(err.kind === 'rejected' ? 'invalid_params' : 'unavailable', `${TELL[err.kind]} (${SERVICES[service].name}, ${model}: ${err.message})`);
      }
      const missed = error === undefined ? undefined : failed(service, 'make every photo', error);
      return { paths, model, left: Math.max(0, c.perDay - made()), ...(missed ? { missed: missed.message } : {}) };
    },
  };
}
