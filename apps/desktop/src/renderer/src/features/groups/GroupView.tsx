// A group's room (features/groups): the bots' conversation with each other and the user. The header is the chat's
// (the group's picture and name; LABIB: which open the team's panel, TeamPanel, item 3), then one
// thread's messages spaced as a chat's (yours at the right; each bot's at the left in grouped bubbles, its avatar beside
// the run's last one, who and when behind a ⋯; AppuBot's notes centred), who is working in this thread (a row per
// member under the messages), and the chat's composer (Stop in Send's place while members work): @Name picks who answers, else the lead (or everyone).
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { currentGroupChat, groupChatOf, groupChats, type Bot, type Group, type GroupChat, type GroupMessage, type Part, type Thread } from '@appubot/protocol';
import { getLocale, groupAuthorName, groupLead, linkMentions, splitFileLines } from '@appubot/chat-core';
import { separatorsWords } from '@labib/ui/chatWords';
import { groupNoteWords } from '@labib/ui/groupNotes'; // LABIB: the room's date lines in the interface's language
import { JumpButton, Separator } from '../chat/Transcript';
import { FindBar } from '../chat/ThreadSearch'; // ⌘F finds in a room too
import { FileTile, ImageBox, PathChip, isPictureFile } from '../chat/MediaParts'; // LABIB: the files a person attaches in a room
import { Copy, MoreHorizontal, Users } from '../../components/ui/icons'; // LABIB: the ⋯ menu's icons went with it (item 3)
import { BotAvatar, Button, Icon, Menu, Spinner, Tooltip, cn, type MenuItem } from '../../components/ui';
import { PanelToggleButton } from '@labib/ui/rail';
import { GroupTile, STRIP_BUTTON } from '../../components/layout/Sidebar';
import { IS_MAC, shortcut } from '../../lib/platform';
import { useStore } from '../../lib/store'; // LABIB: the panel opens from HeaderTools (wave 3 #2)
import { ChatMarkdown } from '../chat/Markdown';
import { Composer } from '../chat/Composer';
import { LiveElapsed } from '../chat/LiveTimer';
import { iso, listWords } from '@labib/ui/appWords'; // LABIB: a member at work, in the interface's language
import { t, useT } from '../../lib/i18n'; // LABIB: in the interface's language (labib.ft.gr.*)
import { syncAnimationsToTimelineOrigin } from '../../lib/animationTimelineSync';
import { QuestionCard } from '../chat/QuestionCard';
import { FormCard } from '../chat/FormCard';
import { ApprovalBar } from '../chat/ApprovalBar';
import { GoalCard } from '../chat/GoalBar';
import { call, loadConversation } from '../../lib/actions';
import { ModelPicker } from '../providers/ModelPicker';
import { DitherBackground } from '../chat/DitherBackground';
import { ChatBackground } from '../chat/ChatBackground';
import { useAppearancePrefs, useMessagesTheme } from '../../lib/appearance';
import { Bubble } from '../chat/Bubble';
import { BUBBLE_CORNERS, REPLY_BUBBLE } from '../chat/AgentTurn';
// LABIB: no SENT_BUBBLE here, your message in a room is the chat's quiet bubble (wave 3 #1)
import { usePlaceWords } from '../chat/PlaceBar'; // LABIB
import { AGENT_SIDE_BLOCK, AGENT_SIDE_COLUMN, AGENT_SIDE_NAME, SENT_SIDE_COLUMN, SIDE_ROW, detailsAlign } from '../chat/chatSides'; // LABIB: English's sides in Arabic too (owner, wave 2 #2)
import { pageIsRtl } from '../../components/ui/menuKeys';
import { CRUMB_CAPSULE, HEADER_STRIP } from '../chat/ChatHeader'; // LABIB: the capsule's look went with wave 3 #2
import { QUIET_BUBBLE, ReplyHead } from '../chat/ReplyHead'; // LABIB: the chat's look in a team's room too (wave 3 #1)
import { HeaderButtons, HeaderIdentity } from '../chat/HeaderTools'; // LABIB: the chat's header in a team's room (wave 3 #2)
import { roleLine } from '@labib/ui/appWords'; // LABIB: the team's role line in its header (wave 3 #2)
import { useCloudLink } from '../cloud/cloudClient'; // LABIB: the screen button on a cloud computer only
import { loadGroup, loadOlderGroup, memberWorkingSince, updateGroup, sendGroupMessage, stopGroup } from './groups'; // LABIB: New thread, Delete and the threads are the team panel's (item 3)


