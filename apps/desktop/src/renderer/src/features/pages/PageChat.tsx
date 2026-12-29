// LABIB: the chat dock in Pages (feedback 2026-12-20 #5), the Dashboard's and Workflows' dock again: with a page open it
// talks in the chat the page was built in, with the agent that built it, so "make the title bigger" changes that page
// (the agent builds it again with show_page; the new version opens in its place as it arrives); on the list it starts a
// new page with the picked agent (Labib first), and the page opens as soon as it is built.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Bot, FileAttachment, Message } from '@appubot/protocol';
import { fileTitle } from '@appubot/chat-core';
import { AppWindow, ArrowUp, ChevronDown, ChevronUp } from '../../components/ui/icons';
import { BotAvatar, Icon, Menu, StatusOrb, Tooltip, cn, type MenuItem } from '../../components/ui';
import { ChatMarkdown } from '../chat/Markdown';
import { openInApp } from '../files/FileViewer';
import { SEND } from '../chat/Composer';
import { BuilderMark } from '../workflows/ChatCursors';
import { rpc } from '../../lib/gateway';
import { toastCallError } from '../../lib/actions';
import { mergeConversation, upsertThread, useStore } from '../../lib/store';
import { t } from '../../lib/i18n';
import '../workflows/workflowChat.css';
import './pages.css';

const STORAGE_PREFIX = 'labib:pages-chat:';
const STICK_PX = 48;

const savedThread = (key: string): string | null => {
  try { return localStorage.getItem(`${STORAGE_PREFIX}${key}`); } catch { return null; }
};
const saveThread = (key: string, threadId: string | null): void => {
  try {
    if (threadId) localStorage.setItem(`${STORAGE_PREFIX}${key}`, threadId);
    else localStorage.removeItem(`${STORAGE_PREFIX}${key}`);
  } catch { /* private window */ }
};

function textOf(m: Message): string {
  const raw = m.parts.map((p) => (p.type === 'text' ? p.text : '')).filter(Boolean).join('\n').trim();
  return raw;
}
const pagesOf = (m: Message): FileAttachment[] => m.parts.flatMap((p) => (p.type === 'page' ? [p.file] : []));

