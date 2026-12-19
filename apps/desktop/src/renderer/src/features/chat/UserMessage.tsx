// A sent message (after Synara's user bubble, MIT): right-aligned, in the bot's colour (chat-core `sentBubble`: a
// text-message chat with that bot), user-variant markdown in its ink; the pictures you sent (pasted or attached) right
// over it in one box, their right edges on the bubble's, files as tiles; copy and (i) (where it was sent from, the exact time: MessageActions) show on hover to the bubble's
// left. Under it only the bot's reaction and, for a routine's prompt, "Routine" (it reads as yours otherwise).
// In the Messages theme (lib/appearance.ts) the bubble is the theme's own (`Bubble`: neutral, a tail, the time and
// ticks inside) and the bot's reaction sits on its bottom edge.
import { memo, useEffect, useMemo, useState } from 'react';
import type { Message, Part } from '@appubot/protocol';
import { AlertCircle, Bot as BotIcon, Clock, EyeOff, Repeat } from '../../components/ui/icons';
import { Icon, cn } from '../../components/ui';
import { SENDING_QUIET_MS, WAITING_QUIET_MS, linkMentions, sendLook, splitFileLines } from '@appubot/chat-core'; // LABIB: no `sentBubble`, your bubble is the theme's quiet tone (wave 3 #1)
import { call } from '../../lib/actions';
import { useT, t as say, useLocale } from '../../lib/i18n'; // LABIB: `say`, the words in the interface's language (labib.app.c.*)
import { useStore } from '../../lib/store';
import { useMessagesTheme } from '../../lib/appearance';
import { Bubble } from './Bubble';
import { ChatMarkdown } from './Markdown';
import { MessageActions } from './MessageActions';
import { SENT_SIDE, SENT_SIDE_COLUMN, SENT_SIDE_LINE, SIDE_ROW } from './chatSides'; // LABIB: your messages on the right in Arabic too
import { ReactionChip } from './Reactions';
import { FileTile, ImageBox, PathChip, isPictureFile, type Picture } from './MediaParts';
import { useCloudFiles } from '../cloud/cloudClient';
import { VoiceNote, type VoicePart } from '../voice/VoiceNote';
import { MAC_KEY, discardSend, isLocalId, retrySend, useOutbox, type QueuedSend } from '../../lib/outbox';
import { editUnsent } from './editSend';
import { canUnsend, editWaiting, editable, sendAgain, unsendWaiting } from './queued';
import { iso } from '@labib/ui/appWords'; // LABIB: names kept whole in Arabic
import { t as lo } from '../../lib/i18n'; // LABIB: in the interface's language (labib.lo.*)
import { QUIET_BUBBLE } from './ReplyHead'; // LABIB: your bubble in the theme's quiet surface tone (wave 3 #1)

/** How a message still on its way looks now: sent as far as the eye can tell for its first second, then pending. */
function useSendLook(q: QueuedSend | undefined): 'quiet' | 'pending' | 'failed' | null {
  const [now, setNow] = useState(() => Date.now());
  const look = q ? sendLook(q.state, q.sentAt, now) : null;
  useEffect(() => {
    if (look !== 'quiet' || !q) return;
    const t = setTimeout(() => setNow(Date.now()), Math.max(0, q.sentAt + SENDING_QUIET_MS - Date.now()) + 20);
    return () => clearTimeout(t);
  }, [look, q?.sentAt]); // eslint-disable-line react-hooks/exhaustive-deps
  return look;
}

/** what a message waits on, in words (only shown once it has waited a second) */
function waitingText(q: QueuedSend): string {
  if (q.state === 'uploading') {
    const n = q.files?.length ?? 0;
    // LABIB: Labib's words through t()/lo(), in Arabic too
    return n > 1 ? lo('labib.lo.send.uploadingOf', { n: Math.min((q.uploaded ?? 0) + 1, n), total: n }) : lo('labib.lo.send.uploading');
  }
  if (q.state === 'sending') return lo('labib.lo.send.sending');
  if (isLocalId(q.threadId)) return lo('labib.lo.send.starting');
  return lo(q.key === MAC_KEY ? 'labib.lo.send.waitLabib' : 'labib.lo.send.waitComputer');
}

