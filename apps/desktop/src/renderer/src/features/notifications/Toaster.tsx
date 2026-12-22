/**
 * In-app notices: a deck at the top right (T3 Code's), the newest in front and up to two peeking behind it; hovering
 * fans them out into a list and holds their timers. Each card is Rare UI's toast (components/rare/Toast.tsx: a
 * squircle card, a coloured tile whose glyph draws itself, its title, line and buttons): the tile is the bot's avatar
 * (with a badge for a warning or an error) or an agent's logo where the notice is about one; one about a thread opens
 * it on click. ✕ sits on the corner on hover, and a swipe to the right dismisses.
 *
 * LABIB (@labib/ui/notices): a bot's outward action counts down here with Undo, and its card can't be swiped or closed
 * away while it does; a quick notice from the same source changes the card on screen (the store's `pushToast`); a
 * screen reader hears each notice from a region that is always there; Alt+T moves to the newest, Esc closes it and
 * goes back where you were; with reduced motion the cards fade instead of sliding.
 */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type MutableRefObject, type RefObject } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { AlertTriangle, CheckCircle2, ChevronRight, Info, XCircle } from '../../components/ui/icons';
import { BotAvatar, Icon, cn } from '../../components/ui';
import { TOAST_ACTION, TOAST_ACTION_PRIMARY, TOAST_DESCRIPTION, TOAST_PADDING, TOAST_TILE, TOAST_TILE_RADIUS, TOAST_TITLE, ToastClose, ToastIcon, ToastSurface } from '../../components/rare/Toast';
import { ProviderMark } from '../providers/providerLogos';
import { openThread } from '../../lib/actions';
import { dismissToast, pushToast, ui, useStore, type Toast } from '../../lib/store';
import { openGroupChat } from '../groups/groups';
import { EASE_OUT } from '../../lib/motion';
import { announcement, closesOnOpen, Countdown, deckFocus, isNoticeShortcut, type DeckFocusEvent } from '@labib/ui/notices'; // LABIB: the countdown, the region's words, Alt+T, what a click and focus do
import { t as tr } from '../../lib/i18n';

const LEVEL = {
  info: { icon: Info, color: 'var(--ab-fg-2)' },
  success: { icon: CheckCircle2, color: 'var(--ab-success)' },
  warning: { icon: AlertTriangle, color: 'var(--ab-warning)' },
  error: { icon: XCircle, color: 'var(--ab-danger)' },
} as const;

/** how long a notice stays, while nobody hovers the deck */
const LIFE_MS = { info: 5000, success: 4000, warning: 7000, error: 8000 } as const;
const GAP = 8;
const PEEK = 8;
/** cards drawn in the collapsed deck (the rest wait behind, invisible) */
const SHOWN = 3;

function Lead({ t }: { t: Toast }) {
  const l = LEVEL[t.level];
  const agent = useStore((s) => (t.agentId ? s.providers.find((p) => p.id === t.agentId) : undefined));
  const bot = useStore((s) => {
    const th = t.threadId ? s.threads.find((x) => x.id === t.threadId) : undefined;
    return th ? s.bots.find((b) => b.id === th.botId) : undefined;
  });
  // as big as the card's own tile, so the words start on the same edge whatever leads
  const box = { width: TOAST_TILE, height: TOAST_TILE };
  // LABIB: something running for it (`busy`, a loading notice): a small spinning ring on the logo's or the face's corner
  const spin = t.busy ? (
    <span aria-hidden className="absolute -end-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full bg-white shadow-[0_0_0_1.5px_#fff] dark:bg-[#1C1C1E] dark:shadow-[0_0_0_1.5px_#1C1C1E]">
      <span className="size-2.5 animate-spin rounded-full border-[1.5px] border-[#868593] border-t-transparent motion-reduce:animate-none" />
    </span>
  ) : null;
  if (agent) return <span className="relative flex shrink-0 items-center justify-center" style={box}><ProviderMark provider={agent} size={28} />{spin}</span>;
  if (bot) {
    return (
      <span className="relative flex shrink-0 items-center justify-center" style={box}>
        <BotAvatar bot={bot} size={32} />
        {spin ?? (t.level !== 'info' ? (
          <span className="absolute -end-0.5 -bottom-0.5 flex size-4 items-center justify-center rounded-full bg-white shadow-[0_0_0_1.5px_#fff] dark:bg-[#1C1C1E] dark:shadow-[0_0_0_1.5px_#1C1C1E]">
            <span style={{ color: l.color }} className="flex"><Icon icon={l.icon} size={12} /></span>
          </span>
        ) : null)}
      </span>
    );
  }
  // something running for it (no agent's logo to lead): the tile spins until it settles
  return <ToastIcon type={t.busy ? 'loading' : t.level} />;
}