function timeOf(t: number): string { return new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }); }

// LABIB: exported for its test (features/groups/TeamPanel.test.ts)
export function GroupHeader({ group }: { group: Group; chat: GroupChat }) {
  const allBots = useStore((s) => s.bots);
  const members = group.botIds.map((id) => allBots.find((b) => b.id === id)).filter((b): b is Bot => !!b);
  const panelOpen = useStore((s) => s.rightOpen);
  // LABIB: wave 3 #2: the team's tile, name and role line, and its icon buttons: the screen (its panel's Computer tab, a
  // cloud computer only) and the team panel; a team has no call and no browser of its own
  const remote = useCloudLink((s) => s.computer === 'cloud') || (import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).has('screen'));
  return (
    // the chat's own header (ChatHeader): a clear strip, the team in its middle and its buttons at the end
    <header className={HEADER_STRIP} style={panelOpen ? undefined : { paddingInlineEnd: 'calc(12px + var(--wco-end))' }} /* LABIB: the window's buttons' side */>
      <div className="flex items-center justify-start">
        <PanelToggleButton kit={{ Tooltip }} mac={IS_MAC} shortcut={shortcut('B')} controls="lb-chats-panel" tooltipSide="bottom" className={STRIP_BUTTON} />
      </div>
      <div className={CRUMB_CAPSULE}>
        <HeaderIdentity picture={<GroupTile members={members} size={24} bare />} name={group.name} role={roleLine(group)} label={t('labib.app.header.botAria', { bot: group.name })} />
      </div>
      {/* LABIB: the team's end: its screen and panel buttons (HeaderTools, wave 3) */}
      <div className="flex min-w-0 items-center justify-end">
        <HeaderButtons screen={remote} team />
      </div>
    </header>
  );
}

/** the same author within 5 minutes: one run, the avatar only at its last bubble */
function sameRun(a: GroupMessage | undefined, b: GroupMessage | undefined): boolean {
  return !!a && !!b && a.from.kind === b.from.kind && a.from.botId === b.from.botId && Math.abs(b.createdAt - a.createdAt) < 5 * 60_000;
}

/** who wrote it and when, behind a ⋯ that shows on hover, with Copy */
function MessageDetails({ m }: { m: GroupMessage }) {
  return (
    <span className="shrink-0 self-center opacity-0 transition-opacity group-hover/msg:opacity-100 focus-within:opacity-100 ab-within data-expanded:opacity-100">
      <Menu
        align={detailsAlign(m.from.kind === 'user' ? 'left' : 'right', pageIsRtl()) /* LABIB: into the room's middle, whatever the language */}
        trigger={(props) => <button {...props} type="button" aria-label={t('labib.ft.gr.details') /* LABIB: Arabic */} className="ab-pill grid size-6 place-items-center rounded-md text-muted hover:bg-fg/5 hover:text-fg"><Icon icon={MoreHorizontal} size={15} /></button>}
        items={[
          // LABIB: Arabic
          { label: m.from.kind === 'user' ? t('labib.ft.gr.you') : groupAuthorName(m.from), hint: timeOf(m.createdAt), onSelect: () => {}, disabled: true },
          'separator',
          { label: t('labib.ft.gr.copy'), icon: Copy, onSelect: () => { void navigator.clipboard.writeText(m.text); } },
        ]}
      />
    </span>
  );
}

/**
 * One room message, in the bubbles of a chat with one bot (`SENT_BUBBLE`, `REPLY_BUBBLE` and its run corners): yours
 * at the right in the group's colour; each bot's at the left, its picture beside the first bubble of its run and its
 * name (in its colour) over it; the ⋯ beside it for who and when, and Copy. AppuBot's notes centred.
 */
