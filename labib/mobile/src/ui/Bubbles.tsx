/**
 * What a chat draws, as the desktop's answers view (apps/desktop/.../chat/ReplyHead.tsx, wave 3 #1): the person's
 * message in a quiet bubble of the theme's surface tone on the right, a spoken one with its waveform over the words
 * heard; the bot's reply as plain text on the left (the same sides in Arabic: core/chatSides.ts) under a line with its
 * face, its name and what the turn took ("worked 3 s · 1 tool action ›", which opens its steps), its cards, pictures,
 * files and forms between its words in order; notes and what it learned as quiet lines.
 */
import { memo, useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, View } from 'react-native';
import type { Bot } from '@appubot/protocol';
import { placeWords } from '@labib/outward';
import { chatSides } from '../core/chatSides';
import { clipLength, durationText, failedWords, liveStep, stepWords, stepsTally, waveBars, type Block, type Row, type RoomRow, type Step } from '../core/chatView';
import type { LearnedLine } from '../core/learned';
import { retrySend, takeBack, undoLearned } from '../platform/app';
import { haptics } from '../platform/haptics';
import { BotFace } from './BotFace';
import { BotCard } from './cards/BotCard';
import { FormCard, QuestionCard } from './forms';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Dot } from './kit';
import { LearnedSuggestion } from './LearnedSuggestion';
import { Markdown } from './Markdown';
import { FileTile, Pictures } from './Media';
import { makeStyles, radius, space, useTheme } from './theme';

function Files({ names, onAccent }: { names: string[]; onAccent?: boolean }) {
  const s = useStyles();
  const { c } = useTheme();
  if (!names.length) return null;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: space.xs, justifyContent: 'flex-end' }}>
      {names.map((n, i) => (
        <View key={i} style={[s.fileChip, onAccent && { backgroundColor: 'rgba(255,255,255,0.18)' }]}>
          <Icon name="file" size={12} color={onAccent ? c.onAccent : c.fg} />
          <AppText size="note" numberOfLines={1} style={{ flexShrink: 1, color: onAccent ? c.onAccent : c.fg }}>{n}</AppText>
        </View>
      ))}
    </View>
  );
}

/** A spoken message's waveform and length over the words heard, laid out as in English in either language. */
function VoiceLine({ ms, seed, onAccent }: { ms: number; seed: string; onAccent?: boolean }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const length = clipLength(ms);
  const ink = onAccent ? c.onAccent : c.muted;
  return (
    <View style={s.voice} accessible accessibilityLabel={t('chat.look.voice', { length })}>
      <View style={[s.voiceDot, onAccent && { backgroundColor: 'rgba(255,255,255,0.2)' }]}><Icon name="play" size={12} color={onAccent ? c.onAccent : c.fg} /></View>
      <View style={s.wave}>
        {waveBars(seed).map((h, i) => <View key={i} style={[s.bar, { height: Math.round(4 + h * 14), backgroundColor: ink }]} />)}
      </View>
      <AppText size="note" style={{ fontVariant: ['tabular-nums'], color: ink }}>{length}</AppText>
    </View>
  );
}

/** One step's line: said in Arabic when its verb is known, else the agent's English, which reads left to right. */
function StepText({ text }: { text: string }) {
  const { lang } = useWords();
  const said = stepWords(text, lang);
  return <AppText size="small" tone="fg2" numberOfLines={2} style={{ flex: 1, writingDirection: said === text ? 'ltr' : 'rtl' }} fontText={said}>{said}</AppText>;
}

/**
 * The line over a reply (the desktop's ReplyHead): on the first reply of an agent's run its face and name (another
 * agent's in its colour), then what the turn took ("worked 3 s · 1 tool action ›"); live, the step it is on. When the
 * turn ran steps the line opens to them. Laid out as in English in either language, as the agent's side stays the left.
 */
