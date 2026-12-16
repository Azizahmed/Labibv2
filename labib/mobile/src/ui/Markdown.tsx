/**
 * A bot's words (Markdown) drawn with the blocks core/markdownLite.ts reads: no HTML, links open in the browser. A
 * note's checklist (`checks`) also offers Send to Tasks on each line not sent yet, and shows In Tasks on a sent one.
 */
import { useMemo } from 'react';
import { ActivityIndicator, Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { blocks, type Block, type Inline } from '../core/markdownLite';
import { blockDir, FONT_NAMES, type TypeRole } from '../core/theme';
import { arabicRuns } from '../core/monoText';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, ownRow } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

interface Look { size: TypeRole; color?: string }

/** a note's checklist lines: Send to Tasks (by the line's place in the text), the lines being sent, the words */
export interface ChecklistActions {
  send: (line: number) => void;
  sending: readonly number[];
  sendLabel: (title: string) => string;
  inTasks: string;
}

function Spans({ items, look }: { items: Inline[]; look: Look }) {
  const s = useStyles();
  const { c } = useTheme();
  return (
    <>
      {items.map((x, i) => {
        if (x.kind === 'bold') return <AppText key={i} size={look.size} weight="semibold" auto inline style={look.color ? { color: look.color } : undefined}>{x.text}</AppText>;
        if (x.kind === 'italic') return <AppText key={i} size={look.size} auto inline style={[{ fontStyle: 'italic' }, look.color ? { color: look.color } : null]}>{x.text}</AppText>;
        if (x.kind === 'code') return <AppText key={i} size={look.size} auto inline fontText={x.text} style={[s.inlineCode, look.color ? { color: look.color } : null]}><MonoText text={x.text} /></AppText>;
        if (x.kind === 'link') return <AppText key={i} size={look.size} auto inline style={{ color: look.color ?? c.link, textDecorationLine: 'underline' }} onPress={() => { void Linking.openURL(x.url); }}>{x.text}</AppText>;
        return <AppText key={i} size={look.size} auto inline style={look.color ? { color: look.color } : undefined}>{x.text}</AppText>;
      })}
    </>
  );
}

const plain = (items: Inline[]) => items.map((x) => x.text).join('');