function RoomMessage({ m, prev, next, members, mine, leaderId }: { m: GroupMessage; prev: GroupMessage | undefined; next: GroupMessage | undefined; members: readonly Bot[]; mine: { fill: string; ink: string }; /** LABIB: the team leader, who wears the star in it (feedback 2026-12-20 #6) */ leaderId?: string }) {
  const labibId = useStore((s) => s.system?.officeManagerId);
  const bot = useStore((s) => (m.from.kind === 'bot' ? s.bots.find((b) => b.id === m.from.botId) : undefined));
  // files attached by path ("Files: …" lines) as the chat's path chips, the rest with @Name as the bot's chip
  const { body, paths } = useMemo(() => splitFileLines(m.text), [m.text]);
  const text = useMemo(() => linkMentions(body, members), [body, members]);
  const first = !sameRun(prev, m);
  const themed = useMessagesTheme();
  // a chat's rhythm: 14px under each author's last bubble, 3px between bubbles of one run
  const gap = sameRun(m, next) ? 'pb-[3px]' : 'pb-3.5';
  if (m.from.kind === 'system') {
    // LABIB: the core's note ("Goal paused: …", "Stopped.") in the interface's language (@labib/ui/groupNotes)
    return <div className="flex justify-center px-1 pb-3.5"><span dir="auto" className="ab-pill squircle rounded-control-sm bg-surface-2 px-3 py-1 text-note text-muted">{groupNoteWords(m.text, getLocale())}</span></div>;
  }
  const inRun = sameRun(m, next);
  const spot = first ? (inRun ? 'first' : 'only') : inRun ? 'middle' : 'last';
  if (m.from.kind === 'user') {
    // LABIB: the files attached (`GroupMessage.files`): pictures as themselves, the rest as tiles (name, size, icon),
    // over the words; "Uploading…" while the copy shown here is on its way
    const files = m.files ?? [];
    const sending = m.id.startsWith('local:') ? t('labib.lo.send.uploading') : undefined;
    const pictures = files.filter(isPictureFile);
    const attached = files.length ? (
      <>
        {pictures.length ? <ImageBox pictures={pictures.map((file) => ({ file, sending }))} /> : null}
        {files.filter((f) => !isPictureFile(f)).map((f) => <FileTile key={f.id} file={f} sending={sending} />)}
      </>
    ) : null;
    const words = text || paths.length;
    const bubble = !words ? null : themed ? (
          // the Messages theme: the theme's own bubble, the run's last one with the tail
          <Bubble side="out" at={m.createdAt} spot={spot} className="w-max max-w-[80%]">
            {paths.length ? <div className="mb-1.5 flex flex-wrap justify-end gap-1.5 last:mb-0">{paths.map((p) => <PathChip key={p} path={p} />)}</div> : null}
            {text ? <ChatMarkdown text={text} variant="user" /> : null}
          </Bubble>
        ) : (
        // LABIB: the theme's quiet surface tone, not the team's colour (wave 3 #1)
        <div className={cn(QUIET_BUBBLE, 'max-w-[80%]')}>
          {paths.length ? <div className="mb-1.5 flex flex-wrap justify-end gap-1.5 last:mb-0">{paths.map((p) => <PathChip key={p} path={p} />)}</div> : null}
          {text ? <ChatMarkdown text={text} variant="user" /> : null}
        </div>
        );
    return (
      // the room's grey and ink, resolved here (a custom property's var() is read where it is set), so the bubble below
      // can set --ab-fg for its own text without its fill following it
      <div className={cn('group/msg flex w-full items-center justify-end gap-1.5 px-1', SIDE_ROW, gap) /* LABIB: on the right in Arabic too */} style={{ '--ab-room-sent': 'color-mix(in srgb, var(--ab-fg) 13%, var(--ab-content))', '--ab-room-sent-ink': 'var(--ab-fg)' } as React.CSSProperties}>
        <MessageDetails m={m} />
        {/* LABIB: with files, they stand over the words in one column on your side */}
        {attached ? <div data-image-gallery className={cn('flex max-w-[80%] min-w-0 flex-col items-end gap-1', SENT_SIDE_COLUMN)}>{attached}{bubble}</div> : bubble}
      </div>
    );
  }
  const name = groupAuthorName(m.from);
  if (!themed) {
    // LABIB: outside the Messages theme an agent's message is plain text under a line with its picture and its name in
    // its colour, on the first of its run (wave 3 #1, ReplyHead.tsx); ⋯ at the line's end while hovered
    return (
      <div className={cn('group/msg flex w-full min-w-0 flex-col px-1', gap)}>
        {first ? <ReplyHead bot={bot} name={name} colored /> : null}
        <div className={cn('flex w-full min-w-0 items-start gap-1.5', SIDE_ROW)}>
          <div className="min-w-0 flex-1"><ChatMarkdown text={text} className="chat-reply-flat" /></div>
          <MessageDetails m={m} />
        </div>
      </div>
    );
  }
  return (
    <div className={cn('group/msg flex w-full items-start gap-2 px-1', SIDE_ROW, gap) /* LABIB: picture, name and bubble on the left in Arabic too */}>
      <span className="w-[28px] shrink-0">{first ? (bot ? <BotAvatar bot={bot} size={28} chief={bot.id === leaderId || bot.id === labibId} still /> : <span className="grid size-7 place-items-center rounded-full bg-surface-2 text-muted"><Icon icon={Users} size={13} /></span>) : null}</span>
      {themed ? (
        <Bubble side="in" at={m.createdAt} spot={spot} className="w-fit max-w-[80%]">
          {first ? <div className="mb-0.5 truncate text-ui leading-5 font-semibold" style={{ color: bot ? `color-mix(in srgb, ${bot.color} 82%, var(--ab-fg))` : undefined }}>{name}</div> : null}
          <ChatMarkdown text={text} />
        </Bubble>
      ) : ( // LABIB: an agent's reply on the agents' side (chatSides, wave 2)
      <div className={cn('flex min-w-0 flex-1 flex-col items-start', AGENT_SIDE_COLUMN)}>
        {first ? <div className={cn('mb-1 max-w-full truncate ps-1 text-note leading-4 font-semibold', AGENT_SIDE_NAME)} style={{ color: bot ? `color-mix(in srgb, ${bot.color} 82%, var(--ab-fg))` : undefined }}>{name}</div> : null}
        <div className={cn('flex max-w-full min-w-0 items-center gap-1.5', SIDE_ROW)}>
          <div className={cn(REPLY_BUBBLE, BUBBLE_CORNERS[spot])}>
            <ChatMarkdown text={text} />
          </div>
          <MessageDetails m={m} />
        </div>
      </div>
      )}
      {themed ? <MessageDetails m={m} /> : null}
    </div>
  );
}

