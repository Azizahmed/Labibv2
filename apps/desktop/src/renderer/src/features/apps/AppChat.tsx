// LABIB: the chat dock on Jadawel's page (the owner, 2026-12-31), as Pages and the Dashboard have one: on the list it asks
// an agent for a new app, which is drawn as it is built (AppBuilding) and opens in its place; with an app open it changes
// that app, whose page follows each save by itself. It talks in the chat the app was made in.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Bot, Message } from '@appubot/protocol';
import { aboutApp, buildingOf, builtApps, type BuildState, type Building, type BuiltApp, type OpenApp } from '@labib/ui/jadawel';
import { AppWindow, ArrowUp, ChevronDown, ChevronUp } from '../../components/ui/icons';
import { BotAvatar, Icon, Menu, StatusOrb, Tooltip, cn, type MenuItem } from '../../components/ui';
import { toastCallError } from '../../lib/actions';
import { rpc } from '../../lib/gateway';
import { useT } from '../../lib/i18n';
import { mergeConversation, upsertThread, useStore } from '../../lib/store';
import { SEND } from '../chat/Composer';
import { ChatMarkdown } from '../chat/Markdown';
import { BuilderMark } from '../workflows/ChatCursors';
import { AskApprovals, AskCard, openQuestion, openQuestions } from '../workflows/steps/StepAsks';
import { openApp, showBuilt, useMadeApps } from './madeApps';
import '../workflows/workflowChat.css';
import '../pages/pages.css';
import './appChat.css';

const STICK_PX = 48;
const NONE: readonly Message[] = [];

/**
 * What was said about an app: its chat (the one it was made in, or was last talked about in) and the messages sent from
 * here, as an agent's one chat holds other work too. `NEW`: the one on the list, until its app is there.
 */
interface Said { thread: string; asked: string[] }
const STORAGE_PREFIX = 'labib:app-chat:';
const NEW = 'new';
const ASKED_KEPT = 50;
function savedTalk(key: string): Said | null {
  try {
    const v = JSON.parse(localStorage.getItem(STORAGE_PREFIX + key) ?? 'null') as Partial<Said> | null;
    return v && typeof v.thread === 'string' && Array.isArray(v.asked) ? { thread: v.thread, asked: v.asked } : null;
  } catch { return null; } // private window, or not ours
}
function saveTalk(key: string, said: Said | null): void {
  try {
    if (said) localStorage.setItem(STORAGE_PREFIX + key, JSON.stringify(said));
    else localStorage.removeItem(STORAGE_PREFIX + key);
  } catch { /* private window */ }
}
/** `key`'s talk, opened from its card in `fromChat`: that chat, with what was asked there from here */
function talkAt(key: string, fromChat?: string): Said | null {
  const saved = savedTalk(key);
  return fromChat && saved?.thread !== fromChat ? { thread: fromChat, asked: [] } : saved;
}

const textOf = (m: Message): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).filter(Boolean).join('\n').trim();
const failureOf = (m: Message): string => m.parts.flatMap((p) => (p.type === 'system' && p.level === 'error' ? [p.text] : [])).join('\n');

export interface AppTalk {
  bot?: Bot; bots: readonly Bot[]; pick: (id: string) => void;
  threadId: string | null; messages: readonly Message[]; working: boolean;
  send: (text: string) => Promise<boolean>; stop: () => void;
  /** a new app being watched: how far it is, how it goes, and the app once it is there (a browser opens it with a press) */
  building: { at: Building; state: BuildState; app?: BuiltApp } | null;
}

