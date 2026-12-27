// Voice mode's screen, ChatGPT-style: it takes the chat column over (the header strip stays) with the bot's orb and
// the captions under it (what you said, or the sentence being read) above a round mic (mute) and X (end); a soft tone
// marks it ready, a mute, an unmute and the end (`earcons.ts`). Tapping the orb while the bot speaks cuts the reading
// short. Everything said lands in the thread, so leaving shows it. Escape ends it.
// LABIB: the orb sits at the top, small, in the colour of the agent's face and wearing it; the space under it is the
// call's canvas (CallCanvas.tsx), where the cards the bot builds while you talk appear; the words are Labib's (callText).
import { useMemo, type CSSProperties, type ReactNode } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import type { Bot, PermissionRequest } from '@appubot/protocol';
import { useShallow } from 'zustand/react/shallow';
import { Mic, MicOff, X } from '../../components/ui/icons';
import { Button, Icon, Tooltip, cn, isDialogOpen } from '../../components/ui';
import { useHotkey } from '../../lib/hooks';
import { ui, useStore } from '../../lib/store';
// LABIB: what the agent builds during a call shows under its face
import { percent, readiness } from './models';
import { activeVoiceRoute, useMacVoice } from './macVoice';
import { macReadiness } from './voiceRoute';
import { VoiceOrb } from './VoiceOrb';
import { useOpenCards } from './VoiceCardsView'; // LABIB: the bot's open cards in the call
import { t } from '@appubot/chat-core'; // LABIB: the call's words in Arabic too
import { isPortrait, LabibAvatar } from '@labib/avatar'; // LABIB: the agent's face on its orb
import { useLocale } from '../../lib/i18n';
import { CallCanvas } from './CallCanvasView';
import { callActivity, callFace, faceColour } from './callFace';
import { useVoiceConversation, type VoicePhase } from './useVoiceConversation';

// LABIB: in Labib's words (callText), with the bot's name
const STATUS: Record<VoicePhase, string> = {
  starting: 'labib.call.phase.starting', listening: 'labib.call.phase.listening', transcribing: 'labib.call.phase.thinking', thinking: 'labib.call.phase.thinking',
  speaking: 'labib.call.phase.speaking', offline: 'labib.call.phase.offline', error: 'labib.call.stopped',
};

/** the end of a long caption: two lines show what was said last */
const tail = (text: string, max = 150) => (text.length > max ? `…${text.slice(text.length - max).replace(/^\S*\s/, '')}` : text);

/** A round control of the bottom bar. */
function Round({ label, onClick, disabled, className, children }: {
  label: string; onClick: () => void; disabled?: boolean; className?: string; children: ReactNode;
}) {
  return (
    <Tooltip label={label} side="top">
      <button
        type="button"
        aria-label={label}
        disabled={disabled}
        onClick={onClick}
        className={cn(
          'no-drag flex size-14 shrink-0 items-center justify-center rounded-full transition-[background-color,color,transform] duration-150 active:scale-95',
          'focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-bg),0_0_0_4px_var(--ab-ring)] disabled:pointer-events-none disabled:opacity-40',
          className,
        )}
      >
        {children}
      </button>
    </Tooltip>
  );
}


