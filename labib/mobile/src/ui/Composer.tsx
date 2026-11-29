/** The box a person writes in, with Send (and Stop while the bot is working). */
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, TextInput, View } from 'react-native';
import { useWords } from './hooks';
import { Icon } from './Icon';
import { color, font, radius, space } from './theme';

export function Composer({ onSend, onStop, busy, placeholder, disabled, accessory }: {
  onSend: (text: string) => void; onStop?: () => void; busy?: boolean; placeholder: string; disabled?: boolean;
  /** a button beside Send that may fill the draft (dictation: ui/voice/DictateButton.tsx) */
  accessory?: (draft: { text: string; setText: (text: string) => void }) => ReactNode;
}) {
  const [text, setText] = useState('');
  const { t } = useWords();
  const can = !!text.trim() && !disabled;
  const send = () => {
    if (!can) return;
    onSend(text.trim());
    setText('');
  };
  return (
    <View style={styles.bar}>
      <TextInput
        value={text}
        onChangeText={setText}
        placeholder={placeholder}
        placeholderTextColor={color.faint}
        multiline
        style={styles.input}
        accessibilityLabel={placeholder}
      />
      {accessory?.({ text, setText })}
      {busy && !text.trim() && onStop ? (
        <Pressable accessibilityRole="button" accessibilityLabel={t('chat.stop')} onPress={onStop} style={[styles.send, { backgroundColor: color.raised }]}>
          <Icon name="stop" size={18} color={color.text} />
        </Pressable>
      ) : (
        <Pressable accessibilityRole="button" accessibilityLabel={t('common.send')} onPress={send} disabled={!can} style={[styles.send, { backgroundColor: can ? color.accent : color.raised }]}>
          <Icon name="send" size={20} color={can ? color.onAccent : color.faint} />
        </Pressable>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', alignItems: 'flex-end', gap: space.sm, paddingHorizontal: space.md, paddingVertical: space.sm, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line, backgroundColor: color.bg },
  input: { flex: 1, minHeight: 44, maxHeight: 140, paddingHorizontal: space.lg, paddingTop: 12, paddingBottom: 12, color: color.text, backgroundColor: color.raised, borderRadius: radius.lg, fontFamily: font.regular, fontSize: 16 },
  send: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
});
