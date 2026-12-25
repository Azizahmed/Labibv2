/**
 * A sheet that rises from the bottom over a dimmed screen (a message's actions, Teach as a routine, a new thread's
 * bot): the desktop's popover at a phone's size. Its one close is the ✕ at its top end corner (CloseButton.tsx); a tap
 * on the dim, or Back, closes it too. It sets its own direction (a modal is a layout root of its own, like a screen).
 */
import type { ReactNode } from 'react';
import { KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CloseButton } from './CloseButton';
import { useWords } from './hooks';
import { AppText } from './kit';
import { makeStyles, space } from './theme';

export function Sheet({ open, onClose, title, hideHeader, children }: { open: boolean; onClose: () => void; title?: string; hideHeader?: boolean; children: ReactNode }) {
  const { rtl, t } = useWords();
  const s = useStyles();
  const insets = useSafeAreaInsets();
  return (
    <Modal visible={open} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView style={{ flex: 1, direction: rtl ? 'rtl' : 'ltr' }} behavior={Platform.OS === 'ios' ? 'padding' : 'height'}>
        <Pressable style={s.dim} onPress={onClose} accessibilityRole="button" accessibilityLabel={t('common.close')} />
        <View style={[s.sheet, { paddingBottom: insets.bottom + space.lg }]}>
          <View style={s.grabber} />
          {!hideHeader ? (
            <View style={s.head}>
              {title ? <AppText weight="semibold" size="heading" style={{ flex: 1 }}>{title}</AppText> : <View style={{ flex: 1 }} />}
              <CloseButton onClose={onClose} />
            </View>
          ) : null}
          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: space.lg, gap: space.md }} keyboardShouldPersistTaps="handled">{children}</ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const useStyles = makeStyles((t) => ({
  dim: { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0, backgroundColor: 'rgba(0,0,0,0.38)' },
  sheet: {
    position: 'absolute', start: 0, end: 0, bottom: 0, maxHeight: '86%', backgroundColor: t.c.raised, gap: space.md,
    borderTopStartRadius: 26, borderTopEndRadius: 26, paddingTop: space.sm,
    borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg },
  grabber: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: t.c.surface3, marginBottom: space.xs },
}));
