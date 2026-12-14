// LABIB: the call's canvas, under the bot's orb: what the bot builds while you talk (callCanvas.ts `canvasItems`), each
// drawn by the chat's own component (CardPart for a table, a chart or an option card with Approve and Reject, whose
// presses go back to the bot as `chat.ui`; McpAppCard, PagePart, FormCard, QuestionCard), then every approval of the
// bot (ApprovalBar). Oldest first; a new one scrolls into view unless you have scrolled up to an older one, when a
// "Newest" pill takes you there. A reply the voice couldn't speak (signed out, the minutes ran out, the voice can't be
// reached) is written out here in full with why in one line, so the call goes on by reading. Before the first card: a quiet sketch of what can appear. One column as wide as a card
// (genui.css: 620px), so the cards and the approvals line up.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { Bot, PermissionRequest } from '@appubot/protocol';
import { t } from '@appubot/chat-core';
import { McpAppCard } from '@labib/ui/McpAppCard';
import { ArrowDown, AudioLines, Check, X } from '../../components/ui/icons';
import { Icon, cn } from '../../components/ui';
import { useStore } from '../../lib/store';
import { useLocale } from '../../lib/i18n';
import { ApprovalBar } from '../chat/ApprovalBar';
import { CardPart } from '../chat/CardPart';
import { ChatMarkdown } from '../chat/Markdown';
import { FormCard } from '../chat/FormCard';
import { PagePart } from '../chat/PagePart';
import { QuestionCard } from '../chat/QuestionCard';
import { mcpAppsBridge } from '../chat/mcpAppsBridge';
import { callCutoff, canvasItems, isUnspoken, type CanvasItem, type UnspokenItem } from './callCanvas';
import { useVoiceState } from './useVoiceConversation';

/** how close to the end still counts as following the newest card (px) */
const NEAR_END = 64;
/** the room left above a card scrolled to (px) */
const ABOVE = 12;

const NO_ITEMS: CanvasItem[] = [];

/**
 * The cards of the call in this chat. Where the call begins is taken once per chat: in the chat the call opened on, as
 * soon as its newest messages are in (`loaded`), so a history that arrives later is not taken for new cards; in a chat
 * the call made with its first message, from nothing.
 */
function useCanvas(threadId: string | undefined): CanvasItem[] {
  const conv = useStore((s) => (threadId ? s.convo[threadId] : undefined));
  const messages = useMemo(() => (conv ? conv.ids.map((id) => conv.byId[id]!).filter(Boolean) : []), [conv]);
  const [start] = useState(() => ({ thread: threadId, cutoffs: new Map<string, number>() }));
  if (threadId && !start.cutoffs.has(threadId)) {
    if (threadId !== start.thread) start.cutoffs.set(threadId, 0);
    else if (conv?.loaded) start.cutoffs.set(threadId, callCutoff(messages));
  }
  const from = threadId ? start.cutoffs.get(threadId) : 0;
  const unspoken = useVoiceState((s) => s.unspoken);
  return useMemo(() => (from === undefined ? NO_ITEMS : canvasItems(messages, from, unspoken)), [messages, from, unspoken]);
}

/** A reply the voice couldn't speak: why, in one line, then the whole reply as the chat would draw it. */
function UnspokenReply({ item, bot }: { item: UnspokenItem; bot: Bot }) {
  return (
    <section
      aria-label={t('labib.speech.board.reply', { name: bot.name })}
      className="flex flex-col gap-2.5 rounded-[1.2rem] border border-[color:var(--ab-surface-border)] bg-surface px-4 py-3.5 text-start"
    >
      <p role="status" className="flex items-start gap-2 text-note leading-snug text-muted">
        <Icon icon={AudioLines} size={15} className="mt-px shrink-0 text-[color:var(--call-tint)]" />
        <span>{t('labib.speech.board.notice', { why: t(`labib.speech.why.${item.why}`) })}</span>
      </p>
      <div dir="auto" className="min-w-0 text-copy text-fg">
        <ChatMarkdown text={item.reply} streaming={item.live} />
      </div>
    </section>
  );
}

