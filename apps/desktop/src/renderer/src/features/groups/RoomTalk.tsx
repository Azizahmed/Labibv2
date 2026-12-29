// LABIB: whole file. A team's room as a person reads it (owner, 2026-12-28; outside the Messages theme): what the agents
// say to each other is one quiet stretch, a row each (who, to whom, and the message in one line) with the whole message
// under it, open until the person folds it (owner, 2026-12-29); what is meant for the person stands apart as a card, with the files that came with it. Which message is
// which is @labib/ui/chatLook's (`roomItems`); the type and the thin line through the faces are chatLook.css's.
import { useCallback, useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import type { Bot, GroupMessage } from '@appubot/protocol';
import { getLocale, groupAuthorName, linkMentions, tn } from '@appubot/chat-core';
import { cardWords, linkPaths, type RoomItem, type TalkPart, type TalkRow } from '@labib/ui/chatLook';
import { groupNoteWords } from '@labib/ui/groupNotes';
import { iso, listWords } from '@labib/ui/appWords';
import { ArrowRight, ChevronDown, Users } from '../../components/ui/icons';
import { BotAvatar, Icon, cn } from '../../components/ui';
import { DisclosureRegion } from '../chat/Disclosure';
import { useStore } from '../../lib/store';
import { t } from '../../lib/i18n';
import { ChatMarkdown } from '../chat/Markdown';
import { FileTile, ImageBox, isPictureFile } from '../chat/MediaParts';
import { FACE } from '../chat/ReplyHead';

/** Which rows are open: all of them, less the ones the person folded; find in the room opens those too (it reads every word). */
export function useOpenRows(scope: string) {
  const [state, setState] = useState<Record<string, boolean>>({});
  useEffect(() => { setState({}); }, [scope]);
  const isOpen = useCallback((key: string) => state[key] ?? true, [state]);
  const set = useCallback((keys: readonly string[], open: boolean) => setState((s) => ({ ...s, ...Object.fromEntries(keys.map((k) => [k, open])) })), []);
  const openAll = useCallback(() => setState({}), []);
  return { isOpen, set, openAll };
}
export type OpenRows = ReturnType<typeof useOpenRows>;

function Face({ bot, leaderId }: { bot: Bot | undefined; leaderId?: string }) {
  const labibId = useStore((s) => s.system?.officeManagerId);
  return bot
    ? <BotAvatar bot={bot} size={FACE} chief={bot.id === leaderId || bot.id === labibId} still />
    : <span className="grid size-10 place-items-center rounded-[12px] bg-surface-2 text-muted"><Icon icon={Users} size={18} /></span>;
}

const useAuthor = (m: GroupMessage) => useStore((s) => s.bots.find((b) => b.id === m.from.botId));
const words = (text: string, members: readonly Bot[]) => linkPaths(linkMentions(text, members));

/** The files a message brought: pictures as themselves, the rest as tiles with Open and Download. */
function Files({ files }: { files: NonNullable<GroupMessage['files']> }) {
  const pictures = files.filter(isPictureFile);
  return (
    <div data-image-gallery className="flex flex-col items-start gap-2">
      {pictures.length ? <ImageBox pictures={pictures.map((file) => ({ file }))} /> : null}
      {files.filter((f) => !isPictureFile(f)).map((f) => <FileTile key={f.id} file={f} />)}
    </div>
  );
}

/** "Hind → Mansour" over the message in one line, and the whole of it under them; a press folds that away. */
function Row({ row, members, leaderId, open, onToggle, details }: { row: TalkRow; members: readonly Bot[]; leaderId?: string; open: boolean; onToggle: () => void; details: ReactNode }) {
  const bot = useAuthor(row.m);
  const id = useId();
  const from = groupAuthorName(row.m.from);
  const files = row.m.files ?? [];
  const more = !!row.body || files.length > 0;
  const everyone = row.to.length > 2 && row.to.length >= members.length - 1;
  const body = useMemo(() => words(row.body, members), [row.body, members]);
  // a line cut from the message's own start isn't said twice: open, the message stands alone under the names
  const again = open && !!row.body && row.body === row.text && row.gist !== row.m.gist;
  return (
    <div className="flex flex-col">
      {/* the button lies over the row, so the words in it can still be found and read as words */}
      <div className="group/msg relative flex min-h-16 items-center gap-3.5 py-2">
        <span className="room-face shrink-0"><Face bot={bot} leaderId={leaderId} /></span>
        <span className="flex min-w-0 flex-1 flex-col gap-px">
          <span className="flex min-w-0 items-center gap-[7px] text-[14px] leading-[22px] text-muted">
            <bdi className="shrink-0 font-bold text-fg">{from}</bdi>
            {row.to.length ? (
              <>
                <Icon icon={ArrowRight} size={14} />
                <span className="sr-only">{t('labib.chatLook.room.to')}</span>
                <span className="min-w-0 truncate">{everyone ? t('labib.chatLook.room.everyone') : listWords(row.to.map((b) => iso(b.name)))}</span>
              </>
            ) : null}
          </span>
          {again ? null : <span className="text-[16px] leading-[26px] font-medium text-fg [overflow-wrap:anywhere]"><bdi>{row.gist}</bdi></span>}
        </span>
        <span className="relative z-10 flex">{details}</span>
        {more ? (
          <>
            <Icon icon={ChevronDown} size={18} className={cn('text-muted transition-transform duration-200 motion-reduce:transition-none', open && 'rotate-180')} />
            <button
              type="button"
              aria-expanded={open}
              aria-controls={id}
              aria-label={t(open ? 'labib.chatLook.room.fold' : 'labib.chatLook.room.open', { from: iso(from) })}
              onClick={onToggle}
              className="absolute inset-y-0 -inset-x-1 cursor-pointer rounded-[14px] outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]"
            />
          </>
        ) : null}
      </div>
      {more ? (
        <div id={id}>
          <DisclosureRegion open={open} className="flex flex-col gap-3 ps-[54px] pt-0.5 pb-[18px]">
            {body ? <ChatMarkdown text={body} className="chat-reply-flat room-talk-words" /> : null}
            {files.length ? <Files files={files} /> : null}
          </DisclosureRegion>
        </div>
      ) : null}
    </div>
  );
}

/** "The team paused after 9 messages, and you asked it to go on", between two thin lines. */
function Pause({ count, went }: { count: number; went: boolean }) {
  return (
    <div role="note" className="room-line my-2.5 flex items-center gap-3 py-1.5">
      <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
      <span className="text-center text-[14px] leading-[22px] text-muted">
        {tn('labib.chatLook.room.paused', count)}{getLocale() === 'ar' ? '، ' : ', '}
        {went ? <>{getLocale() === 'ar' ? 'و' : 'and '}<strong className="font-bold text-fg">{t('labib.chatLook.room.went')}</strong></> : t('labib.chatLook.room.goOn')}
      </span>
      <span aria-hidden className="h-px min-w-4 flex-1 bg-border" />
    </div>
  );
}

/** One of Labib's own lines in the room ("Goal done.", "Stopped."). */
export function RoomNote({ m }: { m: GroupMessage }) {
  return <div className="flex justify-center py-1.5"><span dir="auto" className="ab-pill squircle rounded-control-sm bg-surface-2 px-3.5 py-1.5 text-[14px] leading-[22px] text-muted">{groupNoteWords(m.text, getLocale())}</span></div>;
}

/** A stretch of the agents' talk: its rows on one thin line, with a button that opens or folds them all. */
export function Talk({ item, members, leaderId, rows, details }: { item: Extract<RoomItem, { kind: 'talk' }>; members: readonly Bot[]; leaderId?: string; rows: OpenRows; details: (m: GroupMessage, text: string) => ReactNode }) {
  const said = item.parts.flatMap((p) => (p.kind === 'row' ? [p.row] : []));
  const keys = said.filter((r) => r.body || r.m.files?.length).map((r) => r.key);
  const all = keys.length > 0 && keys.every(rows.isOpen);
  const draw = (p: TalkPart) => {
    if (p.kind === 'pause') return <Pause key={p.key} count={p.count} went={p.went} />;
    if (p.kind === 'note') return <div key={p.key} className="room-line"><RoomNote m={p.m} /></div>;
    const open = rows.isOpen(p.row.key);
    return <Row key={p.row.key} row={p.row} members={members} leaderId={leaderId} open={open} onToggle={() => rows.set([p.row.key], !open)} details={details(p.row.m, p.row.text)} />;
  };
  return (
    <section aria-label={t('labib.chatLook.room.talk')} className="flex flex-col gap-3">
      {said.length > 1 ? (
        <div className="flex min-h-9 flex-wrap items-center justify-between gap-2">
          <h2 className="text-[17px] leading-[26px] font-bold text-fg">{t('labib.chatLook.room.talk')}</h2>
          {keys.length > 1 ? (
            <button type="button" onClick={() => rows.set(keys, !all)} className="ab-press min-h-9 rounded-[12px] bg-surface-2 px-3.5 text-[14px] font-semibold text-fg outline-none hover:bg-surface-3 focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]">
              {t(all ? 'labib.chatLook.room.foldAll' : 'labib.chatLook.room.openAll')}
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="relative flex flex-col gap-0.5">
        {said.length > 1 ? <div aria-hidden className="room-rail" /> : null}
        {item.parts.map(draw)}
      </div>
    </section>
  );
}

/** What the team says to the person: its author, "For you", a title when it has one, the words and the files. */
export function ForYou({ m, members, leaderId, details }: { m: GroupMessage; members: readonly Bot[]; leaderId?: string; details: ReactNode }) {
  const bot = useAuthor(m);
  const { title, body } = useMemo(() => cardWords(m), [m]);
  const text = useMemo(() => words(body, members), [body, members]);
  return (
    <section className="group/msg flex flex-col gap-[18px] rounded-[24px] bg-surface-2 p-6 max-sm:p-4">
      <div className="flex min-w-0 items-center gap-3.5">
        <span className="shrink-0"><Face bot={bot} leaderId={leaderId} /></span>
        <span className="flex min-w-0 flex-1 items-center gap-[7px] text-lead leading-6">
          <bdi className="min-w-0 truncate font-bold text-fg">{groupAuthorName(m.from)}</bdi>
          <Icon icon={ArrowRight} size={14} />
          <span className="shrink-0 rounded-full bg-primary px-2.5 py-[3px] text-[13px] leading-5 font-semibold text-primary-fg">{t('labib.chatLook.room.toYou')}</span>
        </span>
        {details}
      </div>
      {title || text ? (
        <div className="flex flex-col gap-1.5">
          {title ? <h2 dir="auto" className={cn('font-bold text-fg [overflow-wrap:anywhere] [text-wrap:pretty]', title.length <= 48 ? 'text-[28px] leading-[42px] max-sm:text-[23px] max-sm:leading-[36px]' : 'text-[22px] leading-[34px]')}>{title}</h2> : null}
          {text ? <ChatMarkdown text={text} className="chat-reply-flat room-card-words" /> : null}
        </div>
      ) : null}
      {m.files?.length ? <Files files={m.files} /> : null}
    </section>
  );
}
