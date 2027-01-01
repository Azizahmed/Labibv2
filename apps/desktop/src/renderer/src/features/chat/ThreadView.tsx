import { useCallback, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { LeftAgent } from '../bots/LeftAgent'; // LABIB
import { standingOf, useTeamPeople } from '../bots/teamAgents'; // LABIB
import { AnimatePresence, motion, useReducedMotion } from 'motion/react';
import { currentChat, type PermissionRequest } from '@appubot/protocol';
import { threadTitle } from '@appubot/chat-core';
import { Bell, MonitorSmartphone, Plus, ShieldQuestion } from '../../components/ui/icons';
import { Button, EmptyState, Icon, cn } from '../../components/ui';
import { connectionDropped, openThread, sendMessage } from '../../lib/actions';
import { rpc } from '../../lib/gateway';
import { PLATFORM } from '../../lib/platform'; // LABIB: MACHINE and THIS_MACHINE said by machine.* in the interface's language
import { selectSelectedBot, selectSelectedThread, ui, useStore } from '../../lib/store';
import { ApprovalBar } from './ApprovalBar';
import { GoalBar } from './GoalBar';
import { HeldBar } from './HeldBar';
import { ChatHeader } from './ChatHeader';
import { ChatBackground } from './ChatBackground';
import { useChatBackgroundOn } from '../../lib/appearance';
import { NOTICE_LINE } from './NoticeCard';
import { Composer } from './Composer';
import { useComputerAccessMissing, useRecheckOnFocus } from '../computer/PermissionRows';
import { turnOnNotifications, useNotificationsBlocked } from '../notifications/access';
import { PERMISSIONS_TITLE, settingAnchorId } from '../settings/nav';
import { EmptyThread } from './EmptyThread';
import { VoiceView } from '../voice/VoiceView';
import { VoiceDownloadNotice, useVoiceDownload } from '../voice/DownloadNotice';
import { Transcript } from './Transcript';
import { SetupPill, SuggestionPills } from './Suggestions';
import { ThreadSearch } from './ThreadSearch';
import { QuoteSelection } from './QuoteSelection';
import { CloudStateNotice, useCloudNoticeKind } from '../cloud/CloudStateNotice';
import { CreditNotice, useCreditExhausted } from '../cloud/CreditNotice';
import { ClaudeSetupNotice, useClaudeSetup } from '../cloud/ClaudeSetupNotice';
import { useCloudLacks } from '../cloud/useCloudLacks';
import { AgentHealthSlot } from '../agentHealth/AgentHealthHost'; // LABIB: a library agent's missing app or missed routine
import { PlaceBar } from './PlaceBar'; // LABIB
import { iso } from '@labib/ui/appWords'; // LABIB: the waiting line in the interface's language (release check 6cb8435)
import { machineParams, t as tr, tn, useT } from '../../lib/i18n'; // LABIB: in the interface's language
import { plusActions } from '../rail/PlusMenu'; // LABIB: New agent, the + button's own action
import { ConversationView } from './ConversationView'; // LABIB: the Conversation tab with no call on (wave 4)
import { useLiveCallAvailable } from '../voice/macVoice'; // LABIB: whether a call can start there

const NONE: PermissionRequest[] = [];

/** Approvals waiting in another thread of the bot: a quiet line above the composer that opens that thread. */
function ElsewhereNotice({ requests }: { requests: PermissionRequest[] }) {
  const req = requests[0]!;
  const title = useStore((s) => threadTitle(s.threads.find((t) => t.id === req.threadId)));
  const more = new Set(requests.map((r) => r.threadId)).size - 1;
  useT(); // LABIB: drawn again when the language changes
  // LABIB: the thread's title keeps its own look inside the sentence, whichever side of it the language puts it
  const [before, after] = tr('labib.app.elsewhere.waiting', { title: '\u0000' }).split('\u0000');
  return (
    <motion.div
      role="status"
      initial={{ opacity: 0, y: 4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className={NOTICE_LINE}
    >
      <Icon icon={ShieldQuestion} size={14} className="shrink-0 text-warning" />
      <p className="min-w-0 flex-1 truncate text-fg-2">
        {/* LABIB: said in the interface's language, the title set apart */}
        {before}<span className="text-fg">{iso(title)}</span>{after}
        {more > 0 ? <span className="text-muted">{tn('labib.app.elsewhere.more', more, { n: more })}</span> : null}
      </p>
      <Button size="xs" variant="secondary" onClick={() => void openThread(req.threadId)}>{tr('labib.app.elsewhere.open') /* LABIB: in the interface's language */}</Button>
    </motion.div>
  );
}

/** notices dismissed for this run of the app ("Not now"), not for good: they come back after a restart */
const dismissedNotices = new Set<'computer' | 'notifications'>();

/**
 * macOS: the bot uses the computer but Accessibility or Screen Recording isn't granted (onboarding's step was skipped,
 * or a new build lost the grant). The pill opens Settings › Permissions, where each one is named with its state.
 */
function ComputerAccessPill({ botName, onDismiss, chip }: { botName: string; onDismiss: () => void; chip?: boolean }) {
  useRecheckOnFocus();
  return (
    <SetupPill
      chip={chip}
      icon={MonitorSmartphone} label={tr('labib.chat.pill.computer', { bot: iso(botName), machine: tr(PLATFORM === 'darwin' ? 'machine.yourMac' : PLATFORM === 'win32' ? 'machine.yourPc' : 'machine.yourComputer') }) /* LABIB: Arabic */}
      onAction={() => ui.openSettings('permissions', settingAnchorId(PERMISSIONS_TITLE))} onDismiss={onDismiss}
    />
  );
}

/** The OS hides AppuBot's notifications: the user won't hear when a bot finishes, needs approval or asks something. */
function NotificationsPill({ onDismiss, chip }: { onDismiss: () => void; chip?: boolean }) {
  return <SetupPill chip={chip} icon={Bell} label={tr('labib.chat.pill.notifications') /* LABIB: Arabic */} onAction={() => void turnOnNotifications()} onDismiss={onDismiss} />;
}

/**
 * The chat card: header strip, the thread on screen (or the bot's landing before that thread has a message), and the
 * composer with that thread's approvals docked on it. Turns go to the thread on screen; approvals from the bot's
 * other threads show as a notice that opens them.
 */
export function ThreadView() {
  const bot = useStore(selectSelectedBot);
  const thread = useStore(selectSelectedThread);
  const threads = useStore((s) => s.threads);
  const allPending = useStore((s) => s.pendingPermissions);
  // docked: the thread on screen's and a Telegram chat's (the same bot asking, answered here); others: a notice
  const [docked, elsewhere] = useMemo(() => {
    if (!bot) return [NONE, NONE];
    // a group thread's approvals show in the room (GroupView), never here
    const mine = allPending.filter((p) => p.botId === bot.id && threads.find((t) => t.id === p.threadId)?.source !== 'group').sort((a, b) => a.createdAt - b.createdAt);
    const here = (p: PermissionRequest) => p.threadId === thread?.id || threads.find((t) => t.id === p.threadId)?.source === 'channel';
    return [mine.filter(here), mine.filter((p) => !here(p))];
  }, [allPending, bot, thread?.id, threads]);
  // a bot with other threads that have messages: its empty one is a fresh start
  const accessMissing = useComputerAccessMissing();
  const computerOn = useStore((s) => !!s.settings?.computer.enabled);
  const notificationsBlocked = useNotificationsBlocked();
  // voice mode for this bot's chat takes the column over (it shows the models' download itself); else a download runs
  // in the background
  const reduce = useReducedMotion();
  // LABIB: wave 4: the call shows in the tab of its thread, the Conversation tab (a call on a computer from before the
  // tab runs in the chat, as it did)
  const voiceHere = useStore((s) => {
    const vm = s.voiceMode;
    return !!bot && vm?.botId === bot.id && (vm.threadId === (thread?.id ?? null) || (vm.threadId === null && !thread?.voice));
  });
  const hears = useLiveCallAvailable();
  const voiceDownload = useVoiceDownload();
  // on the cloud computer: waking, payment on hold, plan ended (features/cloud)
  const cloudNotice = useCloudNoticeKind();
  const creditOut = useCreditExhausted(thread?.providerId);
  // Claude Code still setting itself up on the cloud computer (its first start)
  const claudeSetup = !!useClaudeSetup(thread?.providerId ?? bot?.providerId);
  const [dismissed, setDismissed] = useState(() => new Set(dismissedNotices));
  const dismiss = (k: 'computer' | 'notifications') => { dismissedNotices.add(k); setDismissed(new Set(dismissedNotices)); };
  // the cloud computer has no system permissions to give, and its notices are this Mac's own business
  const lacks = useCloudLacks();
  const showAccess = !!bot?.computerUse && computerOn && accessMissing && !lacks.permissions && !dismissed.has('computer');
  // this Mac's own notifications, also with an AppuBot computer on screen (its bots' notices show here)
  const showNotifications = notificationsBlocked && !dismissed.has('notifications');
  const isEmpty = useStore((s) => {
    if (!thread) return true;
    const c = s.convo[thread.id];
    return !!c && c.loaded && c.ids.length === 0;
  });
  // the chat's last message is a reply that has finished (or there is none yet)
  const lastSettled = useStore((s) => {
    if (!thread) return true;
    const c = s.convo[thread.id];
    const last = c?.ids.length ? c.byId[c.ids[c.ids.length - 1]!] : undefined;
    return !last || (last.role === 'agent' && last.status !== 'streaming');
  });
  // the reply the suggestions sit under: a new one gets a new random few
  const lastId = useStore((s) => {
    const c = thread ? s.convo[thread.id] : undefined;
    return c?.ids.length ? c.ids[c.ids.length - 1]! : '';
  });
  // what the bot offered as the next step with that reply: only while it is the chat's newest message
  const followUps = useStore((s) => {
    const c = thread ? s.convo[thread.id] : undefined;
    const last = c?.ids.length ? c.byId[c.ids[c.ids.length - 1]!] : undefined;
    return last?.role === 'agent' && last.status === 'complete' ? last.followUps : undefined;
  });

  // no model or mode pickers yet (a new bot or thread, or an agent no chat has used): start its agent so they arrive now
  const connected = useStore((s) => s.conn === 'connected' && s.hydrated);
  const needsWarm = !!bot && (!thread || !thread.models.length || !thread.modes.length);
  useEffect(() => {
    // (a chat or bot shown before the computer has made it waits for its own id)
    if (!bot || bot.id.startsWith('local:') || thread?.id.startsWith('local:')) return;
    if (needsWarm) {
      rpc('threads.warm', { botId: bot.id, threadId: thread?.id }).catch(() => undefined);
      return;
    }
    // LABIB: pre-warm the active chat's ACP session while the person reads/types so sending a message avoids cold-start latency
    if (!connected) return;
    const timer = setTimeout(() => {
      rpc('threads.warm', { botId: bot.id, threadId: thread?.id, session: true }).catch(() => undefined);
    }, 350);
    return () => clearTimeout(timer);
  }, [connected, needsWarm, bot?.id, bot?.providerId, thread?.id]);

  const send = useCallback(async (text: string, images: { mimeType: string; data: string }[], files?: File[]) => {
    if (!bot) { plusActions.newAgent(); return false; } // LABIB: the same page as the + button's
    // files for a bot on a remote computer go over first, in the background (lib/outbox.ts)
    return sendMessage(bot.id, thread?.id ?? null, text, images, files?.length ? { blobs: files } : {});
  }, [bot, thread?.id]);
  // a selection's Explain, Improve, Shorten or typed ask: a message of its own, never the answer to a question waiting
  const ask = useCallback(async (text: string) => (bot ? sendMessage(bot.id, thread?.id ?? null, text, [], { asMessage: true }) : false), [bot, thread?.id]);

  // A thread never sits empty: one nobody has written in (made before bots opened their threads, or for a bot another
  // bot made) is opened when it comes on screen. `threads.start` returns the bot's current thread while nobody has
  // written in it and has the bot say the first thing there (core `ChatService.openThread`); a computer from before
  // returns it as it is. Once per thread a run, and only for the bot's current thread: on an older empty one it would
  // start another.
  const opened = useRef(new Set<string>());
  /** the chat whose opening the computer refused (its key): the landing says so, with Try again */
  const [openFailed, setOpenFailed] = useState<string | null>(null);
  const [openTries, retryOpen] = useReducer((n: number) => n + 1, 0);
  const botId = bot?.id;
  const threadId = thread?.id;
  const onTeam = useTeamPeople(); // LABIB
  const leftBehind = !!bot && standingOf(bot, onTeam).kind === 'left'; // LABIB: nothing to open in it (LeftAgent)
  const idle = !thread || thread.status === 'idle';
  // LABIB (wave 5 fix): a thread the new tab started ("+", Ctrl+N, New thread) waits for the person (`Thread.quiet`;
  // the core won't open it either)
  const quietTab = !!thread?.quiet;
  const isCurrent = useStore((s) => !!botId && (!threadId || currentChat(s.threads, botId)?.id === threadId));
  useEffect(() => {
    if (!botId || leftBehind || !connected || !idle || quietTab || !isCurrent || !(isEmpty || !threadId)) return;
    // a thread still on its way to the computer (New thread just pressed) is opened by that very call
    if (threadId?.startsWith('local:')) return;
    const key = threadId ?? `bot:${botId}`;
    if (opened.current.has(key)) return;
    opened.current.add(key);
    setOpenFailed((k) => (k === key ? null : k));
    // refused or cut off: asked again (when the connection is back, or with Try again); a refusal is said on the landing
    void rpc('threads.start', { botId }).catch((e: unknown) => {
      opened.current.delete(key);
      if (!connectionDropped(e)) setOpenFailed(key);
    });
  }, [botId, threadId, connected, idle, quietTab, isCurrent, isEmpty, openTries, leftBehind]);
  const openProblem = openFailed && openFailed === (threadId ?? `bot:${botId}`) ? (
    <div role="alert" className="flex flex-col items-center gap-3 text-center">
      <span className="text-ui text-muted">{tr('app.error.openThread')}</span>
      <Button size="sm" onClick={retryOpen}>{tr('chat.failure.retry')}</Button>
    </div>
  ) : null;

  // LABIB: above the early return (a hook after it broke the window when the first agent arrived, as on a fresh cloud computer)
  const overPicture = useChatBackgroundOn();
  if (!bot) {
    return (
      <div className="flex h-full min-w-0 flex-1 flex-col">
        <div className="drag h-16 shrink-0" />
        <EmptyState
          className="flex-1 pb-20"
          // LABIB: in the interface's language
          title={tr('labib.chat.noBot.title')}
          body={tr('labib.chat.noBot.body', { machine: machineParams().thisMachine })}
          action={<Button variant="primary" icon={Plus} onClick={() => plusActions.newAgent()}>{tr('labib.chat.noBot.new')}</Button>}
        />
      </div>
    );
  }

  // LABIB: an agent left by someone no longer on the team: whose it was and what to do with it, never a chat that can't open
  if (onTeam && leftBehind) return <LeftAgent key={bot.id} bot={bot} team={onTeam} />;

  // what the system still has to allow, as pills under the latest message: only under a reply that has finished
  // (never under the working row, a reply still streaming or your own message waiting for one), and only while
  // nothing else is being said
  const quiet = lastSettled && thread?.status !== 'running' && !docked.length && !elsewhere.length && !cloudNotice && !creditOut && !claudeSetup && voiceDownload === null;
  // an empty chat has no message to sit under: there they are chips of the landing's own row, after its suggestions
  const landingSetup = quiet && (showAccess || showNotifications) ? (
    <>
      {showAccess ? <ComputerAccessPill chip botName={bot.name} onDismiss={() => dismiss('computer')} /> : null}
      {showNotifications ? <NotificationsPill chip onDismiss={() => dismiss('notifications')} /> : null}
    </>
  ) : null;
  // under a finished reply, after those: the bot's own follow-ups for it, then a random few things to try next, from
  // what this person hasn't done yet (chat-core suggestions.ts); never in a chat with no reply yet (the landing has its
  // own) or one waiting on an answer
  const room = 5 - (showAccess ? 1 : 0) - (showNotifications ? 1 : 0);
  const footer = quiet && thread && lastId && thread.status !== 'waiting' ? (
    <div className="flex flex-wrap gap-2">
      {showAccess ? <ComputerAccessPill botName={bot.name} onDismiss={() => dismiss('computer')} /> : null}
      {showNotifications ? <NotificationsPill onDismiss={() => dismiss('notifications')} /> : null}
      <SuggestionPills bot={bot} threadId={thread.id} seed={lastId} room={room} followUps={followUps} />
    </div>
  ) : null;

  // one draft per thread (per bot until its first message makes one)
  const draftKey = thread ? `thread:${thread.id}` : `bot:${bot.id}`;
  return (
    // `chat-wallpaper`: the Messages theme's lines behind the whole chat column (themes/messages.css)
    <div className={cn('chat-wallpaper relative isolate flex h-full min-w-0 flex-1 flex-col', overPicture && 'chat-over-picture')}>
      <ChatBackground />
      <ChatHeader bot={bot} thread={thread} />
      {/* presenceAffectsLayout off: with it on, motion rebuilds this presence's context on every render of the chat
          card, so every animated element in every message on screen drew again with it (bench/renderer.mjs: ~1000
          renders of the copy and reaction buttons' motion in one streamed reply); nothing inside lays out by presence */}
      <AnimatePresence mode="wait" initial={false} presenceAffectsLayout={false}>
        {voiceHere ? (
          <motion.div
            key="voice"
            className="flex min-h-0 flex-1 flex-col"
            initial={{ opacity: 0, scale: reduce ? 1 : 0.97 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: reduce ? 1 : 0.97 }}
            transition={{ duration: reduce ? 0 : 0.2, ease: 'easeOut' }}
          >
            <VoiceView bot={bot} approvals={docked.length ? [...docked, ...elsewhere] : elsewhere} threadId={thread?.id} /> {/* LABIB: every approval of this bot and its open cards, in the call */}
          </motion.div>
        ) : thread?.voice ? (
          // LABIB: the Conversation tab with no call on: what was said in earlier calls, and a button to start one (wave 4)
          <motion.div
            key={`conversation:${thread.id}`}
            className="flex min-h-0 flex-1 flex-col"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.15, ease: 'easeOut' }}
          >
            <ConversationView bot={bot} thread={thread} docked={docked} hears={hears} />
          </motion.div>
        ) : (
          <motion.div
            key="chat"
            data-chat-column
            className="relative flex min-h-0 flex-1 flex-col"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: reduce ? 0 : 0.15, ease: 'easeOut' }}
          >
            {/* no landing: the bot opens every thread itself (`openEmpty` above), so an empty one is only a moment */}
            {isEmpty || !thread ? (
              <EmptyThread key={thread?.id ?? bot.id} bot={bot} setup={landingSetup} problem={openProblem} />
            ) : (
              <>
                <Transcript key={thread.id} threadId={thread.id} botName={bot.name} cwd={thread.cwd || bot.workspace} footer={footer} />
                <ThreadSearch threadId={thread.id} />
                <QuoteSelection threadId={thread.id} onAsk={ask} />
              </>
            )}
            {/* the composer in the chat's column (the messages' edges), a 20px gutter at least, 16px under it */}
            <div className="relative shrink-0 px-5 pb-4">
              <div className="chat-column">
                <AnimatePresence initial={false}>
                  {elsewhere.length && !docked.length ? <ElsewhereNotice key="elsewhere" requests={elsewhere} /> : null}
                  {/* one at a time, below what's waiting for the user: approvals first
                      (what the system still has to allow is a row of pills under the latest message: `setupLine`) */}
                  {!docked.length && !elsewhere.length ? (
                    cloudNotice ? <CloudStateNotice key={`cloud-${cloudNotice}`} />
                      : creditOut ? <CreditNotice key="credit" providerId={thread?.providerId} />
                      : claudeSetup ? <ClaudeSetupNotice key="claude-setup" providerId={thread?.providerId ?? bot?.providerId} />
                      : voiceDownload !== null ? <VoiceDownloadNotice key="voice-download" progress={voiceDownload} />
                        : null
                  ) : null}
                  {thread?.held && bot && !docked.length ? <HeldBar key="held" thread={thread} held={thread.held} bot={bot} /> : null}
                  {thread?.place && !docked.length ? <PlaceBar key="place" place={thread.place} /> : null /* LABIB: its message waits for a free place on the cloud computer */}
                  {thread?.goal && !docked.length ? <GoalBar key="goal" thread={thread} /> : null}
                  {docked.length ? <ApprovalBar key="approval" requests={docked} botName={bot.name} /> : null}
                </AnimatePresence>
                {!docked.length ? <AgentHealthSlot bot={bot} /> : null} {/* LABIB: a library agent's health, under what waits for the person */}
                <Composer key={draftKey} thread={thread} bot={bot} draftKey={draftKey} onSend={send} docked={docked.length > 0} />
              </div>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}
