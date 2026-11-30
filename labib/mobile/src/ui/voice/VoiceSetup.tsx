/**
 * The phone's own voice, downloaded after install (core/voice/phonePack.ts). `useVoiceSetup` gives a voice use (a
 * call, the composer's mic) the sheet that asks first: what downloads and why (no speech model is in the app), each
 * model and its size, the total, whether the phone is on Wi-Fi, the room free; then Download (on Wi-Fi now, or
 * "when on Wi-Fi" from mobile data), Use my computer for now, or Not now. `PackStatus` is the download as one line
 * with its bar and its buttons (pause, resume, continue on mobile data), for Settings › Voice and the call.
 */
import { useCallback, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Modal, Pressable, ScrollView, View } from 'react-native';
import { findVoiceModel, voiceModelName, type VoiceModelId } from '@appubot/protocol';
import { modelSize } from '../../core/voice/phoneModels';
import { netHint, type PackItem, type PackState } from '../../core/voice/phonePack';
import {
  chooseComputerVoice, currentPack, currentPackState, downloadPack, isWaitingForWifi, networkNow, pausePack, refreshSpace,
  voiceStore,
} from '../../platform/voice';
import { useWords } from '../hooks';
import { Icon } from '../Icon';
import { AppText, Button } from '../kit';
import { makeStyles, radius, space, useTheme } from '../theme';

/** a size kept left to right inside Arabic text ("682 MB", not "MB 682") */
export const sizeLtr = (bytes: number) => `⁦${modelSize(bytes)}⁩`;
const share = (x: number) => Math.floor(Math.max(0, Math.min(1, x)) * 100);
/** a percentage kept left to right inside Arabic text ("2%", not "%2") */
export const pct = (x: number) => `\u2066${share(x)}%\u2069`;

export const useVoiceModel = () => useSyncExternalStore(voiceStore.subscribe, voiceStore.get, voiceStore.get);

/** What a model does in the pack, in words: the main voice by the language it reads. */
export function roleKey(it: PackItem): string {
  if (it.role !== 'voice') return `vsetup.role.${it.role}`;
  const reads = findVoiceModel(it.id)?.reads ?? [];
  return reads.length === 1 && (reads[0] === 'ar' || reads[0] === 'en') ? `vsetup.role.reader-${reads[0]}` : 'vsetup.role.voice';
}

export type SetupChoice = 'download' | 'computer' | 'later';