function Item({ item, bot, threadId }: { item: CanvasItem; bot: Bot; threadId: string }) {
  if (isUnspoken(item)) return <UnspokenReply item={item} bot={bot} />;
  const { part, messageId, live } = item;
  switch (part.type) {
    case 'component': return <CardPart part={part} threadId={threadId} messageId={messageId} />;
    case 'app': return <McpAppCard part={part} bridge={mcpAppsBridge} />;
    case 'page': return <PagePart part={part} />;
    case 'question': return part.form
      ? <FormCard part={part} botName={bot.name} botId={bot.id} botColor={bot.color} expired={!live} />
      : <QuestionCard part={part} botName={bot.name} expired={!live} />;
  }
}

/** Before the first card: three faint sketches (a table, a chart, an approval) and what will appear here. */
function EmptyCanvas({ bot }: { bot: Bot }) {
  const reduce = useReducedMotion();
  const tile = 'flex h-[5.5rem] w-[7.5rem] shrink-0 flex-col gap-1.5 rounded-[14px] border border-[color:var(--ab-surface-border)] bg-surface p-3';
  const line = 'h-1.5 rounded-full bg-surface-3';
  return (
    <motion.div
      initial={{ opacity: 0, y: reduce ? 0 : 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: reduce ? 0 : 0.35, ease: 'easeOut', delay: reduce ? 0 : 0.15 }}
      className="flex h-full min-h-[14rem] flex-col items-center justify-center gap-5 px-6 text-center"
    >
      <div aria-hidden className="flex items-end gap-3 opacity-80 [mask-image:linear-gradient(to_bottom,black_55%,transparent)]">
        {/* a table */}
        <div className={cn(tile, '-rotate-3')}>
          <div className={cn(line, 'w-3/5 bg-[color:var(--call-tint)]')} />
          {[0, 1, 2].map((r) => (
            <div key={r} className="flex gap-1.5"><div className={cn(line, 'flex-1')} /><div className={cn(line, 'w-6')} /></div>
          ))}
        </div>
        {/* a chart */}
        <div className={cn(tile, 'h-[6.5rem] justify-end')}>
          <div className="flex h-full items-end gap-1.5">
            {[45, 70, 35, 90, 60].map((h, i) => (
              <div key={i} className={cn('flex-1 rounded-t-[4px]', i === 3 ? 'bg-[color:var(--call-tint)]' : 'bg-surface-3')} style={{ height: `${h}%` }} />
            ))}
          </div>
        </div>
        {/* an approval */}
        <div className={cn(tile, 'rotate-3 justify-between')}>
          <div className="flex flex-col gap-1.5"><div className={cn(line, 'w-4/5')} /><div className={cn(line, 'w-1/2')} /></div>
          <div className="flex gap-1.5">
            <div className="flex h-5 flex-1 items-center justify-center rounded-full bg-[color:var(--call-tint)] text-white"><Icon icon={Check} size={11} /></div>
            <div className="flex h-5 flex-1 items-center justify-center rounded-full bg-surface-3 text-muted"><Icon icon={X} size={11} /></div>
          </div>
        </div>
      </div>
      <div className="flex max-w-[26rem] flex-col gap-1.5">
        <p className="text-copy font-medium text-fg-2">{t('labib.call.empty.title', { name: bot.name })}</p>
        <p className="text-note leading-snug text-muted">{t('labib.call.empty.hint')}</p>
      </div>
    </motion.div>
  );
}

