/**
 * What a chat draws, as the desktop's answers view (apps/desktop/.../chat/AgentTurn.tsx `REPLY_BUBBLE`,
 * UserMessage.tsx `SENT_BUBBLE`): the person's message in a bubble of the bot's colour on the right; the bot's reply as
 * text bubbles on its own grey wash on the left (the same sides in Arabic: core/chatSides.ts), its cards, pictures, files and forms between them in order, its work
 * folded to one "Worked for …" line above; notes and what it learned as quiet lines.
 */
import { memo, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { sentBubble } from '@appubot/chat-core';
import type { Bot } from '@appubot/protocol';
import { chatSides } from '../core/chatSides';
import { durationText, failedWords, liveStep, spotIn, stepWords, stepsTally, type Block, type BubbleSpot, type Row, type RoomRow, type Step } from '../core/chatView';
import { retrySend, undoLearned } from '../platform/app';
import { haptics } from '../platform/haptics';
import { BotFace } from './BotFace';
import { BotCard } from './cards/BotCard';
import { FormCard, QuestionCard } from './forms';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Dot } from './kit';
import { Markdown } from './Markdown';
import { FileTile, Pictures } from './Media';
import { makeStyles, radius, space, useTheme } from './theme';

const GREY = '#8e8e93';

/** A bubble's corners: a run's bubbles join like a messaging app's, the corners between them on the sender's side tightened. */
function corners(spot: BubbleSpot, side: 'start' | 'end', r: number) {
  const tight = 6;
  const top = spot === 'middle' || spot === 'last';
  const bottom = spot === 'middle' || spot === 'first';
  return side === 'start'
    ? { borderRadius: r, borderTopStartRadius: top ? tight : r, borderBottomStartRadius: bottom ? tight : r }
    : { borderRadius: r, borderTopEndRadius: top ? tight : r, borderBottomEndRadius: bottom ? tight : r };
}

function Files({ names }: { names: string[] }) {
  const s = useStyles();
  if (!names.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, justifyContent: 'flex-end' }}>
      {names.map((n, i) => (
        <View key={i} style={s.fileChip}><Icon name="file" size={12} color="#ffffff" /><AppText size="note" numberOfLines={1} style={{ color: '#ffffff', flexShrink: 1 }}>{n}</AppText></View>
      ))}
    </View>
  );
}

/** One step's line: said in Arabic when its verb is known, else the agent's English, which reads left to right. */
function StepText({ text }: { text: string }) {
  const { lang } = useWords();
  const said = stepWords(text, lang);
  return <AppText size="small" tone="fg2" numberOfLines={2} style={{ flex: 1, writingDirection: said === text ? 'ltr' : 'rtl' }} fontText={said}>{said}</AppText>;
}