function SetupSheet({ visible, canComputer, onDone }: { visible: boolean; canComputer: boolean; onDone: (c: SetupChoice) => void }) {
  const { c } = useTheme();
  const styles = useStyles();
  const { t, rtl, lang } = useWords();
  const v = useVoiceModel();
  const pack = currentPack();
  const state = currentPackState();
  const hint = netHint(v.net);
  const free = v.space?.free ?? null;
  const fits = free === null || free >= state.left + 500e6;
  const [busy, setBusy] = useState(false);
  const go = async (mobile: boolean, wait = false) => {
    setBusy(true);
    try {
      const r = await downloadPack(wait ? {} : { mobile });
      onDone(r === 'nospace' ? 'later' : 'download');
    } finally { setBusy(false); }
  };
  const resuming = state.have > 0;
  const size = sizeLtr(state.left || state.total);
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={() => onDone('later')} statusBarTranslucent>
      <Pressable style={styles.scrim} onPress={() => onDone('later')} accessibilityRole="button" accessibilityLabel={t('vsetup.later')} />
      <View style={[styles.sheet, { direction: rtl ? 'rtl' : 'ltr' }]}>
        <ScrollView contentContainerStyle={{ gap: space.md }}>
          <View style={styles.grab} />
          <AppText size="heading" weight="semibold">{t('vsetup.title')}</AppText>
          <AppText size="small" tone="muted">{t('vsetup.body')}</AppText>
          <View style={styles.list}>
            {pack.map((it, i) => (
              <View key={it.id} style={[styles.item, i > 0 && styles.line]}>
                <View style={{ flex: 1, gap: 2 }}>
                  <AppText size="small" tone="muted">{t(roleKey(it) as never)}</AppText>
                  <AppText weight="semibold">{voiceModelName(findVoiceModel(it.id) ?? { name: it.id }, lang)}</AppText>
                </View>
                {v.models[it.id]?.phase === 'ready' ? <Icon name="check" size={18} color={c.success} /> : <AppText size="small" tone="muted">{sizeLtr(it.bytes)}</AppText>}
              </View>
            ))}
            <View style={[styles.item, styles.line]}>
              <AppText weight="semibold" style={{ flex: 1 }}>{t('vsetup.total')}</AppText>
              <AppText weight="semibold">{sizeLtr(state.total)}</AppText>
            </View>
          </View>
          <View style={styles.facts}>
            <View style={styles.fact}>
              <Icon name="wifi" size={16} color={hint === 'wifi' ? c.success : hint === 'mobile' ? c.warning : c.muted} />
              <AppText size="small" style={{ flex: 1 }}>{hint === 'mobile' ? t('vsetup.net.mobile', { size }) : hint === 'offline' ? t('vsetup.net.offline') : t('vsetup.net.wifi')}</AppText>
            </View>
            {free !== null ? (
              <View style={styles.fact}>
                <Icon name={fits ? 'check' : 'alert'} size={16} color={fits ? c.success : c.danger} />
                <AppText size="small" tone={fits ? 'fg' : 'danger'} style={{ flex: 1 }}>{fits ? t('vsetup.space', { free: sizeLtr(free) }) : t('vsetup.nospace', { size, free: sizeLtr(free) })}</AppText>
              </View>
            ) : null}
          </View>
          <AppText size="note" tone="faint">{t('vsetup.private')}{canComputer ? ` ${t('vsetup.meanwhile')}` : ''}</AppText>
          <View style={{ gap: space.sm }}>
            {hint === 'mobile' ? (
              <>
                <Button label={t('vsetup.wait')} busy={busy} disabled={!fits} onPress={() => { void go(false, true); }} />
                <Button variant="secondary" label={t('vsetup.go.mobile', { size })} disabled={!fits || busy} onPress={() => { void go(true); }} />
              </>
            ) : (
              <Button label={resuming ? t('vsetup.resume', { size }) : t('vsetup.go', { size })} busy={busy} disabled={!fits} onPress={() => { void go(false); }} />
            )}
            {canComputer ? <Button variant="secondary" label={t('vsetup.computer')} disabled={busy} onPress={() => { void chooseComputerVoice().then(() => onDone('computer')); }} /> : null}
            <Button variant="ghost" label={t('vsetup.later')} disabled={busy} onPress={() => onDone('later')} />
          </View>
        </ScrollView>
      </View>
    </Modal>
  );
}

/**
 * The sheet, and `ask()` to show it: resolves with what the person chose (`later` when they closed it). It looks at
 * the network and the room free first, so the sheet says them as it opens.
 */
export function useVoiceSetup(): { sheet: ReactNode; ask: (o: { canComputer: boolean }) => Promise<SetupChoice> } {
  const [open, setOpen] = useState<{ canComputer: boolean } | null>(null);
  const done = useRef<((c: SetupChoice) => void) | null>(null);
  const ask = useCallback(async (o: { canComputer: boolean }) => {
    await Promise.all([networkNow(), refreshSpace()]);
    return new Promise<SetupChoice>((resolve) => { done.current = resolve; setOpen(o); });
  }, []);
  const sheet = <SetupSheet visible={!!open} canComputer={!!open?.canComputer} onDone={(c) => { setOpen(null); done.current?.(c); done.current = null; }} />;
  return { sheet, ask };
}

