/**
 * The box a person writes in, as the desktop's composer: a raised, rounded field on the page with Send in the accent
 * (and Stop while the bot is working and nothing is typed).
 *
 * `accessory`: a control beside Send (the voice call's mic button goes here: it shows while nothing is typed, the way
 * the desktop's mic sits next to its send button).
 */
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { familyFor, FONT_NAMES } from '../core/theme';
import { haptics } from '../platform/haptics';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { makeStyles, radius, space, useTheme } from './theme';

export function Composer({ onSend, onStop, busy, placeholder, disabled, accessory }: {
  onSend: (text: string) => void; onStop?: () => void; busy?: boolean; placeholder: string; disabled?: boolean;
  /** a button beside Send that may fill the draft (dictation: ui/voice/DictateButton.tsx) */
  accessory?: (draft: { text: string; setText: (text: string) => void }) => ReactNode;
}) {
  const [text, setText] = useState('');
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const can = !!text.trim() && !disabled;
  const send = () => {
    if (!can) return;
    haptics.press();
    onSend(text.trim());
    setText('');
  };
  const family = familyFor(lang, text || placeholder);
  return (
    <View style={s.wrap}>
      <View style={s.bar}>
        <TextInput
          value={text}
          onChangeText={setText}
          placeholder={placeholder}
          placeholderTextColor={c.faint}
          selectionColor={c.accent}
          multiline
          style={[s.input, { fontFamily: FONT_NAMES[family].regular, textAlign: text ? 'auto' : lang === 'ar' ? 'right' : 'left' }]}
          accessibilityLabel={placeholder}
        />
        {accessory?.({ text, setText })}
        {busy && !text.trim() && onStop ? (
          <Pressable accessibilityRole="button" accessibilityLabel={t('chat.stop')} onPress={() => { haptics.press(); onStop(); }} hitSlop={6} style={[s.send, { backgroundColor: c.primary }]}>
            <Icon name="stop" size={14} color={c.primaryFg} />
          </Pressable>
        ) : (
          <Pressable accessibilityRole="button" accessibilityLabel={t('common.send')} accessibilityState={{ disabled: !can }} onPress={send} disabled={!can} hitSlop={6} style={[s.send, { backgroundColor: can ? c.accent : c.surface2 }]}>
            {/* the arrow points the way text runs */}
            <View style={{ transform: [{ scaleX: lang === 'ar' ? -1 : 1 }] }}><Icon name="send" size={18} color={can ? c.onAccent : c.faint} /></View>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: { paddingHorizontal: space.md, paddingTop: space.xs, paddingBottom: space.sm, backgroundColor: t.c.bg },
  bar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingStart: space.lg, paddingEnd: 6, paddingVertical: 6,
    borderRadius: radius.sheet, backgroundColor: t.c.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
    ...(t.scheme === 'light' ? { shadowColor: t.c.shadow, shadowOpacity: 0.07, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 3 } : {}),
  },
  input: { flex: 1, minHeight: 36, maxHeight: 140, paddingTop: 8, paddingBottom: 8, color: t.c.fg, fontSize: 16 },
  send: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
}));