export function PageChat({ page, onPage, onOpenChange }: { page: FileAttachment | null; onPage: (f: FileAttachment) => void; onOpenChange?: (open: boolean) => void }) {
  const bots = useStore((s) => s.bots);
  const threads = useStore((s) => s.threads);
  const officeManagerId = useStore((s) => s.system?.officeManagerId);
  const pageThread = page?.threadId ? threads.find((x) => x.id === page.threadId) : undefined;

  // a page with its chat talks there; otherwise the agent picked, Labib first
  const [pickedBotId, setPickedBotId] = useState<string | null>(null);
  const bot: Bot | undefined = useMemo(() => {
    if (pageThread) return bots.find((b) => b.id === pageThread.botId);
    return (pickedBotId ? bots.find((b) => b.id === pickedBotId) : undefined)
      ?? (officeManagerId ? bots.find((b) => b.id === officeManagerId) : undefined) ?? bots[0];
  }, [bots, pageThread, pickedBotId, officeManagerId]);
  const key = page ? `page:${page.id}:${bot?.id ?? ''}` : `new:${bot?.id ?? ''}`;

  const [open, setOpen] = useState(!!page);
  const [threadId, setThreadId] = useState<string | null>(() => pageThread?.id ?? savedThread(key));
  useEffect(() => { setThreadId(pageThread?.id ?? savedThread(key)); }, [pageThread?.id, key]);
  useEffect(() => { setOpen(!!page); }, [page?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onOpenChange?.(open); }, [open, onOpenChange]);

  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [seen, setSeen] = useState(0);
  const thread = threadId ? threads.find((x) => x.id === threadId) : undefined;
  const convo = useStore((s) => (threadId ? s.convo[threadId] : undefined));
  const messages = useMemo<Message[]>(() => (convo ? convo.ids.map((id) => convo.byId[id]).filter((m): m is Message => !!m) : []), [convo]);
  const working = sending || thread?.status === 'running';

  // the chat's history, once it is open
  const seenPages = useRef(new Set<string>());
  const armed = useRef(false);
  useEffect(() => {
    armed.current = false;
    if (page?.id) seenPages.current.add(page.id);
    for (const m of messages) for (const f of pagesOf(m)) seenPages.current.add(f.id);
  }, [page?.id, threadId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!threadId) return;
    let live = true;
    void rpc('threads.history', { id: threadId, limit: 50 }).then(
      (res) => {
        if (!live) return;
        if (!armed.current) for (const m of res.messages) for (const f of pagesOf(m)) seenPages.current.add(f.id);
        mergeConversation(threadId, res.messages, { newest: true, hasMore: res.hasMore });
      },
      () => { if (live && !pageThread) { setThreadId(null); saveThread(key, null); } },
    );
    return () => { live = false; };
  }, [threadId]); // eslint-disable-line react-hooks/exhaustive-deps

  // a page built after the user sends a message here opens at once (without relying on clock sync with a cloud computer)
  useEffect(() => {
    if (!armed.current) {
      for (const m of messages) for (const f of pagesOf(m)) seenPages.current.add(f.id);
      return;
    }
    const arrived: { f: FileAttachment; createdAt: number }[] = [];
    for (const m of messages) {
      if (m.role !== 'agent') continue;
      for (const f of pagesOf(m)) {
        if (f.id === page?.id || seenPages.current.has(f.id)) continue;
        seenPages.current.add(f.id);
        if (f.inPages === false) continue; // a visual answer of the same chat (feedback 2026-12-28 #5)
        arrived.push({ f, createdAt: m.createdAt });
      }
    }
    const latest = arrived.at(-1);
    if (!latest) return;
    if (!page) saveThread(key, null);
    onPage({ ...latest.f, ...(threadId ? { threadId } : {}), createdAt: latest.f.createdAt ?? latest.createdAt });
  }, [messages, page, key, threadId, onPage]);

  const replies = useMemo(() => messages.filter((m) => m.role === 'agent').length, [messages]);
  useEffect(() => { if (open) setSeen(replies); }, [open, replies]);
  const unread = open ? 0 : Math.max(0, replies - seen);

  const log = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  useLayoutEffect(() => {
    const el = log.current;
    if (open && el && stick.current) el.scrollTop = el.scrollHeight;
  }, [open, messages.length, messages[messages.length - 1]?.parts.length, working]);

  const field = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [draft, open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) requestAnimationFrame(() => field.current?.focus());
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || !bot || working) return;
    setDraft('');
    setSending(true);
    try {
      let tid = threadId;
      if (!tid || !threads.some((x) => x.id === tid)) {
        const created = await rpc('threads.create', { botId: bot.id, title: page ? fileTitle(page) : t('labib.pages.chat.newTitle') });
        upsertThread(created);
        tid = created.id;
        setThreadId(tid);
        saveThread(key, tid);
      }
      if (page?.id) seenPages.current.add(page.id);
      for (const m of messages) for (const f of pagesOf(m)) seenPages.current.add(f.id);
      armed.current = true;
      // which page, and how a change reaches it, go to the agent as Labib's note (`pages`): the chat keeps only the words
      await rpc('chat.send', { botId: bot.id, threadId: tid, text, pages: page ? { title: fileTitle(page) } : {} });
    } catch (e) {
      setDraft(text);
      toastCallError(e, t('labib.pages.chat.failed'));
    } finally {
      setSending(false);
    }
  };

  const stop = () => { if (threadId) void rpc('chat.cancel', { threadId }).catch(() => undefined); };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  // LABIB: each agent with its avatar (feedback 2026-12-21 #4)
  const agents: MenuItem[] = bots.map((b) => ({ label: b.name, leading: <BotAvatar bot={b} size={16} still />, radio: true, checked: b.id === bot?.id, onSelect: () => setPickedBotId(b.id) }));
  const minimized = !open;
  const shown = messages.filter((m) => textOf(m).length > 0 || pagesOf(m).length > 0);
  const canSend = !!bot && !!draft.trim() && !working;
  const heading = page ? fileTitle(page) : t('labib.pages.chat.newTitle');

  return (
    <section
      className="wf-chat pages-chat-dock"
      data-hud
      data-minimized={minimized ? '' : undefined}
      aria-label={t('labib.pages.chat.title')}
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.defaultPrevented || minimized) return;
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }}
    >
      <div className="wf-chat-in">
        <header className="wf-chat-head" onClick={minimized ? toggle : undefined}>
          {minimized ? (bot ? <BotAvatar bot={bot} size={20} still /> : <BuilderMark className="wf-chat-mark" />) : null}
          <div className="wf-chat-title">
            {/* LABIB: closed, it says what it does; open, the page's name (feedback 2026-12-29 #4) */}
            <strong dir="auto">{minimized ? t(page ? 'labib.dock.page.edit' : 'labib.dock.page.build') : heading}</strong>
            {working ? (
              <span className="wf-chat-status" role="status">
                <StatusOrb state="working" size={12} />
                <span dir="auto" className="pages-chat-agent-name">{bot?.name ?? ''}</span>
              </span>
            ) : !minimized && bot ? (
              pageThread || bots.length < 2 ? (
                <span className="pages-chat-agent"><BotAvatar bot={bot} size={15} still /><span dir="auto" className="pages-chat-agent-name">{bot.name}</span></span>
              ) : (
                <Menu
                  align="start"
                  items={agents}
                  trigger={(p) => (
                    <button type="button" {...p} aria-label={t('labib.pages.chat.agent')} className="pages-chat-agent-btn">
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
          <button
            type="button"
            className="wf-chat-chevron"
            aria-expanded={!minimized}
            aria-label={minimized ? t(page ? 'labib.dock.page.edit' : 'labib.dock.page.build') : t('workflows.chat.minimise')}
            onClick={(e) => { e.stopPropagation(); toggle(); }}
          >
            <Icon icon={minimized ? ChevronUp : ChevronDown} size={16} />
          </button>
        </header>

        <div ref={log} className="wf-chat-log" onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX; }}>
          {!bot ? (
            <p className="wf-chat-empty">{t('labib.pages.chat.noAgent')}</p>
          ) : !shown.length ? (
            <p className="wf-chat-empty">{page ? t('labib.pages.chat.emptyPage', { name: fileTitle(page) }) : t('labib.pages.chat.emptyNew')}</p>
          ) : (
            <div className="wf-chat-log-in">
              {shown.map((m) => {
                const own = m.role === 'user';
                const text = textOf(m);
                const built = own ? [] : pagesOf(m);
                return (
                  <div key={m.id} className="wf-chat-entry" data-own={own ? '' : undefined}>
                    <div className="wf-chat-bubble" data-own={own ? '' : undefined}>
                      {text ? <ChatMarkdown text={text} streaming={m.status === 'streaming'} variant={own ? 'user' : 'assistant'} className="wf-chat-md" /> : null}
                      {built.map((f) => (
                        <button key={f.id} type="button" className="pages-chat-open" onClick={() => (f.inPages === false ? openInApp(f) : onPage({ ...f, ...(threadId ? { threadId } : {}) }))}>
                          <Icon icon={AppWindow} size={13} />
                          <span dir="auto" className="truncate">{fileTitle(f)}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              {working ? (
                <div className="wf-chat-entry"><div className="wf-chat-bubble"><span className="wf-chat-dots" aria-hidden><i /><i /><i /></span></div></div>
              ) : null}
            </div>
          )}
        </div>

        <div className="wf-chat-composer">
          <form className="wf-chat-form pages-chat-form" onSubmit={(e) => { e.preventDefault(); void send(); }}>
            <textarea
              ref={field}
              rows={1}
              dir="auto"
              value={draft}
              disabled={!bot}
              placeholder={page ? t('labib.pages.chat.placeholderPage') : t('labib.pages.chat.placeholderNew')}
              aria-label={t('labib.pages.chat.title')}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKeyDown}
              className="wf-chat-field"
            />
            {working ? (
              <Tooltip label={t('workflows.chat.stop')} side="top">
                <button type="button" aria-label={t('workflows.chat.stop')} onClick={stop} className={cn(SEND, 'wf-chat-send size-7')}>
                  <span aria-hidden className="block size-2.5 rounded-[2px] bg-current" />
                </button>
              </Tooltip>
            ) : (
              <button type="submit" aria-label={t('workflows.chat.send')} disabled={!canSend} className={cn(SEND, 'wf-chat-send size-7')}>
                <Icon icon={ArrowUp} size={15} />
              </button>
            )}
          </form>
        </div>
      </div>
    </section>
  );
}
