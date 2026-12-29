// Floating agent chat dock on the Dashboard page (mirrors Workflows' WorkflowChatDock): lets the user ask any
// agent to build, update, or remove cards directly on the active dashboard board without leaving the Dashboard page.
// LABIB: on the list of dashboards (`board` null) it asks for a new one, which opens as soon as the agent made it; closed,
// it says what it does, and once open it has the dashboard's name (feedback 2026-12-29 #4, #5).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import type { Bot, DashboardBoard, Message } from '@appubot/protocol';
import { ArrowUp, ChevronDown, ChevronUp } from '../../components/ui/icons';
import { BotAvatar, Icon, Menu, StatusOrb, Tooltip, cn, type MenuItem } from '../../components/ui';
import { ChatMarkdown } from '../chat/Markdown';
import { SEND } from '../chat/Composer';
import { BuilderMark } from '../workflows/ChatCursors';
import { rpc } from '../../lib/gateway';
import { toastCallError } from '../../lib/actions';
import { mergeConversation, upsertThread, useStore } from '../../lib/store';
import { useDashboardNav } from './dashboardNav'; // LABIB
import { useT } from '../../lib/i18n';
import '../workflows/workflowChat.css';

const CONTEXT_RE = /^\[Dashboard context:[^\]]*\]\s*\n\n/;
const STORAGE_PREFIX = 'appubot:dash-chat:';
const STICK_PX = 48;

const readSavedThread = (boardId: string, botId: string): string | null => {
  try { return localStorage.getItem(`${STORAGE_PREFIX}${boardId}:${botId}`); } catch { return null; }
};
const writeSavedThread = (boardId: string, botId: string, threadId: string): void => {
  try { localStorage.setItem(`${STORAGE_PREFIX}${boardId}:${botId}`, threadId); } catch { /* ignore */ }
};

function textOf(m: Message): string {
  const raw = m.parts
    .map((p) => (p.type === 'text' ? p.text : ''))
    .filter(Boolean)
    .join('\n')
    .trim();
  return m.role === 'user' ? raw.replace(CONTEXT_RE, '') : raw;
}

/** what the chat on the list is kept under, until its dashboard is there */
const NEW = 'new';