/** a member at work, under the room's messages like a chat's working row: its avatar's working motion and for how long */
function MemberWorkingRow({ groupId, botId }: { groupId: string; botId: string }) {
  const bot = useStore((s) => s.bots.find((b) => b.id === botId));
  const needsYou = useStore((s) => s.threads.some((t) => t.source === 'group' && t.groupId === groupId && t.botId === botId && t.status === 'waiting'));
  const [since] = useState(() => memberWorkingSince(groupId, botId));
  const t = useT(); // LABIB: in the interface's language, as a chat's working row
  // LABIB: its turn waits for a free place on the cloud computer
  const waits = useStore((s) => s.threads.some((x) => x.source === 'group' && x.groupId === groupId && x.botId === botId && !!x.place));
  const place = usePlaceWords();
  if (!bot) return null;
  return (
    <div ref={syncAnimationsToTimelineOrigin} role="status" className={cn('flex w-fit items-center gap-2 px-1 py-1', SIDE_ROW, AGENT_SIDE_BLOCK) /* LABIB: the agents' side, the left, in Arabic too */}>
      <BotAvatar bot={bot} size={26} mood={needsYou ? 'needs-you' : waits ? undefined /* LABIB */ : 'working'} />
      <span className={cn('text-copy leading-normal text-muted', !needsYou && !waits && 'shimmer-group')}>
        {waits ? place.agent(bot.name) /* LABIB */ : needsYou ? t('labib.app.work.botWaiting', { bot: iso(bot.name) }) : <>{t('labib.app.work.botWorking', { bot: iso(bot.name) })} · <span className="tabular-nums"><LiveElapsed since={since} /></span></>}
      </span>
    </div>
  );
}

type QuestionPart = Extract<Part, { type: 'question' }>;

/** The members' own threads for one of the group's threads (each answers it in a hidden thread of its own). */
function useMemberThreads(group: Group, chatId: string): Thread[] {
  const threads = useStore((s) => s.threads);
  return useMemo(() => threads.filter((t) => t.source === 'group' && t.groupId === group.id && (t.groupChatId ?? group.id) === chatId), [threads, group.id, chatId]);
}

/**
 * What the members ask while they work (a question, a form, a Vault card, a request card): it is raised in the
 * member's hidden thread, so the room reads it from there and shows it here under the messages, as the bot's chat
 * would, answered in place.
 */