function HeadLine({ bot, name, colored, leader, steps, live, workedMs }: { bot?: Pick<Bot, 'id' | 'color'>; name?: string; colored?: boolean; /** in a team's room: whether it leads the team; its face is big enough there for the star */ leader?: boolean; steps: Step[]; live: boolean; workedMs?: number }) {
  const [open, setOpen] = useState(false);
  const { t, tn, lang, rtl } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const side = chatSides(rtl);
  const tally = stepsTally(steps);
  const now = liveStep(steps);
  const label = live
    ? (steps.length ? (now ? stepWords(now.text, lang) : t('chat.steps.working')) : '')
    : [workedMs !== undefined ? t('chat.look.worked', { time: durationText(workedMs, lang) }) : '', tally.count ? tn('chat.look.tools', tally.count) : ''].filter(Boolean).join(' · ');
  const who = name ? (
    <>
      {bot ? (leader === undefined ? <BotFace bot={bot} size={16} /> : <BotFace bot={bot} size={24} leader={leader} />) : null}
      <AppText size="small" weight="semibold" numberOfLines={1} auto style={[{ flexShrink: 1 }, colored && bot ? { color: bot.color } : null]}>{name}</AppText>
    </>
  ) : null;
  const meta = label ? <AppText size="small" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>{label}{tally.failed ? ` · ${tn('chat.steps.failed', tally.failed)}` : ''}</AppText> : null;
  if (!steps.length) return who || meta ? <View style={[s.work, { flexDirection: side.row }]}>{who}{meta}</View> : null;
  return (
    <View style={{ gap: space.xs, alignSelf: 'stretch', alignItems: side.agent }}>
      <Pressable
        onPress={() => { haptics.tick(); setOpen(!open); }} accessibilityRole="button" accessibilityState={{ expanded: open }} accessibilityHint={t(open ? 'chat.look.hideSteps' : 'chat.look.showSteps')} hitSlop={8}
        style={({ pressed }) => [s.work, { flexDirection: side.row }, pressed && { opacity: 0.7 }]}
      >
        {who}
        {live ? <ActivityIndicator size="small" color={c.muted} style={{ transform: [{ scale: 0.8 }] }} /> : null}
        {meta}
        <Icon name={open ? 'chevron-down' : 'chevron-right'} size={14} color={c.muted} />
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

/** A note in a reply or the thread; what the bot learned on its own comes with Undo (`learning.undo`), or waits (LearnedSuggestion). */
function NoteLine({ text, level, learned }: { text: string; level: 'info' | 'warning' | 'error'; learned?: LearnedLine }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [failed, setFailed] = useState(false);
  if (learned?.state === 'waiting') return <LearnedSuggestion learned={learned} />;
  if (learned) {
    const off = learned.state !== 'learned';
    return (
      <View style={s.learned}>
        <Icon name="sparkle" size={14} color={c.accentStrong} />
        <AppText size="small" tone={off ? 'muted' : 'fg2'} auto style={[{ flex: 1 }, off && { textDecorationLine: 'line-through' }]} numberOfLines={4}>
          <AppText size="small" weight="semibold" tone={off ? 'muted' : 'fg'}>{t(learned.state === 'discarded' ? (learned.skill ? 'chat.learned.suggestedSkill' : 'chat.learned.suggested') : learned.skill ? 'chat.learned.skill' : 'chat.learned')}: </AppText>{learned.lesson}
        </AppText>
        {off ? <AppText size="note" tone="muted">{t(learned.state === 'discarded' ? 'chat.learned.discarded' : 'chat.learned.undone')}</AppText> : (
          <Pressable accessibilityRole="button" hitSlop={12} onPress={() => { haptics.tick(); void undoLearned(learned.id).then((ok) => setFailed(!ok)); }}>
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

/** The bot's words: plain text on the page, no bubble (wave 3 #1); each paragraph reads in its own direction. */
function ReplyText({ text }: { text: string }) {
  const s = useStyles();
  return <View style={s.reply}><Markdown text={text} /></View>;
}

function BlockView({ b, bot, threadId, messageId, live }: { b: Block; bot?: Pick<Bot, 'name'>; threadId: string; messageId: string; live: boolean }) {
  const { t } = useWords();
  switch (b.kind) {
    case 'text': return <ReplyText text={b.text} />;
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

/** Under a message in the line for a free place: that it waits, and Cancel. */
function WaitsForPlace({ threadId, messageId }: { threadId: string; messageId: string }) {
  const { lang } = useWords();
  const { c } = useTheme();
  const [busy, setBusy] = useState(false);
  const w = placeWords(lang);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.sm }}>
      <Icon name="clock" size={12} color={c.muted} />
      <AppText size="note" tone="muted">{w.short}</AppText>
      <Pressable accessibilityRole="button" disabled={busy} onPress={() => { haptics.press(); setBusy(true); void takeBack(threadId, messageId).finally(() => setBusy(false)); }} hitSlop={12}>
        <AppText size="note" weight="semibold" tone="link">{w.cancel}</AppText>
      </Pressable>
    </View>
  );
}

export const RowView = memo(function RowView({ row, bot, threadId, head, from, place }: {
  row: Row; bot?: Pick<Bot, 'id' | 'name' | 'color'>; threadId?: string;
  /** the first reply of an agent's run (core/chatView `replyHeads`): its face and name go over it */
  head?: boolean;
  /** the agent that wrote a hand-off's answer, for its face and colour */
  from?: Pick<Bot, 'id' | 'name' | 'color'>;
  /** this message waits for a free place on the cloud computer (`Thread.place`): it can still be taken back */
  place?: boolean;
}) {
  const { t, lang, rtl } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const side = chatSides(rtl); // yours on the right, the agent's on the left, in Arabic too
  if (row.kind === 'notice') {
    return <View style={{ alignItems: 'center' }}><NoteLine text={row.text} level={row.level} {...(row.learned ? { learned: row.learned } : {})} /></View>;
  }
  if (row.kind === 'user') {
    return (
      <View style={[s.mineWrap, { alignItems: side.mine }]}>
        {row.pictures.length ? <Pictures pictures={row.pictures} /> : null}
        {row.text || row.files.length || row.voice ? (
          // Accent-filled pill/rounded user bubble matching AppuBot screen-02
          <View style={[s.mine, row.state === 'sending' && { opacity: 0.7 }]}>
            {row.voice ? <VoiceLine ms={row.voice.ms} seed={row.voice.seed} onAccent /> : null}
            {row.text ? <Markdown text={row.text} color={c.onAccent} /> : null}
            <Files names={row.files} onAccent />
          </View>
        ) : null}
        {row.state === 'failed' ? (
          <Pressable accessibilityRole="button" onPress={() => { haptics.press(); void retrySend(row.id); }} hitSlop={10}>
            <AppText size="note" tone="danger">{t('chat.notSent')} · <AppText size="note" weight="semibold" tone="danger">{t('chat.tryAgain')}</AppText></AppText>
          </Pressable>
        ) : null}
        {place ? <WaitsForPlace threadId={threadId ?? ''} messageId={row.id} /> : row.notRead ? <AppText size="note" tone="muted">{t('chat.notRead')}</AppText> : null}
      </View>
    );
  }
  const live = row.streaming;
  const writer = row.from ? from : bot;
  const errText = row.error !== undefined ? (row.error ? `${t('chat.failed')}: ${failedWords(row.error, lang)}` : t('chat.failed')) : null;
  const dupErr = row.error ? row.blocks.some((b) => b.kind === 'note' && b.level === 'error' && b.text.trim() === row.error!.trim()) : false;
  return (
    <View style={[s.bot, { alignItems: side.agent }]}>
      <HeadLine
        {...(writer ? { bot: writer } : {})}
        {...(head ? { name: row.from ?? bot?.name ?? '' } : {})}
        colored={!!row.from}
        steps={row.steps}
        live={live}
        {...(row.workedMs !== undefined && (head || row.steps.length) ? { workedMs: row.workedMs } : {})}
      />
      {row.blocks.map((b) => (
        <BlockView key={b.key} b={b} bot={bot} threadId={threadId ?? ''} messageId={row.id} live={live} />
      ))}
      {row.working && !row.steps.length ? (
        <View style={[s.typing, { flexDirection: side.row }]}>
          {bot ? <BotFace bot={bot} size={22} activity={{ turn: 'thinking' }} /> : null}
          <AppText size="small" tone="muted">{t('chat.working')}</AppText>
        </View>
      ) : null}
      {errText && !dupErr ? <NoteLine text={errText} level="error" /> : null}
      {row.stopped ? <AppText size="note" tone="muted">{t('chat.stopped')}</AppText> : null}
    </View>
  );
});

/**
 * A room's message: yours on the right in the quiet bubble; a bot's as plain text on the left, its face and its name in
 * its colour over the first of its run (`head`, core/chatView `roomHeads`); the room's own notes centred.
 */
export const RoomView = memo(function RoomView({ row, bots, head, leader = false }: { row: RoomRow; bots: readonly Pick<Bot, 'id' | 'name' | 'color'>[]; head?: boolean; leader?: boolean }) {
  const s = useStyles();
  const { c } = useTheme();
  const side = chatSides(useWords().rtl); // yours on the right, a bot's face, name and words on the left, in Arabic too
  if (row.author === 'system') return <View style={{ alignItems: 'center' }}><NoteLine text={row.text} level="info" /></View>;
  if (row.author === 'you') {
    return (
      <View style={[s.mineWrap, { alignItems: side.mine }]}>
        <View style={[s.mine, row.sending && { opacity: 0.7 }]}><Markdown text={row.text} color={c.onAccent} /></View>
      </View>
    );
  }
  const bot = bots.find((b) => b.id === row.botId);
  return (
    <View style={[s.bot, { alignItems: side.agent }]}>
      {head ? <HeadLine {...(bot ? { bot } : {})} name={row.name} colored leader={leader} steps={[]} live={false} /> : null}
      <ReplyText text={row.text} />
    </View>
  );
});

const useStyles = makeStyles((t) => ({
  mineWrap: { gap: space.xs }, // its side: chatSides
  // your bubble: the theme's quiet surface tone (wave 3 #1), not the bot's colour
  mine: { maxWidth: '84%', flexShrink: 1, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10, gap: space.sm, backgroundColor: t.c.accent },
  bot: { gap: space.sm, alignSelf: 'stretch' }, // its side: chatSides
  reply: {
    maxWidth: '92%', borderRadius: 20, paddingHorizontal: 16, paddingVertical: 12,
    backgroundColor: t.c.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.borderSubtle,
  },
  work: { flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 24 },
  voice: { flexDirection: 'row', alignItems: 'center', gap: space.sm, direction: 'ltr', minWidth: 200 },
  voiceDot: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', backgroundColor: t.c.surface2 },
  wave: { flexDirection: 'row', alignItems: 'center', gap: 2, flex: 1, height: 20 },
  bar: { width: 2.5, borderRadius: 2 },
  steps: { backgroundColor: t.c.surface2, borderRadius: radius.controlLg, padding: space.md, gap: space.sm, alignSelf: 'stretch' },
  step: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  typing: { flexDirection: 'row', alignItems: 'center', gap: space.sm, minHeight: 28 },
  note: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: t.c.surface2, maxWidth: '92%' },
  learned: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderRadius: radius.controlLg, backgroundColor: t.c.accentSoft, alignSelf: 'stretch' },
  fileChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: t.c.surface2, borderRadius: radius.sm, paddingHorizontal: space.sm, paddingVertical: 2, maxWidth: 220 },
}));