export function DashboardChat({ board, boards, loaded, onBoard }: {
  board: DashboardBoard | null;
  /** the dashboards there are (once `loaded`), to see the one asked for here arrive */
  boards: readonly DashboardBoard[]; loaded: boolean; onBoard: (id: string) => void;
}) {
  const t = useT();
  const key = board?.id ?? NEW;
  const bots = useStore((s) => s.bots);
  const officeManagerId = useStore((s) => s.system?.officeManagerId);
  const threads = useStore((s) => s.threads);

  // a dashboard just built from the list's chat keeps that chat open: its agent is still at work on it
  const [open, setOpen] = useState(() => !!board && useDashboardNav.getState().talking === board.id);
  const [pickedBotId, setPickedBotId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  const [seenCount, setSeenCount] = useState(0);

  const bot: Bot | undefined = useMemo(() => {
    if (pickedBotId) {
      const found = bots.find((b) => b.id === pickedBotId);
      if (found) return found;
    }
    if (officeManagerId) {
      const mgr = bots.find((b) => b.id === officeManagerId);
      if (mgr) return mgr;
    }
    return bots[0];
  }, [bots, pickedBotId, officeManagerId]);

  const [threadId, setThreadId] = useState<string | null>(() => (bot ? readSavedThread(key, bot.id) : null));
  const convo = useStore((s) => (threadId ? s.convo[threadId] : undefined));

  // Sync saved thread whenever the active dashboard board or chosen agent changes
  useEffect(() => {
    setThreadId(bot ? readSavedThread(key, bot.id) : null);
  }, [key, bot?.id]);

  const thread = useMemo(() => (threadId ? threads.find((x) => x.id === threadId) : undefined), [threads, threadId]);
  const messages = useMemo<Message[]>(
    () => (convo ? convo.ids.map((id) => convo.byId[id]).filter((m): m is Message => !!m) : []),
    [convo],
  );
  const working = sending || thread?.status === 'running';

  // Load history for the board's saved thread when opened
  useEffect(() => {
    if (!open || !threadId) return;
    let live = true;
    void rpc('threads.history', { id: threadId, limit: 50 }).then(
      (res) => { if (live) mergeConversation(threadId, res.messages, { newest: true, hasMore: res.hasMore }); },
      () => {
        // Stale thread id (e.g. deleted): clear it cleanly so the next message starts fresh
        if (live && bot) {
          setThreadId(null);
          try { localStorage.removeItem(`${STORAGE_PREFIX}${key}:${bot.id}`); } catch { /* ignore */ }
        }
      },
    );
    return () => { live = false; };
  }, [open, threadId, key, bot?.id]);

  // LABIB: a dashboard that appears after a message was sent from the list is the one asked for: it opens, with this chat
  const known = useRef<Set<string> | null>(null);
  const asked = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    const before = known.current;
    known.current = new Set(boards.map((b) => b.id));
    if (board || !before || !asked.current || !threadId || !bot) return;
    const made = boards.find((b) => !before.has(b.id));
    if (!made) return;
    asked.current = false;
    writeSavedThread(made.id, bot.id, threadId);
    try { localStorage.removeItem(`${STORAGE_PREFIX}${NEW}:${bot.id}`); } catch { /* ignore */ }
    onBoard(made.id);
  }, [boards, loaded, board, threadId, bot, onBoard]);

  // Unread counter while collapsed
  const assistantCount = useMemo(() => messages.filter((m) => m.role === 'agent').length, [messages]);
  useEffect(() => {
    if (open) setSeenCount(assistantCount);
  }, [open, assistantCount]);
  const unread = open ? 0 : Math.max(0, assistantCount - seenCount);

  // Auto-scroll log to bottom while open and near the bottom
  const logRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);
  useLayoutEffect(() => {
    const el = logRef.current;
    if (open && el && stickRef.current) el.scrollTop = el.scrollHeight;
  }, [open, messages.length, messages[messages.length - 1]?.parts.length, working]);

  // Auto-grow composer textarea
  const fieldRef = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const el = fieldRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 132)}px`;
  }, [draft, open]);

  const toggle = () => {
    const next = !open;
    setOpen(next);
    if (next) requestAnimationFrame(() => fieldRef.current?.focus());
  };

  const send = async () => {
    const text = draft.trim();
    if (!text || !bot || working) return;
    setDraft('');
    setSending(true);
    try {
      let tid = threadId;
      if (!tid || !threads.some((x) => x.id === tid)) {
        const created = await rpc('threads.create', { botId: bot.id, title: board ? `${t('dashboard.title')}: ${board.name}` : t('dashboard.newBoard') });
        upsertThread(created);
        tid = created.id;
        setThreadId(tid);
        writeSavedThread(key, bot.id, tid);
      }
      if (!board) asked.current = true;
      const prompt = !board
        ? `[Dashboard context: the user is on the list of their dashboards and wants a new one. Make it with dashboard_create, named in the user's language, then add its cards with dashboard_set_card and the board_id it gives. Change one they already have only if they name it.]\n\n${text}`
        : `[Dashboard context: board "${board.name}", board_id="${board.id}". Use dashboard_list_cards(board_id="${board.id}") and dashboard_set_card(board_id="${board.id}", ...) to add, update, or remove cards on this dashboard.]\n\n${text}`;
      await rpc('chat.send', { botId: bot.id, threadId: tid, text: prompt });
    } catch (e) {
      setDraft(text);
      toastCallError(e, t('dashboard.changeFailed'));
    } finally {
      setSending(false);
    }
  };

  const stop = () => {
    if (!threadId) return;
    void rpc('chat.cancel', { threadId }).catch(() => undefined);
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      void send();
    }
  };

  const botMenuItems: MenuItem[] = bots.map((b) => ({
    label: b.name,
    radio: true,
    checked: b.id === bot?.id,
    onSelect: () => setPickedBotId(b.id),
  }));

  const minimized = !open;
  const visibleMessages = messages.filter((m) => textOf(m).length > 0);
  const canSend = !!bot && !!draft.trim() && !working;

  return (
    <section
      className="wf-chat dash-chat-dock"
      data-hud
      data-minimized={minimized ? '' : undefined}
      aria-label={t('dashboard.chat.title')}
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
            <strong dir="auto">{minimized ? t(board ? 'labib.dock.dashboard.edit' : 'labib.dock.dashboard.build') : board?.name ?? t('dashboard.newBoard')}</strong>
            {working ? (
              <span className="wf-chat-status" role="status">
                <StatusOrb state="working" size={12} />
                <span className="truncate">{bot?.name ?? t('dashboard.chat.title')}</span>
              </span>
            ) : !minimized && bot ? (
              <Menu
                align="start"
                items={botMenuItems}
                trigger={(p) => (
                  <button type="button" {...p} aria-label={t('dashboard.chat.agent')} className="dash-chat-agent-btn">
                    <BotAvatar bot={bot} size={15} still />
                    <span dir="auto" className="truncate">{bot.name}</span>
                    {bots.length > 1 ? <Icon icon={ChevronDown} size={12} className="shrink-0 opacity-70" /> : null}
                  </button>
                )}
              />
            ) : null}
          </div>
          {minimized && unread > 0 && !working ? <span className="wf-chat-badge">{unread}</span> : null}
          <button
            type="button"
            className="wf-chat-chevron"
            aria-expanded={!minimized}
            aria-label={minimized ? t(board ? 'labib.dock.dashboard.edit' : 'labib.dock.dashboard.build') : t('workflows.chat.minimise')}
            onClick={(e) => { e.stopPropagation(); toggle(); }}
          >
            <Icon icon={minimized ? ChevronUp : ChevronDown} size={16} />
          </button>
        </header>

        <div
          ref={logRef}
          className="wf-chat-log"
          onScroll={(e) => {
            const el = e.currentTarget;
            stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < STICK_PX;
          }}
        >
          {!bot ? (
            <p className="wf-chat-empty">{t('dashboard.chat.noAgent')}</p>
          ) : !visibleMessages.length ? (
            <p className="wf-chat-empty">{board ? t('dashboard.chat.empty', { name: board.name }) : t('labib.dash.chatEmpty')}</p>
          ) : (
            <div className="wf-chat-entries">
              {visibleMessages.map((m) => {
                const own = m.role === 'user';
                const text = textOf(m);
                return (
                  <div key={m.id} className="wf-chat-entry" data-own={own ? '' : undefined}>
                    <div className="wf-chat-bubble" data-own={own ? '' : undefined}>
                      <ChatMarkdown text={text} streaming={m.status === 'streaming'} variant={own ? 'user' : 'assistant'} className="wf-chat-md" />
                    </div>
                  </div>
                );
              })}
              {working ? (
                <div className="wf-chat-entry">
                  <div className="wf-chat-bubble">
                    <span className="wf-chat-dots" aria-hidden><i /><i /><i /></span>
                  </div>
                </div>
              ) : null}
            </div>
          )}
        </div>

        <div className="wf-chat-composer">
          <form
            className="wf-chat-box"
            onSubmit={(e) => { e.preventDefault(); void send(); }}
          >
            <textarea
              ref={fieldRef}
              rows={1}
              value={draft}
              disabled={!bot}
              placeholder={t(board ? 'dashboard.chat.placeholder' : 'labib.dash.chatPlaceholder')}
              aria-label={t(board ? 'dashboard.chat.placeholder' : 'labib.dash.chatPlaceholder')}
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