/** What is said about `app`, or about a new one, and what came of it. `shown`: the page is on screen. */
export function useAppTalk(app: (OpenApp & { fromChat?: string }) | null, shown: boolean): AppTalk {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const threads = useStore((s) => s.threads);
  const officeManagerId = useStore((s) => s.system?.officeManagerId);
  const pending = useStore((s) => s.pendingPermissions);
  const asked = useMadeApps((s) => s.asked);
  const key = app?.url ?? NEW;
  const [saved, setSaved] = useState<{ key: string; said: Said | null }>(() => ({ key, said: talkAt(key, app?.fromChat) }));
  const at = useMemo(() => (saved.key === key ? saved.said : talkAt(key, app?.fromChat)), [saved, key, app?.fromChat]);
  const keep = (k: string, said: Said | null) => { saveTalk(k, said); setSaved({ key: k, said }); };
  const thread = at ? threads.find((x) => x.id === at.thread) : undefined;
  const threadId = thread?.id ?? null;
  const [picked, pick] = useState<string | null>(null);
  const bot = useMemo(() => {
    const by = (id?: string | null) => (id ? bots.find((b) => b.id === id) : undefined);
    return by(thread?.botId) ?? by(picked) ?? by(officeManagerId) ?? bots[0];
  }, [bots, thread?.botId, picked, officeManagerId]);
  const convo = useStore((s) => (threadId ? s.convo[threadId] : undefined));
  const all = useMemo(() => (convo ? convo.ids.flatMap((id) => convo.byId[id] ?? []) : NONE), [convo]);
  const mine = asked && asked.threadId === threadId ? asked : null;
  const messages = useMemo(() => {
    // one just sent shows before the computer has said which it is
    const before = mine && new Set(mine.messages);
    return aboutApp(all, new Set([...(at?.asked ?? []), ...(before ? all.filter((m) => !before.has(m.id)).map((m) => m.id) : [])]), app?.url);
  }, [all, at, mine, app?.url]);
  const [sending, setSending] = useState(false);
  const working = sending || thread?.status === 'running';

  useEffect(() => {
    if (!threadId) return;
    let live = true;
    void rpc('threads.history', { id: threadId, limit: 50 }).then(
      (r) => { if (live) mergeConversation(threadId, r.messages, { newest: true, hasMore: r.hasMore }); },
      () => { if (live && !app?.fromChat) keep(key, null); },
    );
    return () => { live = false; };
  }, [threadId]); // eslint-disable-line react-hooks/exhaustive-deps

  // an app this chat made or turned to since it was asked opens here, with the chat it was made in
  const latest = useMemo(() => {
    const made = builtApps(messages);
    return (mine ? made.filter((x) => !mine.cards.includes(x.cardId)) : app ? [] : made).at(-1);
  }, [messages, mine, app]);
  useEffect(() => {
    if (!latest || !threadId || latest.url === app?.url) return;
    if (mine?.watching || (mine && app)) {
      if (!shown) return; // it waits for the person to come back to the page
      const said = { thread: threadId, asked: at?.asked ?? [] };
      saveTalk(latest.url, said);
      if (!app) saveTalk(NEW, null);
      setSaved({ key: latest.url, said });
      showBuilt(latest);
    } else if (!app && !working) {
      // made while the person was elsewhere: it is in the list, and the next one starts afresh
      saveTalk(latest.url, { thread: threadId, asked: at?.asked ?? [] });
      keep(NEW, null);
      useMadeApps.setState({ asked: null });
    }
  }, [latest?.cardId, latest?.url, threadId, app?.url, shown, working, mine?.watching]); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (text: string): Promise<boolean> => {
    if (!bot || working) return false;
    setSending(true);
    try {
      let id = threadId;
      if (!id) {
        const made = await rpc('threads.create', { botId: bot.id, ...(app ? { title: app.name } : {}) });
        upsertThread(made);
        id = made.id;
        // what else is in that chat is not about this app
        const old = await rpc('threads.history', { id, limit: 50 });
        mergeConversation(id, old.messages, { newest: true, hasMore: old.hasMore });
        keep(key, { thread: id, asked: [] });
      }
      const there = useStore.getState().convo[id];
      const before = there ? there.ids.flatMap((x) => there.byId[x] ?? []) : [];
      useMadeApps.setState({ asked: { threadId: id, messages: before.map((m) => m.id), cards: builtApps(before).map((x) => x.cardId), watching: !app } });
      // which app, and that they watch it, go to the agent as Labib's note: the chat keeps only the words
      const { userMessage } = await rpc('chat.send', { botId: bot.id, threadId: id, text, madeApp: app ? { name: app.name, url: app.url } : {} });
      keep(key, { thread: id, asked: [...(at?.asked ?? []), userMessage.id].slice(-ASKED_KEPT) });
      return true;
    } catch (e) {
      useMadeApps.setState({ asked: null });
      toastCallError(e, t('labib.jadawel.chat.failed'));
      return false;
    } finally { setSending(false); }
  };

  const building = useMemo<AppTalk['building']>(() => {
    if (app || !mine?.watching) return null;
    const since = messages.filter((m) => !mine.messages.includes(m.id));
    const last = since.at(-1);
    const waits = openQuestions(since).length > 0 || pending.some((p) => p.threadId === threadId) || (!working && last?.role === 'agent' && last.status !== 'streaming');
    return { at: buildingOf(since), state: latest && !working ? 'ready' : waits ? 'waiting' : 'working', ...(latest ? { app: latest } : {}) };
  }, [app, mine, messages, pending, threadId, working, latest]);

  return { bot, bots, pick, threadId, messages, working, send, stop: () => { if (threadId) void rpc('chat.cancel', { threadId }).catch(() => undefined); }, building };
}