export function CallCanvas({ bot, threadId, approvals, tint }: {
  bot: Bot; threadId: string | undefined; approvals: PermissionRequest[]; /** the orb's colour */ tint: string;
}): ReactNode {
  useLocale();
  const reduce = useReducedMotion();
  const items = useCanvas(threadId);
  const scroller = useRef<HTMLDivElement>(null);
  const content = useRef<HTMLDivElement>(null);
  const following = useRef(true);
  const [unseen, setUnseen] = useState(false);
  const count = items.length + (approvals.length ? 1 : 0);
  const newestKey = approvals.length ? `approval:${approvals[0]!.id}` : items.at(-1)?.key;

  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    following.current = el.scrollTop + el.clientHeight >= el.scrollHeight - NEAR_END;
    if (following.current) setUnseen(false);
  };

  /** the newest card's top in view (and everything under it, when it fits) */
  const toNewest = (smooth: boolean) => {
    const el = scroller.current;
    const last = content.current?.lastElementChild as HTMLElement | null;
    if (!el || !last) return;
    const top = Math.min(el.scrollHeight - el.clientHeight, last.offsetTop - ABOVE);
    el.scrollTo({ top: Math.max(0, top), behavior: smooth && !reduce ? 'smooth' : 'auto' });
    following.current = true;
    setUnseen(false);
  };

  // a new card: into view, or the pill when you are reading an older one
  const seen = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (!newestKey || newestKey === seen.current) return;
    const first = seen.current === undefined;
    seen.current = newestKey;
    if (first || following.current) toNewest(!first);
    else setUnseen(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [newestKey]);

  // a card that grows (its data arrived) keeps the end in view while you follow it
  useEffect(() => {
    const el = scroller.current;
    const inner = content.current;
    if (!el || !inner || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => { if (following.current && el.scrollHeight > el.clientHeight) toNewest(false); });
    ro.observe(inner);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [count > 0]);

  return (
    <div className="relative flex min-h-0 w-full flex-1 flex-col" style={{ '--call-tint': tint } as React.CSSProperties}>
      <div
        ref={scroller}
        onScroll={onScroll}
        role="region"
        aria-label={t('labib.call.canvas', { name: bot.name })}
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain [mask-image:linear-gradient(to_bottom,transparent,black_14px,black_calc(100%-14px),transparent)]"
      >
        {count === 0 ? <EmptyCanvas bot={bot} /> : (
          <div ref={content} className="mx-auto flex w-full max-w-[620px] flex-col gap-3 px-1 py-3 text-start">
            <AnimatePresence initial={false}>
              {threadId ? items.map((item) => (
                <motion.div
                  key={item.key}
                  layout={false}
                  initial={{ opacity: 0, y: reduce ? 0 : 12, scale: reduce ? 1 : 0.985 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  transition={{ duration: reduce ? 0 : 0.28, ease: [0.25, 1, 0.5, 1] }}
                  className="w-full min-w-0"
                >
                  <Item item={item} bot={bot} threadId={threadId} />
                </motion.div>
              )) : null}
              {approvals.length ? (
                <motion.div
                  key={`approval:${approvals[0]!.id}`}
                  initial={{ opacity: 0, y: reduce ? 0 : 12 }} animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: reduce ? 0 : 0.28, ease: [0.25, 1, 0.5, 1] }}
                  className="w-full [&>section]:mb-0 [&>section]:rounded-[1.2rem] [&>section]:border-b-[color:var(--ab-surface-border)]"
                >
                  <ApprovalBar requests={approvals} botName={bot.name} />
                </motion.div>
              ) : null}
            </AnimatePresence>
          </div>
        )}
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-2 flex justify-center">
        <AnimatePresence>
          {unseen ? (
            <motion.button
              type="button"
              initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 6 }}
              transition={{ duration: reduce ? 0 : 0.18 }}
              onClick={() => toNewest(true)}
              className="no-drag pointer-events-auto flex items-center gap-1.5 rounded-full bg-fg px-3 py-1.5 text-note font-medium text-bg shadow-md"
            >
              <Icon icon={ArrowDown} size={14} />
              {t('labib.call.newest')}
            </motion.button>
          ) : null}
        </AnimatePresence>
      </div>
    </div>
  );
}