interface CardProps {
  t: Toast;
  index: number;
  y: number;
  expanded: boolean;
  frontHeight: number;
  paused: boolean;
  onHeight: (id: string, h: number) => void;
  /** LABIB: no sliding (prefers-reduced-motion) */
  reduced: boolean;
  /** LABIB: closed from the keyboard (Esc): focus goes back where it was */
  onEscape: () => void;
}

function ToastCard({ t, index, y, expanded, frontHeight, paused, onHeight, reduced, onEscape }: CardProps) {
  // LABIB: in Arabic the deck is on the window's left (its end side), so it comes in, and is swiped out, to the left
  const out = document.documentElement.dir === 'rtl' ? -1 : 1;
  // the timer runs only while the deck isn't hovered, and goes on from where it stopped
  const left = useRef<number>(LIFE_MS[t.level]);
  // LABIB: taken over by a newer notice from its source (`ts` moves on): its timer starts again
  const since = useRef(t.ts);
  useEffect(() => {
    if (since.current !== t.ts) { since.current = t.ts; left.current = LIFE_MS[t.level]; }
    if (paused || t.sticky) return;
    const start = Date.now();
    const timer = setTimeout(() => dismissToast(t.id), left.current);
    return () => { clearTimeout(timer); left.current = Math.max(1200, left.current - (Date.now() - start)); };
  }, [paused, t.id, t.sticky, t.ts, t.level]);
  const close = () => { t.onClose?.(); dismissToast(t.id); };
  // LABIB: an outward action counting down stays until it settles: its Undo must not be swiped or closed away
  const kept = !!t.countdown;

  const inner = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    // the card's own height: its content plus the surface's padding (a card behind is cut to the front one's height)
    const report = () => onHeight(t.id, el.offsetHeight + TOAST_PADDING * 2);
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [t.id, onHeight]);

  const dragged = useRef(false);
  const clickable = !!t.threadId || !!t.groupId;
  const behind = !expanded && index > 0;
  const open = () => {
    if ((!t.threadId && !t.groupId) || dragged.current) return;
    // a group's room (and the thread in it that asked or answered)
    if (t.groupId) { ui.selectGroup(t.groupId); if (t.groupChatId) void openGroupChat(t.groupId, t.groupChatId); }
    else if (t.threadId) void openThread(t.threadId);
    // LABIB: a countdown's card stays with its Undo in sight: closing it would leave the action to run unseen
    if (closesOnOpen(t)) dismissToast(t.id);
  };

  return (
    <motion.div
      // T3 Code's toast: in from the window's right edge, out the same way, fading (LABIB: only fading with reduced motion)
      initial={reduced ? { opacity: 0 } : { x: `calc(${out} * (100% + 16px))` }}
      animate={{
        opacity: index >= SHOWN && !expanded ? 0 : 1,
        x: 0,
        y,
        scale: expanded ? 1 : 1 - Math.min(index, SHOWN - 1) * 0.05,
      }}
      // in over 400ms; out faster, 220ms, as the system answers a dismiss
      exit={reduced ? { opacity: 0 } : { opacity: 0, x: `calc(${out} * (100% + 16px))`, transition: { duration: 0.22, ease: EASE_OUT } }}
      transition={reduced ? { duration: 0.15 } : { duration: 0.4, ease: EASE_OUT }}
      drag={kept ? false : 'x'}
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={out < 0 ? { left: 0.9, right: 0.05 } : { left: 0.05, right: 0.9 }}
      dragSnapToOrigin
      onDragStart={() => { dragged.current = true; }}
      onDragEnd={(_, info) => {
        if (info.offset.x * out > 90 || info.velocity.x * out > 600) close();
        setTimeout(() => { dragged.current = false; }, 0);
      }}
      // LABIB: the live region beside the deck reads it out; a card in sight takes focus (Alt+T: the newest), Enter opens
      // its thread, Esc closes it
      aria-hidden={behind || undefined}
      role="group"
      aria-label={t.title}
      data-toast-front={index === 0 || undefined}
      tabIndex={!behind ? 0 : undefined}
      onClick={open}
      onKeyDown={(e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); if (!kept) close(); onEscape(); return; }
        if (clickable && (e.key === 'Enter' || e.key === ' ') && e.target === e.currentTarget) { e.preventDefault(); open(); }
      }}
      style={{ zIndex: 50 - index, height: behind ? frontHeight : undefined, transformOrigin: 'top center' }}
      className={cn(
        'group/toast no-drag absolute inset-x-0 top-0 select-none rounded-[21px] outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]',
        clickable && 'cursor-pointer',
        behind ? 'pointer-events-none overflow-hidden' : 'pointer-events-auto',
      )}
    >
      <ToastSurface type={t.level}>
        <div ref={inner} className={cn('flex min-w-0 flex-1 gap-3 transition-opacity duration-300 motion-reduce:transition-none', t.body || t.actions?.length || t.busy ? 'items-start' : 'items-center', behind && 'opacity-0')}>
          <Lead t={t} />
          <div className="flex min-h-9 min-w-0 flex-1 flex-col justify-center">
            <p data-slot="toast-title" className={cn(TOAST_TITLE, '[overflow-wrap:anywhere]')}>{t.title}</p>
            {t.body ? (
              <p data-slot="toast-description" dir="auto" className={cn(TOAST_DESCRIPTION, '[overflow-wrap:anywhere]', t.level === 'error' ? 'line-clamp-4' : 'line-clamp-2')}>{t.body /* LABIB: dir="auto": a bot's English keeps its own order in an Arabic window */}</p>
            ) : null}
            {/* LABIB: a list the card says whole, scrolling when it is long */}
            {t.lines?.length ? (
              <ul data-slot="toast-lines" className={cn(TOAST_DESCRIPTION, 'selectable mt-1 flex max-h-44 flex-col gap-1 overflow-y-auto [overflow-wrap:anywhere]')}>
                {t.lines.map((line, i) => <li key={i} dir="auto">{line}</li>)}
              </ul>
            ) : null}
            {/* LABIB: a bot's outward action: the seconds left to undo it (@labib/ui/notices) */}
            {t.countdown && !t.busy ? <Countdown endsAt={t.countdown.endsAt} totalMs={t.countdown.totalMs} /> : null}
            {!t.busy && t.actions?.length ? (
              <div className="mt-2 flex flex-wrap gap-1.5" onPointerDownCapture={(e) => e.stopPropagation()}>
                {t.actions.map((a) => (
                  <button
                    key={a.label} type="button" data-slot="toast-action"
                    onClick={(e) => { e.stopPropagation(); a.onClick(); }}
                    style={{ '--tile-r': `${TOAST_TILE_RADIUS}px` } as CSSProperties}
                    className={cn('ab-pill rounded-(--tile-r)', a.primary ? TOAST_ACTION_PRIMARY : TOAST_ACTION)}
                  >
                    {a.label}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
          {clickable ? (
            <Icon icon={ChevronRight} size={14} className="shrink-0 self-center text-[#868593] opacity-0 transition-opacity group-hover/toast:opacity-100" />
          ) : null}
        </div>
      </ToastSurface>
      {behind || kept ? null : (
        <ToastClose
          aria-label={tr('labib.notices.close')}
          onClick={(e) => { e.stopPropagation(); close(); }}
          onPointerDownCapture={(e) => e.stopPropagation()}
          className="group-focus-visible/toast:opacity-100"
        />
      )}
    </motion.div>
  );
}

/** the mock shows a deck of examples: `?toasts=1` */
// in the dev app and in a mock build (bench/shots.mjs shoots it)
const PREVIEW = (import.meta.env.DEV || import.meta.env.VITE_APPUBOT_MOCK === '1') && typeof location !== 'undefined' && new URLSearchParams(location.search).get('toasts') === '1';
/** LABIB: `?toasts=same`: three quick notices from one chat, a second apart, changing one card */
const SAME = (import.meta.env.DEV || import.meta.env.VITE_APPUBOT_MOCK === '1') && typeof location !== 'undefined' && new URLSearchParams(location.search).get('toasts') === 'same';

/** The in-app notices (notification events, errors, confirmations), top right under the header. */
export function Toaster() {
  const toasts = useStore((s) => s.toasts);
  const [hover, setHover] = useState(false);
  // LABIB: focus in the deck holds it open and its timers, as hovering does (Alt+T, Tab)
  const [focused, setFocused] = useState(false);
  const focus = useRef((e: DeckFocusEvent) => setFocused((held) => deckFocus(held, e))).current;
  const reduced = !!useReducedMotion();
  const deck = useRef<HTMLDivElement>(null);
  const said = useLiveRegion(toasts);
  const back = useNoticeShortcut(deck, toasts.length > 0);
  const onEscape = useRef(() => {
    const to = back.current;
    back.current = null;
    if (to?.isConnected) to.focus();
    else (document.activeElement as HTMLElement | null)?.blur();
    focus({ type: 'escape' });
  }).current;
  const [heights, setHeights] = useState<Record<string, number>>({});
  const onHeight = useRef((id: string, h: number) => setHeights((m) => (m[id] === h ? m : { ...m, [id]: h }))).current;

  useEffect(() => { if (!toasts.length) { setHover(false); focus({ type: 'empty' }); } }, [toasts.length, focus]);
  // LABIB: a focused button that goes with its card's change (Undo turning busy) takes focus with it, and Chromium
  // says nothing (no focusout for a removed element): look again where focus is whenever the notices change
  useEffect(() => { focus({ type: 'changed', inside: !!deck.current?.contains(document.activeElement) }); }, [toasts, focus]);
  const open = hover || focused;
  usePreview();
  useSamePreview(); // LABIB

  const order = [...toasts].reverse();
  const hOf = (id: string) => heights[id] ?? 60;
  const frontHeight = order[0] ? hOf(order[0].id) : 0;
  let acc = 0;
  const placed = order.map((t, i) => {
    // collapsed, a card behind is scaled from its top: lower it so its bottom edge peeks PEEK below the one in front
    const y = open ? acc : i * PEEK + Math.min(i, SHOWN - 1) * 0.05 * frontHeight;
    acc += hOf(t.id) + GAP;
    return { t, i, y };
  });
  const height = !order.length ? 0 : open ? acc - GAP : frontHeight + Math.min(order.length - 1, SHOWN - 1) * PEEK;

  return (
    <>
    {/* LABIB: always in the page, so a screen reader hears each notice (an error at once) whatever the deck does */}
    <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">{said.polite}</div>
    <div className="sr-only" role="alert" aria-live="assertive" aria-atomic="true">{said.assertive}</div>
    <div
      ref={deck}
      role="region"
      aria-label={tr('labib.notices.region')}
      aria-keyshortcuts="Alt+T"
      aria-description={tr('labib.notices.shortcut')}
      onFocus={(e) => focus({ type: 'in', keyboard: focusVisible(e.target) })}
      onBlur={(e) => focus({ type: 'out', inside: e.currentTarget.contains(e.relatedTarget as Node | null) })}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      // past the cards' own height so moving between them doesn't fold the deck
      // LABIB: on the end side (the left in Arabic, away from the rail), and under a page's own head where it is taller
      // than the chat's (My tasks' tab row: @labib/ui tasks.css sets --lb-toast-top)
      style={{ height: height + (open ? 12 : 0), top: 'var(--lb-toast-top, 4rem)' }}
      className="fixed end-4 z-[90] w-[360px]"
    >
      <AnimatePresence initial={false}>
        {placed.map(({ t, i, y }) => (
          <ToastCard key={t.id} t={t} index={i} y={y} expanded={open} frontHeight={frontHeight} paused={open} onHeight={onHeight} reduced={reduced} onEscape={onEscape} />
        ))}
      </AnimatePresence>
    </div>
    </>
  );
}

/**
 * LABIB: what the live regions say: each notice as it comes or changes its words (an error in the assertive one).
 * Emptied first and filled a moment later, so the same words twice are heard twice.
 */
function useLiveRegion(toasts: Toast[]): { polite: string; assertive: string } {
  const [said, setSaid] = useState({ polite: '', assertive: '' });
  const heard = useRef(new Map<string, string>());
  useEffect(() => {
    let last: Toast | undefined;
    const now = new Map<string, string>();
    for (const t of toasts) {
      const words = announcement(t);
      now.set(t.id, `${t.ts}|${words}`);
      if (heard.current.get(t.id) !== `${t.ts}|${words}`) last = t;
    }
    heard.current = now;
    if (!last) return;
    const words = announcement(last);
    const key = last.level === 'error' ? 'assertive' : 'polite';
    setSaid({ polite: '', assertive: '' });
    const timer = setTimeout(() => setSaid({ polite: '', assertive: '', [key]: words }), 100);
    return () => clearTimeout(timer);
  }, [toasts]);
  return said;
}

/** LABIB: focus that shows its ring (Tab, Alt+T), not a click's: only that holds the deck open after the mouse leaves. */
function focusVisible(el: Element): boolean {
  try { return el.matches(':focus-visible'); } catch { return true; }
}

/** LABIB: Alt+T moves focus to the newest notice; where it was is kept for Esc to go back to. */
function useNoticeShortcut(deck: RefObject<HTMLDivElement | null>, any: boolean): MutableRefObject<HTMLElement | null> {
  const back = useRef<HTMLElement | null>(null);
  useEffect(() => {
    if (!any) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isNoticeShortcut(e)) return;
      const front = deck.current?.querySelector<HTMLElement>('[data-toast-front]');
      if (!front) return;
      e.preventDefault();
      const from = document.activeElement as HTMLElement | null;
      if (from && !deck.current?.contains(from)) back.current = from;
      front.focus();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [any, deck]);
  return back;
}

function useSamePreview(): void {
  const thread = useStore((s) => (SAME ? s.threads[0] : undefined));
  const bot = useStore((s) => (SAME && thread ? s.bots.find((b) => b.id === thread.botId)?.name : undefined));
  useEffect(() => {
    if (!SAME || !thread || !bot) return;
    const ar = document.documentElement.lang === 'ar';
    const lines = ar ? ['وصلت ثلاث رسائل جديدة', 'وصلت أربع رسائل جديدة', 'وصلت خمس رسائل جديدة'] : ['3 new messages came in', '4 new messages came in', '5 new messages came in'];
    const timers = lines.map((body, i) => setTimeout(() => pushToast({ title: bot, body, level: 'info', threadId: thread.id }), 300 + i * 1000));
    return () => timers.forEach(clearTimeout);
  }, [thread, bot]);
}

function usePreview(): void {
  const thread = useStore((s) => (PREVIEW ? s.threads[0]?.id : undefined));
  useEffect(() => {
    if (!PREVIEW || !thread) return;
    const life = 1e9;
    Object.assign(LIFE_MS, { info: life, success: life, warning: life, error: life });
    pushToast({ title: 'Saved Codex’s key', level: 'success' });
    pushToast({ title: 'Could not load earlier messages', body: 'The gateway closed the connection before the page arrived.', level: 'error' });
    pushToast({ title: 'Labib has a question', body: 'Should I send the invoice to the whole team or only to Priya?', level: 'info', threadId: thread });
  }, [thread]);
}
