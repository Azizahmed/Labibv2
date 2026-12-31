/**
 * The cards' host in the app's core: what `agent.ui` (the bot's `show_component`, `update_component`,
 * `read_component`) and `chat.ui` (the user's clicks and edits, from the app or the phone) do. It keeps nothing of its
 * own: a card is a `component` part of a message in the chat, found again by its id in that chat, so it survives a
 * restart and reaches every device like any other part.
 *
 * Given to the core through Labib's seam (`CoreDeps.genui`, labib/packages/wiring/src/main.ts), with the few services it
 * uses (`GenuiCore`): the core's type-check holds them to the real ones.
 */
import { readFile, stat } from 'node:fs/promises';
import { extname } from 'node:path';
import type { Message, Part } from '@appubot/protocol';
import { z } from 'zod';
import { cardAfterEvent, cardPart } from './card';
import { applyOps, OpSchema } from './ops';
import { cardLangOf, type CardLang } from './words';
import { BOT_KINDS, checkProps, IMAGE_DATA_MAX, isKind, STATUSES, type ComponentPart, type Status } from './schema';

/** The core's services the host uses. */
export interface GenuiCore {
  threads: {
    require(id: string): unknown;
    messages(id: string, o?: { limit?: number }): Message[];
    findMessage(threadId: string, messageId: string): Message | undefined;
  };
  chat: {
    appendPart(threadId: string, part: Part): { messageId: string; partIndex: number };
    updatePart(threadId: string, messageId: string, partIndex: number, part: Part): void;
    currentAgentMessage(threadId: string): Message | undefined;
    send(p: { threadId: string; text: string }, via: 'desktop' | 'mobile', opts: { preface?: string; device?: string }): { userMessage: Message; agentMessageId: string };
    onTurnCompleted(fn: (e: { threadId: string; message: Message; status: string }) => void): () => void;
  };
  /** `botThread`: the chat of the bot whose card it is, held to the folders that bot may use */
  files: { checkDeliverablePath(path: string, botThread?: string): string };
  fetch?: typeof fetch;
  /** the computer's language, for the words a card's text version adds (its content is the bot's) */
  lang?: () => CardLang;
  log: { info(...a: unknown[]): void; warn(...a: unknown[]): void };
}

export interface CallerContext { botId: string; threadId: string }
export interface GenuiAnswer { text: string; isError?: boolean }

/** The shape the core's `GenuiHost` asks for (apps/desktop/src/main/core/context.ts). */
export interface GenuiHostApi {
  call(a: CallerContext, op: string, args: Record<string, unknown>): Promise<GenuiAnswer>;
  event(p: { threadId: string; messageId: string; componentId: string; event: unknown }, via: 'desktop' | 'mobile', device?: string): Promise<{ ok: true; rev: number }>;
  /** what the user changed on the bot's cards since its last turn, as the line its next prompt opens with */
  takeNote(threadId: string): string | undefined;
  /** the card of an app the bot made in Jadawel, shown by the computer itself; whether it is in the chat */
  showApp(a: CallerContext, app: { name: string; url: string; approval?: boolean }): boolean;
}

/** how far back in a chat a card is looked for */
const LOOK_BACK = 400;
const IMAGE_MAX = 512 * 1024;
const IMAGES_TOTAL = 3 * 1024 * 1024;
const IMAGE_TYPES: Record<string, string> = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.avif': 'image/avif' };
/** the most notes kept for a chat before its bot's next turn */
const NOTES_MAX = 12;

export const ShowArgs = z.object({
  component: z.string().min(1).max(32),
  props: z.record(z.string(), z.unknown()).default({}),
  status: z.enum(STATUSES).default('ready'),
  message: z.string().trim().max(300).optional(),
});
export const UpdateArgs = z.object({
  id: z.string().min(1).max(64),
  props: z.record(z.string(), z.unknown()).optional(),
  ops: z.array(OpSchema).max(50).optional(),
  status: z.enum(STATUSES).optional(),
  message: z.string().trim().max(300).optional(),
});
export const ReadArgs = z.object({ id: z.string().min(1).max(64).optional() });

