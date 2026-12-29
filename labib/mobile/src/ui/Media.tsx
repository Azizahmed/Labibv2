/**
 * What a bot (or the person) sends besides words, as the desktop shows it: pictures as themselves, side by side, a tap
 * opening them full screen; files as tiles that open in the phone's app for their kind. The bytes come through the
 * connection (platform/files.ts).
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Image, Modal, Pressable, StyleSheet, View } from 'react-native';
import type { FileAttachment } from '@appubot/protocol';
import type { Picture } from '../core/chatView';
import { errorCode, isConnected } from '../core/conn';
import type { MessageKey } from '../core/i18n';
import { cachedLocalUri, localFile, openFile } from '../platform/files';
import { haptics } from '../platform/haptics';
import { useApp, useWords } from './hooks';
import { Icon } from './Icon';
import { CloseButton } from './CloseButton';
import { AppText } from './kit';
import { makeStyles, radius, space, useTheme } from './theme';

/** A picture's URI on the phone: its own bytes, a cached local file (instant offline), or fetched once connected. */
function usePictureUri(p: Picture): { uri: string | null; failed: boolean } {
  const connected = useApp((m) => isConnected(m.conn));
  const fileSpec = p.kind === 'file' ? p.file : p.kind === 'url' ? { id: p.url.replace(/\W+/g, '_').slice(-40), name: 'picture', url: p.url } : null;
  const direct = p.kind === 'data'
    ? `data:${p.mimeType};base64,${p.data}`
    : p.kind === 'url' && /^(https?:|data:)/.test(p.url)
      ? p.url
      : fileSpec
        ? cachedLocalUri(fileSpec)
        : null;
  const [uri, setUri] = useState<string | null>(direct);
  const [failed, setFailed] = useState(false);
  const fileId = p.kind === 'file' ? p.file.id : p.kind === 'url' ? p.url : '';
  useEffect(() => {
    if (direct) { setUri(direct); setFailed(false); return; }
    if (!fileSpec || !connected) return;
    let live = true;
    setFailed(false);
    localFile(fileSpec).then((u) => { if (live) setUri(u); }, () => { if (live) setFailed(true); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [direct, fileId, connected]);
  return { uri, failed };
}

function OnePicture({ picture, size, onOpen }: { picture: Picture; size: { width: number; height: number }; onOpen: (uri: string) => void }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const { uri, failed } = usePictureUri(picture);
  return (
    <Pressable
      accessibilityRole="imagebutton" accessibilityLabel={picture.kind === 'file' ? picture.file.name : t('chat.picture')}
      onPress={uri ? () => onOpen(uri) : undefined} style={[s.picture, size]}
    >
      {uri ? <Image source={{ uri }} style={StyleSheet.absoluteFill} resizeMode="cover" accessibilityIgnoresInvertColors />
        : failed ? <View style={s.pictureMiss}><Icon name="image" size={22} color={c.muted} /><AppText size="note" tone="muted" style={{ textAlign: 'center' }}>{t('chat.picture.failed')}</AppText></View>
          : <ActivityIndicator color={c.muted} />}
    </Pressable>
  );
}

/** Pictures side by side in one box (two across, more wrap). */
export function Pictures({ pictures }: { pictures: Picture[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const one = pictures.length === 1;
  const size = one ? { width: 240, height: 200 } : { width: 132, height: 132 };
  return (
    <>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 4, maxWidth: 272 }}>
        {pictures.map((p, i) => <OnePicture key={i} picture={p} size={size} onOpen={(u) => { haptics.tick(); setOpen(u); }} />)}
      </View>
      <Modal visible={!!open} transparent animationType="fade" onRequestClose={() => setOpen(null)} statusBarTranslucent>
        <View style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.94)' }}>
          {open ? <Image source={{ uri: open }} style={{ flex: 1 }} resizeMode="contain" /> : null}
          <View style={{ position: 'absolute', top: 48, end: 16 }}>
            <CloseButton onClose={() => setOpen(null)} />
          </View>
        </View>
      </Modal>
    </>
  );
}

export function sizeText(bytes: number, lang: 'ar' | 'en'): string {
  const kb = lang === 'ar' ? 'ك.ب' : 'KB';
  const mb = lang === 'ar' ? 'م.ب' : 'MB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} ${kb}`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} ${mb}`;
}

/** A file the bot sent (or a page it made): its name and size, opened in the phone's app for its kind. */
export function FileTile({ file, title }: { file: FileAttachment; title?: string }) {
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<MessageKey | null>(null);
  const ext = (file.name.split('.').pop() ?? '').slice(0, 4).toUpperCase();
  const open = async () => {
    haptics.tick();
    setBusy(true);
    setFailed(null);
    try { await openFile(file); } catch (e) { setFailed(errorCode(e) === 'no_opener' ? 'err.no_opener' : 'chat.file.failed'); haptics.error(); }
    setBusy(false);
  };
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${t('chat.file.open')}: ${title ?? file.name}`} onPress={() => { void open(); }} style={({ pressed }) => [s.tile, pressed && { opacity: 0.8 }]}>
      <View style={s.tileIcon}>
        <Icon name="file" size={18} color={c.accentStrong} />
        {ext ? <AppText size="note" weight="bold" style={{ fontSize: 9, lineHeight: 11, color: c.accentStrong }}>{ext}</AppText> : null}
      </View>
      <View style={{ flex: 1, gap: 1 }}>
        <AppText size="small" weight="medium" auto numberOfLines={1}>{title ?? file.name}</AppText>
        <AppText size="note" tone={failed ? 'danger' : 'muted'} numberOfLines={2}>{failed ? t(failed) : busy ? t('chat.file.opening') : file.size ? sizeText(file.size, lang) : file.name}</AppText>
      </View>
      {busy ? <ActivityIndicator size="small" color={c.muted} /> : <Icon name="external" size={16} color={c.muted} />}
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  picture: { borderRadius: 14, overflow: 'hidden', backgroundColor: t.c.surface2, alignItems: 'center', justifyContent: 'center' },
  pictureMiss: { alignItems: 'center', gap: 4, padding: space.md },
  tile: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.raised, borderWidth: StyleSheet.hairlineWidth, borderColor: t.c.hairline, maxWidth: 320, minHeight: 56 },
  tileIcon: { width: 40, height: 40, borderRadius: radius.control, backgroundColor: t.c.accentSoft, alignItems: 'center', justifyContent: 'center' },
}));