function RoomAsks({ group, chatId }: { group: Group; chatId: string }) {
  const mine = useMemberThreads(group, chatId);
  const busy = useMemo(() => mine.filter((t) => t.status === 'waiting' || t.status === 'running'), [mine]);
  // a member waiting on a question: read its thread (the question card's form comes with the message)
  useEffect(() => { for (const t of busy) void loadConversation(t.id); }, [busy]);
  const convo = useStore((s) => s.convo);
  const bots = useStore((s) => s.bots);
  const asks = useMemo(() => busy.flatMap((t) => {
    const c = convo[t.id];
    if (!c) return [];
    const last = [...c.ids].reverse().map((id) => c.byId[id]).find((m) => m?.role === 'agent');
    if (!last) return [];
    return last.parts.filter((p): p is QuestionPart => p.type === 'question' && p.answer === undefined && p.values === undefined && !p.declined).map((part) => ({ part, bot: bots.find((b) => b.id === t.botId) }));
  }), [busy, convo, bots]);
  if (!asks.length) return null;
  return (
    <>
      {asks.map(({ part, bot }) => ( // LABIB: its questions on the agents' side (chatSides, wave 2)
        <div key={part.questionId} className={cn('flex w-full items-end gap-2 px-1 pb-3.5', SIDE_ROW)}>
          <span className="w-[26px] shrink-0">{bot ? <BotAvatar bot={bot} size={26} mood="needs-you" /> : null}</span>
          <div className="min-w-0 max-w-[88%] flex-1">
            {part.form ? <FormCard part={part} botName={bot?.name ?? 'A bot'} botId={bot?.id} expired={false} /> : <QuestionCard part={part} botName={bot?.name ?? 'A bot'} expired={false} />}
          </div>
        </div>
      ))}
    </>
  );
}

/** The members' approvals waiting in their hidden threads for this group thread: docked on the room's composer, as in a chat. */
function useRoomApprovals(group: Group, chatId: string) {
  const mine = useMemberThreads(group, chatId);
  const all = useStore((s) => s.pendingPermissions);
  return useMemo(() => { const ids = new Set(mine.map((t) => t.id)); return all.filter((p) => ids.has(p.threadId)).sort((a, b) => a.createdAt - b.createdAt); }, [mine, all]);
}

/**
 * The model every member answers this group on (`Group.providerId`/`modelId`/`effort`): "Each bot's own" until one is
 * picked, then that agent and model for all of them (each in its own group thread), with its effort.
 */
function GroupModelPicker({ group }: { group: Group }) {
  const fallback = useStore((s) => s.settings?.defaultProviderId ?? 'claude-code');
  const defaultEffort = useStore((s) => s.settings?.defaultEffort ?? 'medium');
  const picked = !!group.providerId;
  const providerId = group.providerId ?? fallback;
  return (
    <ModelPicker
      context="bot"
      variant="chrome"
      side="top"
      align="end"
      label={t('labib.ft.gr.model') /* LABIB: Arabic */}
      providerId={providerId}
      modelId={group.modelId ?? ''}
      effort={group.effort ?? ''}
      defaultEffort={defaultEffort}
      // nothing picked: no effort to set (each bot keeps its own)
      efforts={picked ? undefined : []}
      unset={{ label: t('labib.ft.gr.ownModel') /* LABIB: Arabic */, on: !picked, onReset: () => void updateGroup(group.id, { providerId: '' }) }}
      onChange={(n) => void updateGroup(group.id, {
        ...(n.providerId !== undefined && n.providerId !== group.providerId ? { providerId: n.providerId, modelId: n.modelId ?? '' } : n.modelId !== undefined ? { modelId: n.modelId } : {}),
        ...(n.effort !== undefined ? { effort: n.effort } : {}),
      })}
    />
  );
}