export function VoiceView({ bot, approvals, threadId }: { bot: Bot; approvals: PermissionRequest[]; threadId?: string /* LABIB: its open cards */ }) {
  useLocale(); // LABIB: draws again in the other language
  const v = useVoiceConversation();
  const reduce = useReducedMotion();
  const screenModels = useStore(useShallow((s) => readiness(s.voice, s.settings)));
  // another computer on screen: what downloads is this Mac's own speech model (voiceRoute.ts)
  const macModels = useMacVoice(useShallow((m) => macReadiness(activeVoiceRoute(), m.voice, m.settings)));
  const models = macModels ?? screenModels;
  const speaking = v.phase === 'speaking';
  // LABIB (item 83): a live call downloads nothing; only a call run turn by turn (an older computer) waits for the speech model
  const downloading = !v.live && v.phase === 'starting' && models.state === 'downloading' ? models.progress : null;
  // LABIB: the agent's face, and its colour for the orb
  const face = useMemo(() => callFace(bot), [bot]);
  const tint = useMemo(() => faceColour(face), [face]);

  // Escape ends voice mode, unless an approval waits (its Escape rejects it) or a dialog is open
  // LABIB: nor while a card of the bot's is open (its fields take Escape)
  const cardsOpen = useOpenCards(threadId).length > 0;
  useHotkey((e) => e.key === 'Escape' && !isDialogOpen(), () => v.end(), !approvals.length && !cardsOpen);

  const caption = speaking ? v.said
    : v.working && v.phase === 'thinking' ? '' : v.phase === 'listening' || v.phase === 'transcribing' || v.phase === 'thinking' ? v.heard : '';
  // LABIB: what the call is doing, while nothing is being said
  const status = v.muted && v.phase === 'listening' ? t('labib.call.phase.muted') : v.phase === 'error' ? ''
    // LABIB (item 83): the bot's agent is doing the work the voice asked for
    : v.working && v.phase === 'thinking' ? t('labib.live.working', { name: bot.name }) : t(STATUS[v.phase], { name: bot.name });

  return (
    <section role="region" aria-label={t('labib.call.region', { name: bot.name })} className="relative flex min-h-0 flex-1 flex-col items-center gap-2 px-5 pt-1 pb-5">
      {/* LABIB: the orb at the top, small, with the agent's face on it; what is said under it */}
      <div className="flex w-full shrink-0 flex-col items-center gap-2" style={{ '--orb': 'clamp(76px, 15vh, 124px)' } as CSSProperties}>
        <button
          type="button"
          aria-label={speaking ? t('labib.call.interrupt') : undefined}
          aria-hidden={!speaking || undefined}
          tabIndex={speaking ? 0 : -1}
          onClick={() => { if (speaking) v.interrupt(); }}
          className={cn('no-drag relative size-[var(--orb)] shrink-0 rounded-full focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-bg),0_0_0_4px_var(--ab-ring)]', speaking ? 'cursor-pointer' : 'cursor-default')}
        >
          <span className="absolute inset-0 overflow-hidden rounded-full"><VoiceOrb color={tint} phase={v.phase} /></span>
          <span aria-hidden className="pointer-events-none absolute inset-0 flex items-center justify-center">
            <span
              className="flex size-[calc(var(--orb)*0.56)] items-center justify-center overflow-hidden rounded-full shadow-[0_2px_10px_rgb(0_0_0/0.12)]"
              style={{ backgroundColor: tint }}
            >
              <LabibAvatar
                style={face}
                size={64}
                framed
                className="size-full!"
                activity={callActivity(v.phase)}
                {...(isPortrait(face.character) ? { state: 'idle' as const } : {})}
                {...(reduce ? { animate: false } : {})}
              />
            </span>
          </span>
        </button>
        {downloading !== null ? (
          <div className="flex flex-col items-center gap-2">
            <p aria-live="polite" className="text-copy text-muted">{t('labib.call.downloading', { percent: percent(downloading) })}</p>
            <div className="h-[3px] w-40 shrink-0 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label={t('labib.call.downloadingLabel')} aria-valuenow={Math.round(downloading * 100)} aria-valuemin={0} aria-valuemax={100}>
              <div className="h-full rounded-full bg-fg/60 transition-[width] duration-300" style={{ width: percent(downloading) }} />
            </div>
          </div>
        // LABIB: what the agent builds during a call shows under its face
        ) : null}
        {v.phase === 'error' || v.error ? (
          <div className="flex max-w-[36rem] flex-col items-center justify-center gap-2 text-center">
            {/* two lines, not one: the message is often what to do (where to allow the microphone) */}
            <p role="alert" dir="auto" /* LABIB: an error in either language keeps its own direction */ className="line-clamp-2 min-w-0 text-copy leading-snug text-balance text-danger" title={v.error ?? t(STATUS.error)}>{v.error ?? t(STATUS.error)}</p>
            {v.phase === 'error' ? (
              <div className="flex flex-wrap items-center justify-center gap-2">
                {v.why === 'signed_out' ? (
                  <Button size="xs" variant="primary" className="shrink-0" onClick={() => ui.openSettings('account')}>{t('labib.speech.signIn.go')}</Button>
                ) : v.why === 'allowance' ? (
                  <Button size="xs" variant="primary" className="shrink-0" onClick={() => ui.openSettings('voice')}>{t('labib.speech.title')}</Button>
                ) : null}
                <Button size="xs" variant="secondary" className="shrink-0" onClick={v.retry}>{t('labib.call.retry')}</Button>
              </div>
            ) : null}
          </div>
        ) : null}
        {/* two lines, cross-fading as they change; what the call is doing while nobody speaks */}
        <div aria-live="polite" className="relative h-[3.25rem] w-full max-w-[36rem] shrink-0 text-center">
          <AnimatePresence initial={false}>
            {caption ? (
              <motion.p
                key={`${speaking ? 'said' : 'heard'}:${caption}`}
                dir="auto"
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                transition={{ duration: reduce ? 0 : 0.22, ease: 'easeOut' }}
                className={cn('absolute inset-x-0 top-0 line-clamp-2 text-lead leading-[1.625rem]', speaking ? 'text-fg' : 'text-fg-2')}
              >
                {tail(caption)}
              </motion.p>
            ) : status ? (
              <motion.p
                key={`status:${status}`}
                initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
                transition={{ duration: reduce ? 0 : 0.22, ease: 'easeOut' }}
                className="absolute inset-x-0 top-0 text-copy leading-[1.625rem] text-muted"
              >
                {status}
              </motion.p>
            ) : null}
          </AnimatePresence>
        </div>
      </div>

      {/* LABIB: the canvas: the cards the bot builds while you talk, then what waits on you (approvals) */}
      <CallCanvas bot={bot} threadId={threadId} approvals={approvals} tint={tint} />

      {/* the controls */}
      <div className="relative flex w-full max-w-[46rem] shrink-0 flex-col items-center gap-3">
        {/* LABIB: what the agent builds during a call shows under its face */}
        <p className={cn('h-4 text-note text-muted/80 transition-opacity duration-200', speaking ? 'opacity-100' : 'opacity-0')} aria-hidden={!speaking}>
          {t('labib.call.tapToInterrupt')}
        </p>
        <div className="flex items-center justify-center gap-5">
          <Round
            // LABIB: what the agent builds during a call shows under its face
            label={v.muted ? t('labib.call.unmute') : t('labib.call.mute')}
            onClick={() => v.setMuted(!v.muted)}
            disabled={v.phase === 'error'}
            className={v.muted ? 'bg-danger-soft text-danger hover:bg-[color-mix(in_srgb,var(--ab-danger)_18%,transparent)]' : 'bg-surface-2 text-fg hover:bg-surface-3'}
          >
            <Icon icon={v.muted ? MicOff : Mic} size={22} />
          </Round>
          {/* LABIB: what the agent builds during a call shows under its face */}
          <Round label={t('labib.call.end')} onClick={v.end} className="bg-surface-2 text-fg hover:bg-surface-3">
            <Icon icon={X} size={22} />
          </Round>
        </div>
      </div>
    </section>
  );
}