/** What the dock does, on the top bar while an app fills the page: an app is drawn over everything under it. */
export function AppChatButton({ talk }: { talk: AppTalk }) {
  const t = useT();
  return (
    <button type="button" className="apps-chat-button no-drag" onClick={() => useMadeApps.setState({ chat: true })}>
      {talk.working ? <StatusOrb state="working" size={12} /> : talk.bot ? <BotAvatar bot={talk.bot} size={18} still /> : null}
      <span>{t('labib.jadawel.chat.edit')}</span>
    </button>
  );
}

export function AppChat({ app, talk }: { app: OpenApp | null; talk: AppTalk }) {
  const t = useT();
  const { bot, bots, messages, working, threadId } = talk;
  const open = useMadeApps((s) => s.chat);
  const given = useMadeApps((s) => s.draft);
  const pending = useStore((s) => s.pendingPermissions);
  const [draft, setDraft] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);
  const focus = () => requestAnimationFrame(() => field.current?.focus());
  useEffect(() => {
    if (given === null) return;
    // after what is already typed there
    setDraft((d) => (d.trim() ? `${d.trimEnd()}\n\n${given}` : given));
    useMadeApps.setState({ draft: null });
    focus();
  }, [given]);
  const setOpen = (next: boolean) => {
    // back to the app being built, from the list
    useMadeApps.setState((s) => ({ chat: next, ...(next && !app && s.asked && working ? { asked: { ...s.asked, watching: true } } : {}) }));
    if (next) focus();
  };

  const [seen, setSeen] = useState(0);
  const replies = messages.filter((m) => m.role === 'agent').length;
  useEffect(() => { if (open) setSeen(replies); }, [open, replies]);
  const unread = open ? 0 : Math.max(0, replies - seen);

  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = log.current;
    if (open && el && stick.current) el.scrollTop = el.scrollHeight;
  }, [open, messages.length, messages[messages.length - 1]?.parts.length, working]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [draft, open]);

  const send = async () => {
    const text = draft.trim();
    if (!text || !bot || working) return;
    setDraft('');
    stick.current = true;
    if (!(await talk.send(text))) setDraft(text);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); }
  };

  const minimized = !open;
  if (minimized && app) return null; // AppChatButton, on the bar
  const label = t(app ? 'labib.jadawel.chat.edit' : 'labib.jadawel.chat.build');
  const agents: MenuItem[] = bots.map((b) => ({ label: b.name, leading: <BotAvatar bot={b} size={16} still />, radio: true, checked: b.id === bot?.id, onSelect: () => talk.pick(b.id) }));
  const asks = pending.filter((p) => p.threadId === threadId);
  // the app on screen needs no way to it
  const others = (m: Message) => builtApps([m]).filter((x) => x.url !== app?.url);
  const shown = messages.filter((m) => textOf(m) || failureOf(m) || others(m).length || m.parts.some(openQuestion));
  const canSend = !!bot && !!draft.trim() && !working;

  return (
    <section
      className="wf-chat pages-chat-dock"
      data-hud
      data-minimized={minimized ? '' : undefined}
      aria-label={t('labib.jadawel.chat.title')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || minimized) return;
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <div className="wf-chat-in">
        <header className="wf-chat-head" onClick={minimized ? () => setOpen(true) : undefined}>
          {minimized ? (bot ? <BotAvatar bot={bot} size={20} still /> : <BuilderMark className="wf-chat-mark" />) : null}
          <div className="wf-chat-title">
            <strong dir="auto">{minimized ? label : app?.name ?? t('labib.jadawel.build.new')}</strong>
            {working ? (
              <span className="wf-chat-status" role="status"><StatusOrb state="working" size={12} /><span dir="auto" className="pages-chat-agent-name">{bot?.name ?? ''}</span></span>
            ) : !minimized && bot ? (
              threadId || bots.length < 2 ? (
                <span className="pages-chat-agent"><BotAvatar bot={bot} size={15} still /><span dir="auto" className="pages-chat-agent-name">{bot.name}</span></span>
              ) : (
                <Menu
                  align="start"
                  items={agents}
                  trigger={(p) => (
                    <button type="button" {...p} aria-label={t('labib.jadawel.chat.agent')} className="pages-chat-agent-btn">
                      <BotAvatar bot={bot} size={15} still />
                      <span dir="auto" className="pages-chat-agent-name">{bot.name}</span>
                      <Icon icon={ChevronDown} size={12} className="shrink-0 opacity-70" />
                    </button>
                  )}
                />
              )
            ) : null}
          </div>
          {minimized && unread > 0 && !working ? <span className="wf-chat-badge">{unread}</span> : null}
          <button type="button" className="wf-chat-chevron" aria-expanded={!minimized} aria-label={minimized ? label : t('workflows.chat.minimise')} onClick={(e) => { e.stopPropagation(); setOpen(minimized); }}>
            <Icon icon={minimized ? ChevronUp : ChevronDown} size={16} />
          </button>
        </header>

        <div ref={log} className="wf-chat-log" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX; }}>
          {!bot ? <p className="wf-chat-empty">{t('labib.jadawel.chat.noAgent')}</p>
            : !shown.length && !working ? <p className="wf-chat-empty">{app ? t('labib.jadawel.chat.emptyApp', { name: `⁨${app.name}⁩` }) : t('labib.jadawel.chat.emptyNew')}</p>
              : (
                <div className="wf-chat-log-in">
                  {shown.map((m) => {
                    const own = m.role === 'user';
                    const text = textOf(m), failed = failureOf(m), made = others(m);
                    return (
                      <div key={m.id} className="wf-chat-entry" data-own={own ? '' : undefined}>
                        {text || made.length ? (
                          <div className="wf-chat-bubble" data-own={own ? '' : undefined}>
                            {text ? <ChatMarkdown text={text} streaming={m.status === 'streaming'} variant={own ? 'user' : 'assistant'} className="wf-chat-md" /> : null}
                            {made.map((x) => (
                              <button key={x.cardId} type="button" className="pages-chat-open" onClick={() => openApp(x, threadId ?? undefined)}>
                                <Icon icon={AppWindow} size={13} /><span dir="auto" className="truncate">{x.name}</span>
                              </button>
                            ))}
                          </div>
                        ) : null}
                        {m.parts.filter(openQuestion).map((q) => <div key={q.questionId} className="wf-chat-ask"><AskCard part={q} bot={bot} expired={m.status !== 'streaming'} /></div>)}
                        {failed ? <p className="wf-chat-failed" role="alert">{failed}</p> : null}
                      </div>
                    );
                  })}
                  {working ? <div className="wf-chat-entry"><div className="wf-chat-bubble"><span className="wf-chat-dots" aria-hidden><i /><i /><i /></span></div></div> : null}
                </div>
              )}
        </div>

        {asks.length && !minimized ? <div className="wf-chat-approval"><AskApprovals requests={asks} bot={bot} /></div> : null}
        <div className="wf-chat-composer">
          <form className="wf-chat-form pages-chat-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <textarea
              ref={field} rows={1} dir="auto" value={draft} disabled={!bot} className="wf-chat-field"
              placeholder={t(app ? 'labib.jadawel.chat.placeholderApp' : 'labib.jadawel.chat.placeholderNew')} aria-label={t('labib.jadawel.chat.title')}
              onChange={(e) => setDraft(e.target.value)} onKeyDown={onKeyDown}
            />
            {working ? (
              <Tooltip label={t('workflows.chat.stop')} side="top">
                <button type="button" aria-label={t('workflows.chat.stop')} onClick={talk.stop} className={cn(SEND, 'wf-chat-send size-7')}><span aria-hidden className="block size-2.5 rounded-[2px] bg-current" /></button>
              </Tooltip>
            ) : (
              <button type="submit" aria-label={t('workflows.chat.send')} disabled={!canSend} className={cn(SEND, 'wf-chat-send size-7')}><Icon icon={ArrowUp} size={15} /></button>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