/** A file's line on a message still on its way: uploaded, uploading, or waiting its turn. */
function fileSending(q: QueuedSend, i: number): string {
  if (q.state === 'failed') return '';
  if (i < (q.uploaded ?? 0)) return lo('labib.lo.send.uploaded'); // LABIB: Labib's words through t()/lo(), in Arabic too
  return q.state === 'uploading' && i === (q.uploaded ?? 0) ? lo('labib.lo.send.uploading') : '';
}

/** Under a message still on its way (lib/outbox.ts): a small clock once it has waited a second, or "Not sent". */
function SendState({ q, look }: { q: QueuedSend; look: 'quiet' | 'pending' | 'failed' }) {
  if (look === 'quiet') return null;
  if (look === 'pending') {
    return ( // LABIB: your lines stay on your side (chatSides, wave 2)
      <div className={cn('flex h-6 items-center justify-end gap-1 pe-0.5 text-[11px] text-muted', SENT_SIDE_LINE)} role="status">
        <Icon icon={Clock} size={11} />{waitingText(q)}
      </div>
    );
  }
  return (
    <div className={cn('flex min-h-6 items-center justify-end gap-2 pe-0.5 text-[11px] text-danger', SENT_SIDE_LINE)} role="alert" title={q.error}>
      <Icon icon={AlertCircle} size={12} />{say('labib.app.c.notSent') /* LABIB: Arabic */}
      <button type="button" className="font-medium text-fg-2 underline-offset-2 hover:underline" onClick={() => retrySend(q.localId)}>{say('labib.app.c.tryAgain')}</button>
      <button type="button" className="text-muted underline-offset-2 hover:underline" onClick={() => editUnsent(q.localId)}>{say('labib.app.c.edit')}</button>
      <button type="button" className="text-muted underline-offset-2 hover:underline" onClick={() => discardSend(q.localId)}>{say('labib.app.c.delete')}</button>
    </div>
  );
}

/**
 * Under a message the bot hasn't read yet because it is still on the job before it (an agent that can't take a message
 * into its running turn; chat-core `waitingSends`): it says so once it has waited a moment, and offers to end the job
 * in hand so it is read now (`chat.cancel` `keepQueued`; the composer's Stop would drop the message too). The look is
 * `SendState`'s.
 */
function WaitsForBot({ msg, botName }: { msg: Message; botName?: string }) {
  const t = useT();
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setShown(true), WAITING_QUIET_MS);
    return () => clearTimeout(timer);
  }, []);
  if (!shown) return null;
  // while it hasn't been read it can still change: taken back into the composer, or taken back (a computer from
  // before can't take one message back)
  const unsend = canUnsend();
  const act = (fn: () => Promise<unknown>) => { if (busy) return; setBusy(true); void fn().finally(() => setBusy(false)); };
  const threadId = msg.threadId;
  return (
    <div className={cn('flex min-h-6 items-center justify-end gap-2 pe-0.5 text-[11px] text-muted', SENT_SIDE_LINE)} role="status">
      <span className="inline-flex items-center gap-1"><Icon icon={Clock} size={11} />{say('labib.app.c.waits', { bot: botName ? iso(botName) : say('labib.app.c.yourBot') }) /* LABIB: Arabic */}</span>
      <button type="button" className="font-medium text-fg-2 underline-offset-2 hover:underline" onClick={() => void call('chat.cancel', { threadId, keepQueued: true }, { errorTitle: t('composer.stopFailed') })}>{say('labib.app.c.stopRead')}</button>
      {unsend && editable(msg) ? <button type="button" disabled={busy} className="text-muted underline-offset-2 hover:underline" onClick={() => act(() => editWaiting(msg))}>{t('chat.send.edit')}</button> : null}
      {unsend ? <button type="button" disabled={busy} className="text-muted underline-offset-2 hover:underline" onClick={() => act(() => unsendWaiting(msg))}>{t('chat.send.unsend')}</button> : null}
    </div>
  );
}

