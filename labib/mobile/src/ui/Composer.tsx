/**
 * Floating pill composer (AppuBot screen-02 pattern): circular + attach button on start, expanding text input,
 * Dictate mic + accent Voice mode waveform button (switches to Send arrow when typing, Stop square while busy).
 */
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { familyFor, FONT_NAMES } from '../core/theme';
import { haptics } from '../platform/haptics';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { makeStyles, radius, space, useTheme } from './theme';

export function Composer({ onSend, onStop, onAttach, onVoice, busy, placeholder, disabled, accessory }: {
  onSend: (text: string) => void;
  onStop?: () => void;
  onAttach?: () => void;
  onVoice?: () => void;
  busy?: boolean;
  placeholder: string;
  disabled?: boolean;
  /** a button beside Send/Voice that may fill the draft (dictation: ui/voice/DictateButton.tsx) */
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
        {onAttach ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('chat.attach')}
            onPress={() => { haptics.tick(); onAttach(); }}
            hitSlop={6}
            style={({ pressed }) => [s.circle, { backgroundColor: c.surface2, opacity: pressed ? 0.7 : 1 }]}
          >
            <Icon name="plus" size={20} color={c.fg} />
          </Pressable>
        ) : null}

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
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('chat.stop')}
            onPress={() => { haptics.press(); onStop(); }}
            hitSlop={6}
            style={[s.circle, { backgroundColor: c.primary }]}
          >
            <Icon name="stop" size={14} color={c.primaryFg} />
          </Pressable>
        ) : !text.trim() && onVoice ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('voice.call')}
            onPress={() => { haptics.press(); onVoice(); }}
            hitSlop={6}
            style={({ pressed }) => [s.circle, { backgroundColor: c.accent, opacity: pressed ? 0.75 : 1 }]}
          >
            <Icon name="waveform" size={19} color={c.onAccent} />
          </Pressable>
        ) : (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('common.send')}
            accessibilityState={{ disabled: !can }}
            onPress={send}
            disabled={!can}
            hitSlop={6}
            style={[s.circle, { backgroundColor: can ? c.accent : c.surface2 }]}
          >
            <View style={{ transform: [{ scaleX: lang === 'ar' ? -1 : 1 }] }}>
              <Icon name="send" size={18} color={can ? c.onAccent : c.faint} />
            </View>
          </Pressable>
        )}
      </View>
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  wrap: { paddingHorizontal: space.md, paddingTop: space.xs, paddingBottom: space.sm, backgroundColor: t.c.bg },
  bar: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 6, paddingHorizontal: 8, paddingVertical: 6,
    borderRadius: radius.pill, backgroundColor: t.c.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
    ...(t.scheme === 'light' ? { shadowColor: t.c.shadow, shadowOpacity: 0.07, shadowRadius: 14, shadowOffset: { width: 0, height: 4 }, elevation: 3 } : {}),
  },
  input: { flex: 1, minHeight: 38, maxHeight: 140, paddingTop: 8, paddingBottom: 8, paddingHorizontal: 6, color: t.c.fg, fontSize: 16 },
  circle: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
}));