function RoomComposer({ group, chatId, working, members, onSend }: { group: Group; chatId: string; working: boolean; members: readonly Bot[]; onSend: (text: string, files?: readonly File[]) => Promise<boolean> }) {
  const pending = useRoomApprovals(group, chatId);
  // the group's goal in this thread, if one is on or just ended
  const goal = groupChats(group).find((c) => c.id === chatId)?.goal;
  const asker = useStore((s) => (pending.length ? s.bots.find((b) => b.id === pending[0]!.botId) : undefined));
  // the + menu: name a member (they answer it) or everyone (typing @ offers the same, at the caret: Composer's menu)
  const mentionItems = useCallback((insert: (text: string) => void): MenuItem[] => [
    // LABIB: Arabic
    ...members.map((b) => ({ label: t('labib.ft.gr.ask', { name: b.name }), leading: <BotAvatar bot={b} size={16} still />, onSelect: () => insert(`@${b.name} `) })),
    ...(members.length > 1 ? [{ label: t('labib.ft.gr.askAll'), icon: Users, onSelect: () => insert('@everyone ') }] : []),
  ], [members]);
  // the chat's own composer, words only: the room takes no files, and the pickers under it belong to a bot's thread
  return (
    <div className="relative shrink-0 px-5 pb-4">
      <div className="chat-column">
        {/* LABIB: Arabic */}
        {pending.length ? <ApprovalBar requests={pending} botName={asker?.name ?? t('labib.ft.gr.aBot')} /> : goal ? <GoalCard goal={goal} unit="messages" onAct={(action) => void call('groups.goal', { id: group.id, ...(chatId !== group.id ? { chatId } : {}), action }, { errorTitle: t('labib.ft.gr.goalFailed') })} /> : null}
        <Composer
          key={chatId}
          docked={pending.length > 0}
          draftKey={`group:${chatId}`}
          placeholder={t('labib.ft.gr.message', { name: group.name }) /* LABIB: Arabic */}
          plain
          onStop={working ? () => void stopGroup(group.id) : undefined}
          addItems={mentionItems}
          mentionable={members}
          footer={<GroupModelPicker group={group} />}
          onVoiceText={(text) => onSend(text)}
          onSend={(text, _images, files) => onSend(text, files) /* LABIB: attached files go too */}
        />
      </div>
    </div>
  );
}

/** What an empty group's landing offers: things a few bots really do together, the first always the same. */
function groupSuggestions(members: readonly Bot[]): string[] {
  const [a, b] = members;
  // LABIB: in the interface's language (what is sent is what the chip says), the mentions as they are
  return [
    t('labib.ft.gr.sugHi'),
    ...(a && b ? [t('labib.ft.gr.sugDraft', { a: a.name, b: b.name })] : []),
    t('labib.ft.gr.sugLaunch'),
    t('labib.ft.gr.sugResearch'),
  ].slice(0, 4);
}

/**
 * An empty group thread (the chat's own landing, EmptyThread): the group's turning ring of bots, "Message <group>",
 * who is in it and who leads, and a few things to hand them that send on click. GroupView puts the dithered field behind.
 */