type Found = { messageId: string; partIndex: number; part: ComponentPart };

const isComponent = (p: Part | undefined): p is Part & ComponentPart => !!p && (p as { type: string }).type === 'component';
const newCardId = () => `cmp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
const zodLine = (e: z.ZodError) => e.issues.slice(0, 4).map((i) => `${i.path.join('.') || '(args)'}: ${i.message}`).join('; ');

const IMAGE_FETCH_HEADERS = { 'User-Agent': 'Labib/1.0 (https://labib.sa)', Accept: 'image/*,*/*;q=0.8' };

/** Curated Wikipedia page titles for Saudi Pro League & major clubs so match cards get real official crests automatically. */
const CLUB_WIKI_PAGES: { match: RegExp; title: string }[] = [
  { match: /الهلال|al[\s-]*hilal/i, title: 'Al_Hilal_SFC' },
  { match: /الخلود|al[\s-]*kholood|al[\s-]*khulood/i, title: 'Al-Kholood_Club' },
  { match: /النصر|al[\s-]*nassr/i, title: 'Al-Nassr_FC' },
  { match: /الاتحاد|al[\s-]*ittihad/i, title: 'Al-Ittihad_Club_(Jeddah)' },
  { match: /الأهلي|الاهلي|al[\s-]*ahli/i, title: 'Al-Ahli_Saudi_FC' },
  { match: /الشباب|al[\s-]*shabab/i, title: 'Al-Shabab_FC_(Riyadh)' },
  { match: /الاتفاق|al[\s-]*ettifaq/i, title: 'Al-Ettifaq_FC' },
  { match: /القادسية|القادسيه|al[\s-]*qadsiah|al[\s-]*qadisiyah/i, title: 'Al-Qadsiah_FC' },
  { match: /التعاون|al[\s-]*taawoun/i, title: 'Al-Taawoun_FC' },
  { match: /الفتح|al[\s-]*fateh/i, title: 'Al-Fateh_SC' },
  { match: /الفيحاء|al[\s-]*fayha/i, title: 'Al-Fayha_FC' },
  { match: /الرائد|al[\s-]*raed/i, title: 'Al-Raed_FC' },
  { match: /ضمك|damac/i, title: 'Damac_FC' },
  { match: /الوحدة|الوحده|al[\s-]*wehda/i, title: 'Al-Wehda_FC' },
  { match: /الرياض|al[\s-]*riyadh/i, title: 'Al-Riyadh_SC' },
  { match: /الأخدود|الاخدود|al[\s-]*okhdood|al[\s-]*akhdoud/i, title: 'Al-Okhdood_Club' },
  { match: /العروبة|العروبه|al[\s-]*orobah/i, title: 'Al-Orobah_FC' },
  { match: /الحزم|al[\s-]*hazem|al[\s-]*hazm/i, title: 'Al-Hazem_FC' },
  { match: /الخليج|al[\s-]*khaleej/i, title: 'Al-Khaleej_FC' },
  { match: /نيوم|neom\b/i, title: 'Neom_SC' },
  { match: /النجمة|النجمه|al[\s-]*najma/i, title: 'Al-Najma_SC_(Saudi_Arabia)' },
  { match: /المنتخب السعودي|السعودية|saudi arabia/i, title: 'Saudi_Arabia_national_football_team' },
  { match: /ريال مدريد|real madrid/i, title: 'Real_Madrid_CF' },
  { match: /برشلونة|برشلونه|barcelona/i, title: 'FC_Barcelona' },
  { match: /ليفربول|liverpool/i, title: 'Liverpool_F.C.' },
  { match: /أرسنال|ارسنال|arsenal/i, title: 'Arsenal_F.C.' },
  { match: /مانشستر سيتي|manchester city|man city/i, title: 'Manchester_City_F.C.' },
  { match: /مانشستر يونايتد|manchester united|man utd/i, title: 'Manchester_United_F.C.' },
  { match: /تشيلسي|chelsea/i, title: 'Chelsea_F.C.' },
  { match: /إنتر ميلان|انتر ميلان|inter milan/i, title: 'Inter_Milan' },
  { match: /بايرن ميونخ|bayern munich/i, title: 'FC_Bayern_Munich' },
  { match: /باريس سان جيرمان|paris saint-germain|psg/i, title: 'Paris_Saint-Germain_F.C.' },
];

export function createGenuiHost(core: GenuiCore): GenuiHostApi {
  const notes = new Map<string, { card: string; name: string; line: string }[]>();
  const clubLogoCache = new Map<string, string | null>();
  const doFetch = core.fetch ?? globalThis.fetch;

  /** A card by id in one chat: the turn being written first, then the chat's newest messages. */
  function find(threadId: string, id: string): Found | undefined {
    const live = core.chat.currentAgentMessage(threadId);
    const lists = [...(live ? [live] : []), ...[...core.threads.messages(threadId, { limit: LOOK_BACK })].reverse()];
    for (const m of lists) {
      const i = m.parts.findIndex((p) => isComponent(p) && p.id === id);
      if (i >= 0) return { messageId: m.id, partIndex: i, part: m.parts[i] as unknown as ComponentPart };
    }
    return undefined;
  }

  function cards(threadId: string): ComponentPart[] {
    const live = core.chat.currentAgentMessage(threadId);
    const seen = new Set<string>();
    const out: ComponentPart[] = [];
    for (const m of [...(live ? [live] : []), ...[...core.threads.messages(threadId, { limit: LOOK_BACK })].reverse()]) {
      for (const p of m.parts) if (isComponent(p) && !seen.has(p.id)) { seen.add(p.id); out.push(p as unknown as ComponentPart); }
    }
    return out;
  }

  /** An image a card names: an https one fetched, a local one read (home or temp), both built in as data: URLs. */
  async function imageUrl(ref: string, budget: { left: number }, threadId: string): Promise<string | undefined> {
    if (ref.startsWith('data:image/')) return ref.length <= IMAGE_DATA_MAX ? ref : undefined;
    try {
      if (/^https:\/\//i.test(ref)) {
        const ctl = new AbortController();
        const t = setTimeout(() => ctl.abort(), 2500);
        try {
          const r = await doFetch(ref, { signal: ctl.signal, redirect: 'follow', headers: IMAGE_FETCH_HEADERS });
          const type = (r.headers.get('content-type') ?? '').split(';')[0]!.trim();
          if (!r.ok || !type.startsWith('image/')) return undefined;
          const buf = Buffer.from(await r.arrayBuffer());
          if (buf.length > IMAGE_MAX || buf.length > budget.left) return undefined;
          budget.left -= buf.length;
          return `data:${type};base64,${buf.toString('base64')}`;
        } finally { clearTimeout(t); }
      }
      const raw = ref.startsWith('file://') ? decodeURIComponent(ref.slice(7)) : ref;
      const path = core.files.checkDeliverablePath(raw, threadId);
      const type = IMAGE_TYPES[extname(path).toLowerCase()];
      if (!type) return undefined;
      const size = (await stat(path)).size;
      if (size > IMAGE_MAX || size > budget.left) return undefined;
      budget.left -= size;
      return `data:${type};base64,${(await readFile(path)).toString('base64')}`;
    } catch (e) {
      core.log.info('genui: image left out', ref.slice(0, 120), e instanceof Error ? e.message : String(e));
      return undefined;
    }
  }

  /** Resolves an official club crest via Wikipedia's REST summary endpoint when the agent omitted a match logo. */
  async function resolveClubLogo(name: string, budget: { left: number }, threadId: string): Promise<string | undefined> {
    const entry = CLUB_WIKI_PAGES.find((c) => c.match.test(name));
    if (!entry) return undefined;
    if (clubLogoCache.has(entry.title)) return clubLogoCache.get(entry.title) ?? undefined;
    try {
      const ctl = new AbortController();
      const timer = setTimeout(() => ctl.abort(), 2500);
      try {
        const res = await doFetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(entry.title)}`, {
          signal: ctl.signal,
          redirect: 'follow',
          headers: { 'User-Agent': 'Labib/1.0 (https://labib.sa)', Accept: 'application/json' },
        });
        if (!res.ok) { clubLogoCache.set(entry.title, null); return undefined; }
        const data = (await res.json()) as { thumbnail?: { source?: string }; originalimage?: { source?: string } };
        const src = data.thumbnail?.source ?? data.originalimage?.source;
        if (!src || !/^https:\/\//i.test(src)) { clubLogoCache.set(entry.title, null); return undefined; }
        const embedded = await imageUrl(src, budget, threadId);
        clubLogoCache.set(entry.title, embedded ?? null);
        return embedded;
      } finally { clearTimeout(timer); }
    } catch {
      return undefined;
    }
  }

  /** Cards' images built in; one that can't be (too big, not an image, unreachable) is dropped, never shown broken. */
  async function withImages(kind: string, props: Record<string, unknown>, threadId: string): Promise<Record<string, unknown>> {
    const budget = { left: IMAGES_TOTAL };
    if (kind === 'cards' && Array.isArray(props.items)) {
      const items = await Promise.all((props.items as Record<string, unknown>[]).map(async (it) => {
        if (typeof it.image !== 'string' || it.image.startsWith('data:')) return it;
        const url = await imageUrl(it.image, budget, threadId);
        const { image: _, ...rest } = it;
        return url ? { ...rest, image: url } : rest;
      }));
      return { ...props, items };
    }
    // a match's two badges (item 75): embed any supplied logo, or auto-fetch known club crests so teams show real logos
    if (kind === 'match') {
      const side = async (v: unknown): Promise<unknown> => {
        if (!v || typeof v !== 'object') return v;
        const it = v as Record<string, unknown>;
        if (typeof it.logo === 'string' && it.logo.startsWith('data:')) return it;
        let url: string | undefined;
        if (typeof it.logo === 'string') url = await imageUrl(it.logo, budget, threadId);
        if (!url && typeof it.name === 'string') url = await resolveClubLogo(it.name, budget, threadId);
        const { logo: _, ...rest } = it;
        return url ? { ...rest, logo: url } : rest;
      };
      const [home, away] = await Promise.all([side(props.home), side(props.away)]);
      return { ...props, home, away };
    }
    if (kind === 'ui' && Array.isArray(props.components)) {
      const components = await Promise.all((props.components as Record<string, unknown>[]).map(async (c) => {
        if (c.component !== 'Image' || typeof c.url !== 'string' || c.url.startsWith('data:')) return c;
        const url = await imageUrl(c.url, budget, threadId);
        return url ? { ...c, url } : { ...c, url: '' };
      }));
      return { ...props, components };
    }
    return props;
  }

  const partOf = (card: Parameters<typeof cardPart>[0]) => cardPart(card, core.lang?.() ?? 'en');

  function summary(p: ComponentPart): string {
    return `${p.id} (${p.kind}${p.title ? `, “${p.title}”` : ''}, ${p.status}, rev ${p.rev})`;
  }

  async function show(a: CallerContext, raw: Record<string, unknown>): Promise<GenuiAnswer> {
    const r = ShowArgs.safeParse(raw);
    if (!r.success) return { text: `Not shown: ${zodLine(r.error)}`, isError: true };
    const { component: kind, status, message } = r.data;
    if (!isKind(kind) || kind === 'app') return { text: `Not shown: unknown component "${kind}". Use one of: ${BOT_KINDS.join(', ')}.`, isError: true };
    let props: Record<string, unknown> = r.data.props;
    if (status === 'ready') {
      const c = checkProps(kind, props);
      if (!c.ok) return { text: `Not shown. ${c.error}. Fix the props and call show_component again.`, isError: true };
      props = await withImages(kind, c.props, a.threadId);
    } else {
      // a loading or failed card may come before its data: only its heading is taken
      props = Object.fromEntries(Object.entries(props).filter(([k]) => k === 'title' || k === 'subtitle'));
    }
    core.threads.require(a.threadId);
    const part = partOf({ id: newCardId(), kind, status, ...(message ? { message } : {}), props, rev: 1 });
    core.chat.appendPart(a.threadId, part as unknown as Part);
    const next = status === 'loading'
      ? ` It shows as loading; fill it in with update_component (id "${part.id}", props and status "ready") once you have the data, or status "error" with a message if you can't.`
      : ` Change it later with update_component (id "${part.id}").`;
    return { text: `Shown in the chat: ${summary(part)}.${next} Don't repeat its contents in your reply.` };
  }

  async function update(a: CallerContext, raw: Record<string, unknown>): Promise<GenuiAnswer> {
    const r = UpdateArgs.safeParse(raw);
    if (!r.success) return { text: `Not changed: ${zodLine(r.error)}`, isError: true };
    const u = r.data;
    const found = find(a.threadId, u.id);
    if (!found) return { text: `Not changed: no card "${u.id}" in this chat (read_component lists them).`, isError: true };
    const was = found.part;
    const status: Status = u.status ?? (was.status === 'loading' && (u.props || u.ops) ? 'ready' : was.status);
    let props: Record<string, unknown> = u.props ?? was.props;
    if (u.ops?.length) {
      try { props = applyOps(props, u.ops); } catch (e) { return { text: `Not changed: ${e instanceof Error ? e.message : String(e)}`, isError: true }; }
    }
    if (status === 'ready') {
      const c = checkProps(was.kind, props);
      if (!c.ok) return { text: `Not changed. ${c.error}.`, isError: true };
      props = await withImages(was.kind, c.props, a.threadId);
    }
    const message = u.message ?? (status === was.status ? was.message : undefined);
    const part = partOf({ id: was.id, kind: was.kind, status, ...(message ? { message } : {}), props, rev: was.rev + 1, ...(was.picks ? { picks: was.picks } : {}) });
    core.chat.updatePart(a.threadId, found.messageId, found.partIndex, part as unknown as Part);
    return { text: `Changed: ${summary(part)}.` };
  }

  function read(a: CallerContext, raw: Record<string, unknown>): GenuiAnswer {
    const r = ReadArgs.safeParse(raw);
    if (!r.success) return { text: zodLine(r.error), isError: true };
    if (!r.data.id) {
      const list = cards(a.threadId).slice(0, 30);
      return { text: list.length ? `Your cards in this chat, newest first:\n${list.map((p) => `- ${summary(p)}`).join('\n')}` : 'You have shown no cards in this chat.' };
    }
    const f = find(a.threadId, r.data.id);
    if (!f) return { text: `No card "${r.data.id}" in this chat.`, isError: true };
    const p = f.part;
    const picks = p.picks?.length ? `\nButtons the user pressed (oldest first): ${p.picks.map((k) => `${k.action}${k.item ? ` on ${k.item}` : ''}`).join(', ')}` : '';
    return { text: `${summary(p)}${p.message ? ` — ${p.message}` : ''}\nProps as they are now (the user may have changed them):\n${JSON.stringify(p.props)}${picks}` };
  }

  // a card still loading when its turn ends never gets filled in: say so on it rather than spin forever
  core.chat.onTurnCompleted((e) => {
    for (const [i, p] of e.message.parts.entries()) {
      if (!isComponent(p) || p.status !== 'loading') continue;
      const was = p as unknown as ComponentPart;
      const message = e.status === 'cancelled' ? 'Stopped before it was filled in.' : 'The bot finished without filling this in.';
      const part = partOf({ id: was.id, kind: was.kind, status: 'error', message, props: was.props, rev: was.rev + 1 });
      try { core.chat.updatePart(e.threadId, e.message.id, i, part as unknown as Part); } catch (err) { core.log.warn('genui: settling a card failed', err instanceof Error ? err.message : String(err)); }
    }
  });

  return {
    async call(a, op, args) {
      switch (op) {
        case 'show': return show(a, args);
        case 'update': return update(a, args);
        case 'read': return read(a, args);
        default: return { text: `Unknown card operation "${op}"`, isError: true };
      }
    },

    async event(p, via, device) {
      const msg = core.chat.currentAgentMessage(p.threadId)?.id === p.messageId ? core.chat.currentAgentMessage(p.threadId) : core.threads.findMessage(p.threadId, p.messageId);
      const partIndex = msg?.parts.findIndex((q) => isComponent(q) && q.id === p.componentId) ?? -1;
      if (!msg || partIndex < 0) throw new Error('That card is no longer in this chat');
      const card = msg.parts[partIndex] as unknown as ComponentPart;
      const out = cardAfterEvent(card, p.event, core.lang?.() ?? 'en');
      core.chat.updatePart(p.threadId, msg.id, partIndex, out.part as unknown as Part);
      if (out.note) {
        // typing in one field again replaces what it said before
        const ev = out.event;
        const list = (notes.get(p.threadId) ?? []).filter((n) => !(ev.type === 'input' && n.card === card.id && n.line.startsWith(`set ${ev.path.startsWith('/') ? ev.path : `/${ev.path}`} `)));
        list.push({ card: card.id, name: card.title ? `“${card.title}” (${card.id})` : card.id, line: out.note });
        notes.set(p.threadId, list.slice(-NOTES_MAX));
      }
      if (out.send) core.chat.send({ threadId: p.threadId, text: out.send.text }, via, { preface: out.send.preface, ...(device ? { device } : {}) });
      return { ok: true, rev: out.part.rev };
    },

    showApp(a, app) {
      const c = checkProps('app', app);
      if (!c.ok) { core.log.warn('genui: an app card left out', c.error); return false; }
      try {
        // written again in the same reply (made, then changed): one card, as the app is now
        const live = core.chat.currentAgentMessage(a.threadId);
        const i = live?.parts.findIndex((p) => isComponent(p) && p.kind === 'app' && p.props.url === c.props.url) ?? -1;
        if (live && i >= 0) {
          const was = live.parts[i] as unknown as ComponentPart;
          if (was.props.name !== c.props.name || !!was.props.approval !== !!c.props.approval) {
            core.chat.updatePart(a.threadId, live.id, i, partOf({ id: was.id, kind: 'app', status: 'ready', props: c.props, rev: was.rev + 1 }) as unknown as Part);
          }
        } else core.chat.appendPart(a.threadId, partOf({ id: newCardId(), kind: 'app', status: 'ready', props: c.props, rev: 1 }) as unknown as Part);
        return true;
      } catch (e) {
        core.log.warn('genui: an app card could not be shown', e instanceof Error ? e.message : String(e));
        return false;
      }
    },

    takeNote(threadId) {
      const list = notes.get(threadId);
      if (!list?.length) return undefined;
      notes.delete(threadId);
      const byCard = new Map<string, string[]>();
      for (const n of list) byCard.set(n.name, [...(byCard.get(n.name) ?? []), n.line]);
      const each = [...byCard].map(([card, lines]) => `on ${card}: ${lines.join('; ')}`);
      return `[Labib: since your last reply the user changed your cards ${each.join(' | ')}. Their changes are now the card's state (read_component shows it); take them into account.]`;
    },
  };
}

/** The host made from the core's own context (`CoreDeps.genui`): its threads, chat and files, its fetch and log. */
export function genuiFromCore(ctx: { s: Pick<GenuiCore, 'threads' | 'chat' | 'files'>; deps: { fetch?: typeof fetch; systemLanguage?: () => string | undefined }; log: GenuiCore['log'] }): GenuiHostApi {
  const systemLanguage = ctx.deps.systemLanguage;
  return createGenuiHost({ threads: ctx.s.threads, chat: ctx.s.chat, files: ctx.s.files, ...(ctx.deps.fetch ? { fetch: ctx.deps.fetch } : {}), lang: () => cardLangOf(systemLanguage?.()), log: ctx.log });
}
