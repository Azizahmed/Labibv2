/** A bot's words (Markdown) drawn with the blocks core/markdownLite.ts reads: no HTML, links open in the browser. */
import { useMemo } from 'react';
import { Linking, ScrollView, StyleSheet, View } from 'react-native';
import { blocks, type Block, type Inline } from '../core/markdownLite';
import { AppText } from './kit';
import { color, font, radius, space } from './theme';

function Spans({ items }: { items: Inline[] }) {
  return (
    <>
      {items.map((s, i) => {
        if (s.kind === 'bold') return <AppText key={i} weight="bold" auto>{s.text}</AppText>;
        if (s.kind === 'italic') return <AppText key={i} auto style={{ fontStyle: 'italic' }}>{s.text}</AppText>;
        if (s.kind === 'code') return <AppText key={i} auto style={styles.inlineCode}>{s.text}</AppText>;
        if (s.kind === 'link') return <AppText key={i} tone="accent" auto style={{ textDecorationLine: 'underline' }} onPress={() => { void Linking.openURL(s.url); }}>{s.text}</AppText>;
        return <AppText key={i} auto>{s.text}</AppText>;
      })}
    </>
  );
}

function BlockView({ b }: { b: Block }) {
  switch (b.kind) {
    case 'paragraph': return <AppText auto selectable><Spans items={b.inline} /></AppText>;
    case 'heading': return <AppText auto selectable weight="bold" size={b.level === 1 ? 'heading' : 'body'}><Spans items={b.inline} /></AppText>;
    case 'bullet': return <View style={styles.item}><AppText tone="dim">•</AppText><AppText auto selectable style={{ flex: 1 }}><Spans items={b.inline} /></AppText></View>;
    case 'number': return <View style={styles.item}><AppText tone="dim">{b.n}.</AppText><AppText auto selectable style={{ flex: 1 }}><Spans items={b.inline} /></AppText></View>;
    case 'quote': return <View style={styles.quote}><AppText auto selectable tone="dim"><Spans items={b.inline} /></AppText></View>;
    case 'rule': return <View style={{ height: 1, backgroundColor: color.line }} />;
    case 'code':
      return (
        // code reads left to right in any language
        <ScrollView horizontal style={styles.code} showsHorizontalScrollIndicator={false}>
          <AppText selectable size="small" style={{ fontFamily: font.mono, writingDirection: 'ltr', textAlign: 'left' }}>{b.text}</AppText>
        </ScrollView>
      );
  }
}

export function Markdown({ text }: { text: string }) {
  const list = useMemo(() => blocks(text), [text]);
  return <View style={{ gap: space.sm }}>{list.map((b, i) => <BlockView key={i} b={b} />)}</View>;
}

const styles = StyleSheet.create({
  inlineCode: { fontFamily: font.mono, backgroundColor: color.sunken, fontSize: 14 },
  item: { flexDirection: 'row', gap: space.sm },
  quote: { borderStartWidth: 3, borderStartColor: color.line, paddingStart: space.md },
  code: { backgroundColor: color.sunken, borderRadius: radius.sm, padding: space.md },
});