function GroupLanding({ group, members, loaded, failed, onRetry, onPick }: { group: Group; members: readonly Bot[]; loaded: boolean; failed: boolean; onRetry: () => void; onPick: (text: string) => void }) {
  const suggestions = useMemo(() => groupSuggestions(members), [members]);
  const lead = members.find((b) => b.id === group.leadId) ?? members.find((b) => b.chief);
  // LABIB: the names listed in the interface's language, each kept whole
  const who = members.length ? listWords(members.map((b) => b.name)) : t('labib.ft.gr.noBotsYet');
  return (
    <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center overflow-y-auto px-6 pb-8">
      <div className="chat-column flex animate-[message-enter_240ms_var(--ease-out-quint)_both] flex-col items-center text-center">
        <GroupTile members={[...members]} size={members.length > 1 ? 76 : 44} />
        {/* LABIB: Arabic */}
        <h1 className="lb-title mt-4 text-[32px] leading-[1.15] font-normal tracking-[-0.015em] text-fg/95">{t('labib.ft.gr.message', { name: iso(group.name) })}</h1>
        <p className="mt-2 max-w-[30rem] text-copy leading-relaxed text-muted">
          {loaded ? (lead ? t('labib.ft.gr.togetherLead', { who, lead: iso(lead.name) }) : t('labib.ft.gr.together', { who })) : failed ? t('labib.ft.gr.readFailed') : t('labib.ft.gr.loading')}
        </p>
        {failed && !loaded ? <Button size="sm" className="mt-4" onClick={onRetry}>{t('chat.failure.retry')}</Button> : null}
        {loaded && members.length ? (
          <div className="mt-6 flex flex-wrap justify-center gap-2">
            {/* LABIB: suggestions written in either language (dir=auto) */}
            {suggestions.map((s) => (
              <button
                key={s}
                type="button"
                dir="auto"
                onClick={() => onPick(s)}
                className="ab-press ab-pill squircle inline-flex h-9 items-center rounded-control bg-[color-mix(in_srgb,var(--ab-fg)_5%,var(--ab-content))] px-3.5 text-copy font-medium text-fg-2 shadow-edge hover:bg-[color-mix(in_srgb,var(--ab-fg)_9%,var(--ab-content))] hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-bg),0_0_0_4px_var(--ab-ring)]"
              >
                {s /* LABIB: a chip is `s` (`t` says the words), in its own direction */}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function GroupView() {
  const group = useStore((s) => s.groups.find((g) => g.id === s.selectedGroupId));
  const chat = group ? currentGroupChat(group) : undefined;
  const chatId = chat?.id;
  const messages = useStore((s) => (chatId ? s.groupMessages[chatId] : undefined)) ?? [];
  const loaded = useStore((s) => (chatId ? !!s.groupLoaded[chatId] : false));
  const conn = useStore((s) => s.conn);
  const { animatedBackground, chatBackground } = useAppearancePrefs();
  const overPicture = chatBackground !== 'none';
  const allBots = useStore((s) => s.bots);
  const members = useMemo(() => (group ? group.botIds.map((b) => allBots.find((x) => x.id === b)).filter((b): b is Bot => !!b) : []), [group, allBots]);
  const more = useStore((s) => (chatId ? !!s.groupMore[chatId] : false));
  const scroller = useRef<HTMLDivElement>(null);
  const [stuck, setStuck] = useState(true);
  const id = group?.id;
  /** the thread whose messages couldn't be read: the room says so, with Try again */
  const [failed, setFailed] = useState<string | null>(null);
  const read = useCallback((groupId: string, chat: string) => {
    void loadGroup(groupId, chat).then((ok) => setFailed((f) => (ok ? (f === chat ? null : f) : chat)));
  }, []);
  useEffect(() => { if (id && chatId && conn === 'connected') read(id, chatId); }, [id, chatId, conn, loaded, read]);
  // the members working in this thread (a computer from before threads doesn't say where: all of them)
  const working = group ? group.working.filter((b) => !group.workingIn?.[b] || group.workingIn[b] === chatId) : [];
  // the chat's date lines too: at the start and wherever the room picks up again after a while
  const rows = useMemo(() => {
    const list = messages.filter((m) => groupChatOf(m) === chatId);
    const labels = separatorsWords(list); // LABIB: «اليوم 8:52 م» in Arabic, as the chat's own
    return list.map((m, i, l) => ({ m, prev: labels[i] ? undefined : l[i - 1], next: labels[i + 1] ? undefined : l[i + 1], label: labels[i] ?? null }));
  }, [messages, chatId]);
  // follow the end while new messages come, unless the user scrolled up; sending (or the arrow) goes back to it
  const count = rows.length;
  const busy = working.join(',');
  useLayoutEffect(() => { const el = scroller.current; if (el && stuck) el.scrollTop = el.scrollHeight; }, [count, busy, chatId, stuck]);
  /** when the reader left the end: the bots' messages after it are new to them, and the arrow counts them */
  const [leftAt, setLeftAt] = useState<number | null>(null);
  /** our own glide to the end: its scroll events aren't the reader leaving it */
  const gliding = useRef(0);
  useEffect(() => { setStuck(true); setLeftAt(null); }, [chatId]);
  const latest = rows[rows.length - 1]?.m.createdAt ?? 0;
  const fresh = leftAt === null ? 0 : rows.reduce((n, r) => n + (r.m.from.kind === 'bot' && r.m.createdAt > leftAt ? 1 : 0), 0);
  // older messages, a page at a time, as the reader nears the top; where they were reading stays put
  const [paging, setPaging] = useState(false);
  const anchor = useRef<{ height: number; top: number } | null>(null);
  const firstId = rows[0]?.m.id;
  useLayoutEffect(() => {
    const el = scroller.current;
    const at = anchor.current;
    anchor.current = null;
    if (el && at && !stuck) el.scrollTop = at.top + (el.scrollHeight - at.height);
  }, [firstId]);
  /** the next older page, where the reader is staying put; whether any came */
  const older = async (): Promise<boolean> => {
    const el = scroller.current;
    if (!id || !chatId || !el) return false;
    setPaging(true);
    anchor.current = { height: el.scrollHeight, top: el.scrollTop };
    try { return await loadOlderGroup(id, chatId); } finally { setPaging(false); }
  };
  const pageOlder = (el: HTMLElement) => {
    if (!more || paging || el.scrollTop > 200) return;
    void older();
  };
  const transcript = useRef<HTMLDivElement>(null);
  const onScroll = () => {
    const el = scroller.current;
    if (!el) return;
    const atEnd = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
    if (atEnd) gliding.current = 0;
    if (!atEnd && Date.now() < gliding.current) return;
    setStuck(atEnd);
    setLeftAt((l) => (atEnd ? null : l ?? latest));
    pageOlder(el);
  };
  const toEnd = () => {
    const el = scroller.current;
    setStuck(true);
    setLeftAt(null);
    if (!el) return;
    gliding.current = Date.now() + 600;
    el.scrollTo({ top: el.scrollHeight, behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  };
  const send = useCallback(async (text: string, files: readonly File[] = []): Promise<boolean> => {
    if (!id || !chatId) return false;
    setStuck(true);
    setLeftAt(null);
    return sendGroupMessage(id, chatId, text, files); // LABIB: attached files go too
  }, [id, chatId]);
  // your bubbles wear the group's colour (its lead's, else its first member's), as a chat's wear its bot's
  // your own messages in a room are a neutral grey a step lighter than the bots' bubbles, never a bot's colour: in a
  // room of several bots one bot's colour reads as that bot's (the owner's call, 2026-11-18)
  const mine = { fill: 'var(--ab-room-sent)', ink: 'var(--ab-room-sent-ink)' };
  if (!group || !chat || !chatId) return null;
  const empty = !rows.length && !working.length;
  // a tap on the field ripples in a member's colour, a different one at random each time
  const memberColours = members.map((b) => b.color);
  return (
    <div className={cn('chat-wallpaper relative isolate flex h-full min-w-0 flex-1 flex-col', overPicture && 'chat-over-picture')}>
      <ChatBackground />
      <GroupHeader group={group} chat={chat} />
      <div className="relative flex min-h-0 flex-1 flex-col">
        {/* the chat's landing: the dithered field fills an empty thread, continuous under the composer */}
        {empty && animatedBackground && chatBackground === 'none' ? <DitherBackground colours={memberColours} /> : null}
        {empty ? (
          <GroupLanding key={chatId} group={group} members={members} loaded={loaded} failed={failed === chatId} onRetry={() => read(group.id, chatId)} onPick={(text) => void send(text)} />
        ) : (
          // the transcript's own frame: a 20px gutter, the scrollbar's track outside the chat's column, its resting gap at the end
          <div className="relative flex min-h-0 flex-1 flex-col">
          <div ref={scroller} onScroll={onScroll} className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto px-5 [overflow-anchor:none] [scrollbar-gutter:stable]">
            <div ref={transcript} className="chat-column flex flex-col pt-4">
              {failed === chatId && !loaded ? (
                <div className="flex items-center justify-center gap-3 pb-3.5">
                  <span className="text-ui text-muted">{t('labib.ft.gr.readFailed')}</span>
                  <Button size="sm" onClick={() => read(group.id, chatId)}>{t('chat.failure.retry')}</Button>
                </div>
              ) : null}
              {paging ? <div className="flex justify-center pb-3 text-muted"><Spinner size={14} /></div> : null}
              {rows.map(({ m, prev, next, label }) => (
                <Fragment key={m.id}>
                  {label ? <Separator label={label} /> : null}
                  <RoomMessage m={m} prev={prev} next={next} members={members} mine={mine} leaderId={groupLead(group, members)?.id} />
                </Fragment>
              ))}
              <RoomAsks group={group} chatId={chatId} />
              {working.map((b) => <MemberWorkingRow key={b} groupId={group.id} botId={b} />)}
              <div aria-hidden className="h-11 shrink-0" />
            </div>
          </div>
          <JumpButton show={!stuck} fresh={fresh} onJump={toEnd} />
          <FindBar scope={chatId} root={() => transcript.current} onJump={() => { setStuck(false); setLeftAt((l) => l ?? latest); }} />
          </div>
        )}
        <RoomComposer group={group} chatId={chatId} working={working.length > 0} members={members} onSend={send} />
      </div>
    </div>
  );
}