/** Under a message the bot never read (a Stop dropped it, or it was taken back): it says so, with Send again. */
function NotRead({ msg }: { msg: Message }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  return (
    <div className={cn('flex min-h-6 items-center justify-end gap-2 pe-0.5 text-[11px] text-muted', SENT_SIDE_LINE)} role="status">
      <span className="inline-flex items-center gap-1"><Icon icon={EyeOff} size={11} />{t('chat.send.notRead')}</span>
      <button type="button" disabled={busy} className="font-medium text-fg-2 underline-offset-2 hover:underline" onClick={() => { setBusy(true); void sendAgain(msg).finally(() => setBusy(false)); }}>{t('chat.send.sendAgain')}</button>
    </div>
  );
}

/**
 * Your bubble: round all over, a text message's padding and type (a group room's are the same:
 * features/groups/GroupView.tsx); the fill and ink come from `sentBubble`, set as `backgroundColor` so the sheen over it
 * (index.css `.chat-bubble-sent`) stays.
 */
export const SENT_BUBBLE = 'chat-bubble-sent squircle w-max min-w-9 rounded-[18px] px-3 py-[7px] text-lead leading-5';

export const UserMessage = memo(function UserMessage({ msg, botName, waiting, notRead }: {
  msg: Message; botName?: string;
  /** the bot is still on the job before it and reads it after (`WaitsForBot`) */
  waiting?: boolean;
  /** the bot never read it: a Stop dropped it, or it was taken back (`NotRead`) */
  notRead?: boolean;
}) {
  useLocale(); // LABIB: a memo'd row draws again when the language changes (its props alone wouldn't)
  // a cloud computer's pictures come through its channel: re-render once their bytes are here
  useCloudFiles((s) => s.rev);
  const botColor = useStore((s) => s.bots.find((b) => b.id === s.threads.find((t) => t.id === msg.threadId)?.botId)?.color);
  const raw = msg.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
  const { body: words, paths } = splitFileLines(raw);
  // @Name of one of the bots (a task handed to it: chat-core handoff.ts) as that bot's chip, as in a group room
  const bots = useStore((s) => s.bots);
  const body = useMemo(() => linkMentions(words, bots), [words, bots]);
  const images = msg.parts.filter((p): p is Extract<Part, { type: 'image' }> => p.type === 'image');
  const files = msg.parts.filter((p): p is Extract<Part, { type: 'file' }> => p.type === 'file');
  const voices = msg.parts.filter((p): p is VoicePart => p.type === 'voice');
  const pending = useOutbox((s) => (isLocalId(msg.id) ? s.sends[msg.id] : undefined));
  const look = useSendLook(pending);
  const pictures: Picture[] = [
    ...images.map((part) => ({ part })),
    ...files.flatMap((f, i) => (isPictureFile(f.file) ? [{ file: f.file, sending: pending ? fileSending(pending, i) : undefined }] : [])),
  ];
  const themed = useMessagesTheme();
  // LABIB: outside the Messages theme a spoken message is one bubble: its recording over the words heard (wave 3 #1)
  const voiceInside = !themed && voices.length > 0;
  // the bubble's inside, the same in either theme
  const inside = (
    <>
      {voiceInside ? voices.map((v) => <VoiceNote key={v.file.id} part={v} color={botColor} className="chat-voice-in-bubble -mx-1.5 mb-1 flex last:mb-0" />) : null /* LABIB: wave 3 #1 */}
      {paths.length ? <div className="mb-1.5 flex flex-wrap justify-end gap-1.5 last:mb-0">{paths.map((p) => <PathChip key={p} path={p} />)}</div> : null}
      {body ? <ChatMarkdown text={body} variant="user" /> : null}
    </>
  );
  const dimmed = look === 'pending' || look === 'failed';
  const reacted = msg.reactions?.some((r) => r.by === 'bot');
  const marked = msg.via === 'routine' || (msg.via === 'bot' && !!msg.from);

  return (
    // `data-image-gallery`: opening one of its images shows them all (imageGallery.ts) — LABIB: your message on your side (chatSides, wave 2)
    <div data-image-gallery className={cn('flex w-full justify-end', SENT_SIDE)}>
      <div className={cn('group/msg flex max-w-[80%] min-w-0 flex-col items-end gap-px', SENT_SIDE_COLUMN)}>
        {/* pictures you sent show as themselves, side by side in one box; other files as tiles */}
        {pictures.length ? <div className="mb-1"><ImageBox pictures={pictures} /></div> : null}
        {files.map((f, i) => (isPictureFile(f.file) ? null : <div key={f.file.id} className="mb-1"><FileTile file={f.file} sending={pending ? fileSending(pending, i) : undefined} /></div>))}
        {/* a spoken message: its recording over the words that were heard */}
        {voiceInside ? null /* LABIB: inside the bubble (wave 3 #1) */ : voices.map((v) => (
          <VoiceNote key={v.file.id} part={v} color={botColor} className="mb-1" />
        ))}
        {body || paths.length || voiceInside /* LABIB: wave 3 #1 */ ? (
          <div className={cn('flex max-w-full min-w-0 items-center gap-1.5', SIDE_ROW)}>
            <MessageActions text={raw} sent={msg} at={msg.createdAt} side="left" physical />
            {themed ? (
              <Bubble side="out" at={msg.createdAt} pending={!!pending} className={`w-max max-w-full transition-opacity ${dimmed ? 'opacity-70' : ''}`}>{inside}</Bubble>
            ) : (
              // LABIB: the theme's quiet surface tone and the page's ink, not the agent's colour (wave 3 #1)
              <div className={`${QUIET_BUBBLE} max-w-full transition-opacity ${dimmed ? 'opacity-70' : ''}`}>
                {inside}
              </div>
            )}
          </div>
        ) : <MessageActions text={raw} sent={msg} at={msg.createdAt} side="left" physical />}
        {/* LABIB: the actions above sit on your side (`physical`, wave 2). Under the bubble, always shown: the bot's reaction, and "Routine" on a prompt a routine sent (you didn't type
            it, though it sits in your bubble); where any other message came from is in its (i) */}
        {reacted || marked ? (
          // Messages theme: the reaction rides the bubble's bottom edge, a line of its own only when there is more to say
          <div className={themed ? `chat-reaction-row chat-reaction-row--out text-[11px] text-muted ${reacted ? '' : 'mt-0! h-5'}` : cn('flex h-6 items-center justify-end gap-2 pe-0.5 text-[11px] leading-[1.625] text-muted', SENT_SIDE_LINE)}>
            {themed ? null : <ReactionChip msg={msg} by="bot" botName={botName} />}
            {msg.via === 'routine' ? <span className="inline-flex items-center gap-1"><Icon icon={Repeat} size={12} />{say('labib.app.c.routine') /* LABIB: Arabic */}</span> : null}
            {/* another bot wrote it (message_bot, a group): it sits in your bubble, so say whose it is */}
            {msg.via === 'bot' && msg.from ? <span className="inline-flex items-center gap-1"><Icon icon={BotIcon} size={12} />{say('labib.app.c.from', { name: iso(msg.from.name) }) /* LABIB: Arabic */}</span> : null}
            {themed ? <ReactionChip msg={msg} by="bot" botName={botName} /> : null}
          </div>
        ) : null}
        {pending && look ? <SendState q={pending} look={look} /> : waiting ? <WaitsForBot msg={msg} botName={botName} /> : notRead ? <NotRead msg={msg} /> : null}
      </div>
    </div>
  );
});