function BlockView({ b, look, checks }: { b: Block; look: Look; checks?: ChecklistActions | undefined }) {
  const s = useStyles();
  const { c } = useTheme();
  const { rtl } = useWords();
  const ink = look.color ? { color: look.color } : undefined;
  switch (b.kind) {
    case 'paragraph': return <AppText size={look.size} auto own selectable fontText={plain(b.inline)} style={[{ alignSelf: 'stretch' }, ink]}><Spans items={b.inline} look={look} /></AppText>;
    case 'heading': return <AppText auto own selectable weight="semibold" size={b.level === 1 ? 'heading' : look.size} fontText={plain(b.inline)} style={[{ alignSelf: 'stretch' }, ink]}><Spans items={b.inline} look={look} /></AppText>;
    case 'bullet': {
      const words = plain(b.inline);
      return <View style={[s.item, { flexDirection: ownRow(words, rtl) }]}><AppText size={look.size} tone="muted" style={ink}>•</AppText><AppText size={look.size} auto own selectable fontText={words} style={[{ flex: 1 }, ink]}><Spans items={b.inline} look={look} /></AppText></View>;
    }
    case 'check': {
      const words = plain(b.inline);
      return (
        <View style={[s.item, { flexDirection: ownRow(words, rtl) }]}>
          <View accessibilityRole="checkbox" accessibilityState={{ checked: b.done }} style={[s.box, b.done ? { backgroundColor: c.accent, borderColor: c.accent } : { borderColor: c.faint }]}>
            {b.done ? <Icon name="check" size={12} color={c.onAccent} strokeWidth={3} /> : null}
          </View>
          <AppText size={look.size} auto own selectable fontText={words} style={[{ flex: 1 }, ink, b.done ? { color: c.muted, textDecorationLine: 'line-through' } : null]}><Spans items={b.inline} look={look} /></AppText>
          {b.task && checks ? (
            <View style={[s.pill, { borderColor: c.accent }]}><Icon name="tasks" size={12} color={c.accent} /><AppText size="note" style={{ color: c.accent }}>{checks.inTasks}</AppText></View>
          ) : checks && words.trim() ? (
            checks.sending.includes(b.line) ? <ActivityIndicator size="small" color={c.muted} style={s.sending} /> : (
              <Pressable accessibilityRole="button" accessibilityLabel={checks.sendLabel(words.trim())} hitSlop={8} onPress={() => checks.send(b.line)} style={[s.pill, { borderColor: c.border }]}>
                <Icon name="tasks" size={12} color={c.muted} />
              </Pressable>
            )
          ) : null}
        </View>
      );
    }
    case 'number': {
      const words = plain(b.inline);
      const dir = blockDir(words, rtl);
      return <View style={[s.item, { flexDirection: ownRow(words, rtl) }]}><AppText size={look.size} tone="muted" style={[{ writingDirection: dir }, ink]}>{b.n}.</AppText><AppText size={look.size} auto own selectable fontText={words} style={[{ flex: 1 }, ink]}><Spans items={b.inline} look={look} /></AppText></View>;
    }
    case 'quote': {
      const words = plain(b.inline);
      const dir = blockDir(words, rtl);
      const opposite = (dir === 'rtl') !== rtl;
      return <View style={opposite ? { borderEndWidth: 3, borderEndColor: c.border, paddingEnd: space.md } : s.quote}><AppText size={look.size} auto own selectable tone="fg2" fontText={words} style={{ alignSelf: 'stretch' }}><Spans items={b.inline} look={look} /></AppText></View>;
    }
    case 'rule': return <View style={{ height: 1, backgroundColor: c.border }} />;
    case 'code':
      return (
        // code reads left to right in any language
        <ScrollView horizontal style={s.code} showsHorizontalScrollIndicator={false}>
          <AppText selectable size="small" style={[s.mono, { writingDirection: 'ltr', textAlign: 'left' }]}><MonoText text={b.text} /></AppText>
        </ScrollView>
      );
  }
}

/** Code's text: its Arabic runs in Noto Naskh Arabic, joined, and the rest in the monospace face (core/monoText.ts). */
function MonoText({ text }: { text: string }) {
  return <>{arabicRuns(text).map((r, i) => (r.arabic ? <Text key={i} style={{ fontFamily: FONT_NAMES.naskh.regular }}>{r.text}</Text> : r.text))}</>;
}

/** `size`: the text's role (the chat's bubbles read at body size); `color`: words on a coloured bubble (yours). */
export function Markdown({ text, size = 'body', color, checks }: { text: string; size?: TypeRole; color?: string; checks?: ChecklistActions }) {
  const list = useMemo(() => blocks(text), [text]);
  const look = useMemo(() => ({ size, ...(color ? { color } : {}) }), [size, color]);
  return <View style={{ gap: space.sm, maxWidth: '100%' }}>{list.map((b, i) => <BlockView key={i} b={b} look={look} checks={checks} />)}</View>;
}

const useStyles = makeStyles((t) => ({
  inlineCode: { fontFamily: t.font.mono, backgroundColor: t.c.codeBg, fontSize: 14 },
  mono: { fontFamily: t.font.mono },
  item: { flexDirection: 'row', alignItems: 'flex-start', gap: space.sm, maxWidth: '100%', alignSelf: 'stretch' },
  pill: { flexDirection: 'row', alignItems: 'center', gap: 4, alignSelf: 'flex-start', marginTop: 2, paddingHorizontal: 7, height: 24, borderRadius: 12, borderWidth: 1 },
  sending: { alignSelf: 'flex-start', marginTop: 4 },
  box: { width: 18, height: 18, borderRadius: 5, borderWidth: 1.6, alignItems: 'center', justifyContent: 'center', marginTop: 3 },
  quote: { borderStartWidth: 3, borderStartColor: t.c.border, paddingStart: space.md },
  code: { backgroundColor: t.c.codeBg, borderRadius: radius.sm, padding: space.md },
}));