/** The pack's download in words: done, running, waiting on Wi-Fi, trying again, stopped, or not there. */
export function packLine(t: (k: never, p?: Record<string, string | number>) => string, s: PackState, o: { waitingWifi: boolean; retrying: boolean }): string {
  const tt = t as (k: string, p?: Record<string, string | number>) => string;
  if (s.phase === 'ready') return tt('vpack.ready', { size: sizeLtr(s.total) });
  if (s.phase === 'downloading') return tt('vpack.downloading', { percent: pct(s.total ? s.have / s.total : 0), have: sizeLtr(s.have), total: sizeLtr(s.total) });
  if (o.waitingWifi) return tt('vpack.waitingWifi', { size: sizeLtr(s.left) });
  if (o.retrying) return tt('vpack.retrying');
  if (s.have > 0) return tt('vpack.paused', { size: sizeLtr(s.left) });
  return tt('vpack.none', { size: sizeLtr(s.total) });
}

const ERRORS = ['nospace', 'network', 'checksum'];

/** The download as one card's insides: its line, its bar, and what can be done now. */
export function PackStatus({ onStart, compact }: { onStart: () => void; compact?: boolean }) {
  const { c } = useTheme();
  const styles = useStyles();
  const { t } = useWords();
  const v = useVoiceModel();
  const s = currentPackState();
  const waitingWifi = isWaitingForWifi();
  const retrying = v.packRun.retryAt !== null;
  const line = packLine(t as never, s, { waitingWifi, retrying });
  const showBar = s.phase !== 'ready' && s.have > 0;
  const error = s.phase === 'error' && !retrying && s.error ? (ERRORS.includes(s.error) ? `vs.err.${s.error}` : 'vs.err.generic') : null;
  return (
    <View style={{ gap: space.sm }}>
      <View style={styles.fact}>
        {s.phase === 'ready' ? <Icon name="check" size={16} color={c.success} /> : null}
        <AppText size="small" style={{ flex: 1, color: s.phase === 'ready' ? c.success : c.fg }}>{line}</AppText>
      </View>
      {showBar ? <View style={styles.bar}><View style={[styles.fill, { width: `${share(s.total ? s.have / s.total : 0)}%`, backgroundColor: s.phase === 'downloading' ? c.accent : c.faint }]} /></View> : null}
      {error ? <AppText size="small" tone="danger">{t(error as never)}</AppText> : null}
      {compact ? null : s.phase === 'downloading' ? (
        <Button variant="ghost" label={t('vpack.pause')} onPress={() => { void pausePack(); }} />
      ) : waitingWifi ? (
        <Button variant="secondary" label={t('vpack.continueMobile')} onPress={() => { void downloadPack({ mobile: true }); }} />
      ) : s.phase !== 'ready' && s.total > 0 ? (
        <Button label={s.have > 0 ? t('vsetup.resume', { size: sizeLtr(s.left) }) : t('vsetup.go', { size: sizeLtr(s.total) })} onPress={onStart} />
      ) : null}
    </View>
  );
}

/** the ids of the pack (for a screen's list of rows) */
export const packIds = (): VoiceModelId[] => currentPack().map((x) => x.id);

const useStyles = makeStyles(({ c }) => ({
  scrim: { flex: 1, backgroundColor: 'rgba(0,0,0,0.45)' },
  sheet: { backgroundColor: c.bg, borderTopLeftRadius: radius.sheet, borderTopRightRadius: radius.sheet, paddingHorizontal: space.lg, paddingTop: space.sm, paddingBottom: space.xl, maxHeight: '88%' },
  grab: { alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: c.border, marginBottom: space.xs },
  list: { backgroundColor: c.raised, borderRadius: radius.card, paddingHorizontal: space.md },
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: space.sm + 2 },
  line: { borderTopWidth: 1, borderTopColor: c.border },
  facts: { gap: space.xs },
  fact: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  bar: { height: 6, borderRadius: radius.pill, backgroundColor: c.surface2, overflow: 'hidden' },
  fill: { height: 6 },
}));