/** The work of a reply folded to one line ("Worked for 20s ˅"); live, the step it is on. Opens to the steps. */
function WorkLine({ steps, live, workedMs }: { steps: Step[]; live: boolean; workedMs?: number }) {
  const [open, setOpen] = useState(false);
  const { t, tn, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const tally = stepsTally(steps);
  const now = liveStep(steps);
  const label = live
    ? (now ? stepWords(now.text, lang) : t('chat.steps.working'))
    : workedMs !== undefined ? `${t('chat.worked', { time: durationText(workedMs, lang) })} · ${tn('chat.steps', tally.count)}` : tn('chat.steps', tally.count);
  return (
    <View style={{ gap: space.xs }}>
      <Pressable
        onPress={() => { haptics.tick(); setOpen(!open); }} accessibilityRole="button" accessibilityState={{ expanded: open }} hitSlop={8}
        style={({ pressed }) => [s.work, pressed && { opacity: 0.7 }]}
      >
        {live ? <ActivityIndicator size="small" color={c.muted} style={{ transform: [{ scale: 0.8 }] }} /> : null}
        <AppText size="small" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
          {label}{tally.failed ? ` · ${tn('chat.steps.failed', tally.failed)}` : ''}
        </AppText>
        <Icon name={open ? 'chevron-up' : 'chevron-down'} size={14} color={c.muted} />
      </Pressable>
      {open ? (
        <View style={s.steps}>
          {steps.map((st) => (
            <View key={st.id} style={s.step}>
              <Dot tone={st.status === 'failed' ? 'danger' : st.status === 'running' ? 'attention' : 'success'} size={7} />
              {/* a tool's own sentence, its verb in the app's language (stepWords); left to right when it stays English */}
              <StepText text={st.text} />
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** A note in a reply or the thread; what the bot learned on its own comes with Undo (`learning.undo`). */
function NoteLine({ text, level, learned }: { text: string; level: 'info' | 'warning' | 'error'; learned?: { id: string; undone: boolean } }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [undone, setUndone] = useState(false);
  const [failed, setFailed] = useState(false);
  if (learned) {
    const off = learned.undone || undone;
    return (
      <View style={s.learned}>
        <Icon name="sparkle" size={14} color={c.accentStrong} />
        <AppText size="small" tone={off ? 'muted' : 'fg2'} auto style={[{ flex: 1 }, off && { textDecorationLine: 'line-through' }]} numberOfLines={4}>
          <AppText size="small" weight="semibold" tone={off ? 'muted' : 'fg'}>{t('chat.learned')}: </AppText>{text.replace(/^Learned:\s*/i, '')}
        </AppText>
        {off ? <AppText size="note" tone="muted">{t('chat.learned.undone')}</AppText> : (
          <Pressable accessibilityRole="button" hitSlop={12} onPress={() => { haptics.tick(); void undoLearned(learned.id).then((ok) => { if (ok) setUndone(true); else setFailed(true); }); }}>
            <AppText size="small" weight="semibold" tone="link">{t('common.undo')}</AppText>
          </Pressable>
        )}
        {failed ? <AppText size="note" tone="danger">{t('chat.learned.failed')}</AppText> : null}
      </View>
    );
  }
  return (
    <View style={[s.note, level === 'error' && { backgroundColor: c.dangerSoft }, level === 'warning' && { backgroundColor: c.warningSoft }]}>
      {level !== 'info' ? <Icon name="alert" size={14} color={level === 'error' ? c.danger : c.warning} /> : null}
      <AppText size="small" tone={level === 'error' ? 'danger' : level === 'warning' ? 'warning' : 'muted'} auto style={{ flexShrink: 1 }}>{text}</AppText>
    </View>
  );
}

/** The bot's words in its bubble (a run of them shares corners). */
function ReplyBubble({ text, spot }: { text: string; spot: BubbleSpot }) {
  const s = useStyles();
  const side = chatSides(useWords().rtl); // the left in Arabic too, so its joined corners are on the left
  return <View style={[s.reply, corners(spot, side.corner, radius.reply)]}><Markdown text={text} /></View>;
}

function BlockView({ b, bot, threadId, messageId, live, spot }: { b: Block; bot?: Pick<Bot, 'name'>; threadId: string; messageId: string; live: boolean; spot: BubbleSpot }) {
  const { t } = useWords();
  switch (b.kind) {
    case 'text': return <ReplyBubble text={b.text} spot={spot} />;
    case 'card': return <BotCard part={b.part} threadId={threadId} messageId={messageId} />;
    case 'pictures': return <Pictures pictures={b.pictures} />;
    case 'file': return <FileTile file={b.file} />;
    case 'page': return <FileTile file={b.file} title={b.title || t('chat.page', { name: bot?.name ?? '' })} />;
    case 'question': return <QuestionCard question={b.question} botName={bot?.name ?? ''} expired={!live && !b.question.answered} />;
    case 'form': return <FormCard part={b.part} botName={bot?.name ?? ''} expired={!live && b.part.answer === undefined && !b.part.declined} />;
    case 'app': return <NoteLine text={b.text} level="info" />;
    case 'note': return <NoteLine text={b.text} level={b.level} {...(b.learned ? { learned: b.learned } : {})} />;
  }
}

export const RowView = memo(function RowView({ row, bot, threadId }: { row: Row; bot?: Pick<Bot, 'id' | 'name' | 'color'>; threadId?: string }) {
  const { t, lang, rtl } = useWords();
  const s = useStyles();
  const side = chatSides(rtl); // yours on the right, the agent's on the left, in Arabic too
  if (row.kind === 'notice') {
    return <View style={{ alignItems: 'center' }}><NoteLine text={row.text} level={row.level} {...(row.learned ? { learned: row.learned } : {})} /></View>;
  }
  if (row.kind === 'user') {
    const look = sentBubble(bot?.color ?? GREY);
    return (
      <View style={[s.mineWrap, { alignItems: side.mine }]}>
        {row.pictures.length ? <Pictures pictures={row.pictures} /> : null}
        {row.text || row.files.length ? (
          <View style={[s.mine, { backgroundColor: look.fill }, row.state === 'sending' && { opacity: 0.7 }]}>
            {row.text ? <Markdown text={row.text} color={look.ink} /> : null}
            <Files names={row.files} />
          </View>
        ) : null}
        {row.state === 'failed' ? (
          <Pressable accessibilityRole="button" onPress={() => { haptics.press(); void retrySend(row.id); }} hitSlop={10}>
            <AppText size="note" tone="danger">{t('chat.notSent')} · <AppText size="note" weight="semibold" tone="danger">{t('chat.tryAgain')}</AppText></AppText>
          </Pressable>
        ) : null}
      </View>
    );
  }
  const texts = row.blocks.filter((b) => b.kind === 'text');
  const live = row.streaming;
  return (
    <View style={[s.bot, { alignItems: side.agent }]}>
      {row.from ? <AppText size="note" tone="muted">{row.from}</AppText> : null}
      {row.steps.length ? <WorkLine steps={row.steps} live={live} {...(row.workedMs !== undefined ? { workedMs: row.workedMs } : {})} /> : null}
      {row.blocks.map((b) => (
        <BlockView key={b.key} b={b} bot={bot} threadId={threadId ?? ''} messageId={row.id} live={live} spot={b.kind === 'text' ? spotIn(texts.indexOf(b), texts.length) : 'only'} />
      ))}
      {row.working && !row.steps.length ? (
        <View style={[s.typing, { flexDirection: side.row }]}>
          {bot ? <BotFace bot={bot} size={22} activity={{ turn: 'thinking' }} /> : null}
          <AppText size="small" tone="muted">{t('chat.working')}</AppText>
        </View>
      ) : null}
      {row.error !== undefined ? <NoteLine text={row.error ? `${t('chat.failed')}: ${failedWords(row.error, lang)}` : t('chat.failed')} level="error" /> : null}
      {row.stopped ? <AppText size="note" tone="muted">{t('chat.stopped')}</AppText> : null}
    </View>
  );
});

/** A room's message: yours on the right; a bot's in the reply bubble with its face and name; the room's own notes centred. */
export const RoomView = memo(function RoomView({ row, bots }: { row: RoomRow; bots: readonly Pick<Bot, 'id' | 'name' | 'color'>[] }) {
  const s = useStyles();
  const side = chatSides(useWords().rtl); // yours on the right, a bot's face, name and bubble on the left, in Arabic too
  if (row.author === 'system') return <View style={{ alignItems: 'center' }}><NoteLine text={row.text} level="info" /></View>;
  if (row.author === 'you') {
    const look = sentBubble(GREY);
    return (
      <View style={[s.mineWrap, { alignItems: side.mine }]}>
        <View style={[s.mine, { backgroundColor: look.fill }, row.sending && { opacity: 0.7 }]}><Markdown text={row.text} color={look.ink} /></View>
      </View>
    );
  }
  const bot = bots.find((b) => b.id === row.botId);
  return (
    <View style={{ flexDirection: side.row, alignItems: 'flex-end', gap: space.sm }}>
      {bot ? <BotFace bot={bot} size={28} /> : <View style={{ width: 28 }} />}
      <View style={[s.bot, { alignItems: side.agent, flex: 1 }]}>
        <AppText size="note" weight="semibold" tone="muted">{row.name}</AppText>
        <ReplyBubble text={row.text} spot="only" />
      </View>
    </View>
  );
});

const useStyles = makeStyles((t) => ({
  mineWrap: { gap: space.xs }, // its side: chatSides
  mine: { maxWidth: '84%', borderRadius: radius.sent, paddingHorizontal: space.md, paddingVertical: 8, gap: space.sm },
  bot: { gap: space.sm, alignSelf: 'stretch' }, // its side: chatSides
  reply: { maxWidth: '88%', backgroundColor: t.c.agentBubble, paddingHorizontal: space.md, paddingVertical: 8 },
  work: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 32 },
  steps: { backgroundColor: t.c.surface2, borderRadius: radius.controlLg, padding: space.md, gap: space.sm, alignSelf: 'stretch' },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  typing: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 28 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: t.c.surface2, maxWidth: '92%' },
  learned: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.controlLg, backgroundColor: t.c.accentSoft, alignSelf: 'stretch' },
  fileChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: 'rgba(255,255,255,0.18)', borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 2, maxWidth: 220 },
}));
