/**
 * Settings > Voice on the phone. First the phone's own voice as one download (no speech model is in the app: the
 * hearing model and a voice for Arabic and for English come after install, core/voice/phonePack.ts): its size, its
 * progress, pause and resume, Wi-Fi or mobile data, and Delete all. The phone can use the same voice as its
 * computer: "Same as <computer>" reads that computer's `settings.voice` and puts the same two models on the phone (the same files from the same pinned URLs,
 * checked by sha256, in the same folders), and offers to follow when the computer's picks change. Once the phone's
 * picks are the computer's and both models are in, it only says so, with a check. Each model shows
 * its size, its download (progress, cancel, resume), and can be downloaded again or deleted. Where speech runs, and a
 * sample of the voice.
 */
import { useRouter } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { findVoiceModel, voiceFor, voiceModelName, type VoiceModelId } from '@appubot/protocol';
import type { ModelState } from '../src/core/voice/modelStore';
import { NABRA_MODELS, downloadCheck, isNabra, modelSize, phoneModel, planFromComputer, sameVoice, speaksWords, type PhoneVoice } from '../src/core/voice/phoneModels';
import {
  cancelModel, currentRoute, downloadModel, engineInfo, fullPack, loadVoice, models, networkNow, phoneEngine, playSample,
  refreshComputerSetup, refreshSpace, removeAllModels, removeModel, setPhoneVoice, useComputerVoice, usedBytes, voiceStore,
} from '../src/platform/voice';
import { PackStatus, roleKey, useVoiceSetup } from '../src/ui/voice/VoiceSetup';
import { translate } from '../src/core/i18n';
import { computerCloudLines } from '../src/core/voiceCloud';
import { devScreensAllowed } from '../src/core/devOnly';
import { Icon } from '../src/ui/Icon';
import { useWords } from '../src/ui/hooks';
import { AppText, Button, Card, Header, Pill, Screen } from '../src/ui/kit';
import { VoiceIcon } from '../src/ui/voice/VoiceIcon';
import { makeStyles, radius, space, useTheme } from '../src/ui/theme';

const useVoice = () => useSyncExternalStore(voiceStore.subscribe, voiceStore.get, voiceStore.get);
/** a percentage kept left to right inside Arabic text ("2%", not "%2") */
const pct = (x: number) => `\u2066${Math.floor(x * 100)}%\u2069`;
/** a size kept left to right inside Arabic text ("682 MB", not "MB 682") */
const size = (bytes: number) => `\u2066${modelSize(bytes)}\u2069`;

/** "Arabic" / "العربية" for 'ar' where the phone's Intl knows it, else the code */
function languageName(code: string, lang: string): string {
  try { return new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code; } catch { return code; }
}

/** Downloads a model after the checks: room on the phone, and a word first on mobile data. */
async function startDownload(id: VoiceModelId, t: ReturnType<typeof useWords>['t']): Promise<void> {
  const name = findVoiceModel(id)?.name ?? id;
  await models.refresh(id);
  const left = models.left(id);
  const [net] = await Promise.all([networkNow(), refreshSpace()]);
  const free = voiceStore.get().space?.free ?? Infinity;
  const check = downloadCheck({ bytesLeft: left, free, metered: !!net?.metered, cellular: !!net?.cellular });
  if (!check.fits) {
    Alert.alert(t('vs.space.title'), t('vs.space.body', { name, size: size(left), free: size(free) }));
    return;
  }
  if (check.askFirst) {
    const go = await new Promise<boolean>((resolve) => Alert.alert(t('vs.mobile.title'), t('vs.mobile.body', { name, size: size(left) }), [
      { text: t('common.cancel'), style: 'cancel', onPress: () => resolve(false) },
      { text: t('vs.mobile.go'), onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) }));
    if (!go) return;
  }
  await downloadModel(id).catch(() => undefined);
}

function ModelRow({ id, label, state }: { id: VoiceModelId; label: string; state: ModelState | undefined }) {
  const { c } = useTheme();
  const styles = useStyles();
  const { t, lang } = useWords();
  const m = phoneModel(id, phoneEngine);
  const s = state ?? models.state(id);
  const errorKey = s.error === 'nospace' || s.error === 'network' || s.error === 'checksum' ? `vs.err.${s.error}` : 'vs.err.generic';
  const name = voiceModelName(m.info, lang);
  const confirmDelete = () => Alert.alert(t('vs.delete.title', { name }), t('vs.delete.body', { size: size(s.used || m.bytes) }), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('vs.delete'), style: 'destructive', onPress: () => { void removeModel(id).catch(() => undefined); } },
  ]);
  return (
    <Card style={{ gap: space.sm }}>
      <AppText size="note" tone="muted">{label}</AppText>
      <View style={styles.titleRow}>
        <AppText weight="semibold" style={{ flex: 1 }}>{name}</AppText>
        <AppText size="small" tone="muted">{size(m.bytes)}</AppText>
      </View>
      <AppText size="small" tone="muted">{speaksWords(m.info.speaks, lang)} · {t('vs.credit', { by: m.info.credit.by, license: m.info.credit.license })}</AppText>
      {m.unavailable ? <Pill tone="danger" label={t(`vs.unavailable.${m.unavailable}` as never)} /> : s.phase === 'ready' ? (
        <View style={{ gap: space.sm }}>
          <View style={styles.titleRow}><Icon name="check" size={16} color={c.success} /><AppText size="small" style={{ color: c.success }}>{t('vs.ready')} · {size(s.used || m.bytes)}</AppText></View>
          <View style={styles.buttons}>
            <Button style={{ flex: 1 }} variant="secondary" label={t('vs.redownload')} onPress={() => {
              void (async () => { await removeModel(id).catch(() => undefined); await startDownload(id, t); })();
            }} />
            <Button style={{ flex: 1 }} variant="ghost" label={t('vs.delete')} onPress={confirmDelete} />
          </View>
        </View>
      ) : s.phase === 'downloading' ? (
        <View style={{ gap: space.sm }}>
          <AppText size="small">{t('vs.downloading', { percent: pct(s.total ? s.have / s.total : 0) })} · {size(s.have)} / {size(s.total)}</AppText>
          <View style={styles.bar}><View style={[styles.fill, { width: `${Math.min(100, (s.have / (s.total || 1)) * 100)}%` }]} /></View>
          <Button variant="ghost" label={t('vs.cancel')} onPress={() => cancelModel(id)} />
        </View>
      ) : (
        <View style={{ gap: space.sm }}>
          {s.phase === 'error' ? <AppText size="small" tone="danger">{t(errorKey as never)}</AppText> : null}
          {s.have > 0 ? <View style={styles.bar}><View style={[styles.fill, { width: `${(s.have / (s.total || 1)) * 100}%`, backgroundColor: c.faint }]} /></View> : null}
          <Button label={s.have > 0 ? t('vs.resume', { size: size(s.total - s.have) }) : t('vs.download', { size: size(m.bytes) })} onPress={() => { void startDownload(id, t); }} />
        </View>
      )}
    </Card>
  );
}

const WHERE: PhoneVoice['where'][] = ['auto', 'phone', 'computer'];
/** a model's row title by what it does in the phone's voice */
const ROW_LABEL: Record<string, 'vs.hearing' | 'vs.reading' | 'vs.reader.ar' | 'vs.reader.en'> = {
  'vsetup.role.hearing': 'vs.hearing', 'vsetup.role.voice': 'vs.reading', 'vsetup.role.reader-ar': 'vs.reader.ar', 'vsetup.role.reader-en': 'vs.reader.en',
};

export default function VoiceSettings() {
  const { c } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { t, lang } = useWords();
  const v = useVoice();
  const [asking, setAsking] = useState(true);
  const [failed, setFailed] = useState(false);
  const packSheet = useVoiceSetup();

  useEffect(() => {
    void (async () => {
      await loadVoice(true);
      const setup = await refreshComputerSetup();
      setFailed(!setup);
      setAsking(false);
    })();
  }, []);

  const setup = v.setup;
  const same = sameVoice(v.voice, setup, phoneEngine, (id) => v.models[id]?.phase === 'ready');
  const plan = setup ? planFromComputer(setup, v.voice, phoneEngine) : null;
  const installing = v.installing.length > 0;
  const planBytes = plan ? plan.install.reduce((n, id) => n + models.left(id), 0) : 0;
  const installDone = plan ? plan.install.reduce((n, id) => n + (v.models[id]?.have ?? 0), 0) : 0;
  const installTotal = plan ? plan.install.reduce((n, id) => n + (v.models[id]?.total ?? 0), 0) : 0;
  const route = currentRoute();
  const ttsInfo = findVoiceModel(v.voice.ttsModel);
  const voiceName = ttsInfo?.voices?.find((x) => x.id === v.voice.voice)?.name ?? v.voice.voice;
  const useSame = () => {
    void (async () => {
      // each download asks first where it must (space, mobile data); then the phone takes the computer's picks
      voiceStore.set((x) => ({ ...x, installing: plan ? plan.install.filter((id) => !models.ready(id)) : [] }));
      try {
        if (plan) for (const id of plan.install) {
          if (models.ready(id)) continue;
          await startDownload(id, t);
          if (!models.ready(id)) return;
        }
      } finally {
        voiceStore.set((x) => ({ ...x, installing: [] }));
      }
      await useComputerVoice().catch(() => undefined);
    })();
  };

  // a row per model the phone's voice uses: hearing, the voice, and the reader of the language the voice doesn't read
  const pack = fullPack();
  const rows: { id: VoiceModelId; label: string }[] = [
    ...pack.map((it) => ({ id: it.id, label: t(ROW_LABEL[roleKey(it)] ?? 'vs.reading') })),
    ...[{ id: v.voice.sttModel as VoiceModelId, label: t('vs.hearing') }, { id: v.voice.ttsModel as VoiceModelId, label: t('vs.reading') }].filter((r) => !pack.some((it) => it.id === r.id)),
  ];
  // the Saudi voice not in use, while its files are still on the phone: its row, to delete it
  for (const id of NABRA_MODELS) {
    const s = v.models[id];
    if (!rows.some((r) => r.id === id) && s && (s.phase !== 'missing' || s.have > 0)) rows.push({ id, label: t('vs.arabic.title') });
  }
  // Arabic voice: Nabra Saudi, or the same voice small and fast; one not downloaded yet downloads first
  const pickArabic = (id: (typeof NABRA_MODELS)[number]) => {
    void (async () => {
      if (!models.ready(id)) {
        await startDownload(id, t);
        if (!models.ready(id)) return;
      }
      await setPhoneVoice({ ttsModel: id, voice: voiceFor(id, v.voice.voice) });
    })();
  };
  const used = usedBytes();
  const confirmDeleteAll = () => Alert.alert(t('vpack.deleteAll'), t('vpack.deleteAll.body', { size: size(used) }), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('vs.delete'), style: 'destructive', onPress: () => { void removeAllModels(); } },
  ]);

  return (
    <Screen edges={['top', 'bottom']}>
      {packSheet.sheet}
      <Header back title={t('vs.title')} />
      <ScrollView contentContainerStyle={styles.body}>
        {pack.length ? (
          <Card style={{ gap: space.sm }}>
            <AppText weight="semibold">{t('vsetup.title')}</AppText>
            {v.consent?.choice === 'computer' ? <AppText size="small" tone="muted" auto>{t('vpack.computer')}</AppText> : null}
            <PackStatus onStart={() => { void packSheet.ask({ canComputer: false }); }} />
          </Card>
        ) : null}

        {same === 'done' && setup && plan && !installing ? (
          // nothing left to do: a quiet line, no button (it comes back when the computer's picks change)
          <Card style={{ gap: space.sm }}>
            <View style={styles.titleRow} accessibilityRole="summary">
              <Icon name="check" size={18} color={c.success} strokeWidth={2.4} />
              <AppText weight="semibold" style={{ flex: 1 }}>{t('vs.same.title', { name: setup.name })}</AppText>
            </View>
            {plan.unsupported.map((id) => <AppText key={id} size="small" tone="muted" auto>{t('vs.same.unsupported', { model: findVoiceModel(id)?.name ?? id, name: setup.name })}</AppText>)}
          </Card>
        ) : (
        <Card style={{ gap: space.sm, borderWidth: 1, borderColor: c.accent }}>
          <AppText weight="semibold">{t('vs.same.title', { name: setup?.name ?? '…' })}</AppText>
          {setup && plan ? (
            <>
              {plan.install.length === 0 ? null : <AppText size="small" tone="muted" auto>{t('vs.same.body', { name: setup.name, stt: findVoiceModel(setup.voice.sttModel)?.name ?? setup.voice.sttModel, tts: findVoiceModel(setup.voice.ttsModel)?.name ?? setup.voice.ttsModel, size: size(planBytes || plan.install.reduce((n, id) => n + phoneModel(id, phoneEngine).bytes, 0)) })}</AppText>}
              {plan.unsupported.map((id) => <AppText key={id} size="small" tone="danger" auto>{t('vs.same.unsupported', { model: findVoiceModel(id)?.name ?? id, name: setup.name })}</AppText>)}
              {installing ? <AppText size="small">{t('vs.same.installing', { percent: pct(installTotal ? installDone / installTotal : 0) })}</AppText>
                // none of the computer's pair runs on phones: nothing to take (it would only leave the phone's own voice)
                : plan.install.length === 0 ? null
                : same === 'changed' ? (<><AppText size="small" auto>{t('vs.same.changed', { name: setup.name })}</AppText><Button label={t('vs.same.update')} onPress={useSame} /></>)
                  : <Button label={planBytes ? `${t('vs.same.go')} · ${size(planBytes)}` : t('vs.same.go')} onPress={useSame} />}
            </>
          ) : asking ? <AppText size="small" tone="muted">…</AppText> : failed ? <AppText size="small" tone="muted">{t('vs.same.unknown', { name: '' })}</AppText> : null}
        </Card>
        )}

        {rows.map((r) => <ModelRow key={r.id} id={r.id} label={r.label} state={v.models[r.id]} />)}

        {isNabra(v.voice.ttsModel) ? (
          <>
            <AppText size="small" weight="semibold" tone="muted">{t('vs.arabic.title')}</AppText>
            <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
              {NABRA_MODELS.map((id, i) => {
                const m = phoneModel(id, phoneEngine);
                const s = v.models[id] ?? models.state(id);
                const picked = v.voice.ttsModel === id;
                const state = s.phase === 'downloading' ? t('vs.downloading', { percent: pct(s.total ? s.have / s.total : 0) }) : s.phase === 'ready' ? t('vs.ready') : null;
                return (
                  <Pressable key={id} accessibilityRole="radio" accessibilityState={{ checked: picked, disabled: !!m.unavailable }} disabled={picked || !!m.unavailable || s.phase === 'downloading'} onPress={() => pickArabic(id)} style={[styles.option, i < NABRA_MODELS.length - 1 && styles.line]}>
                    <View style={{ flex: 1, gap: 2 }}>
                      <AppText weight="semibold">{voiceModelName(m.info, lang)}</AppText>
                      <AppText size="small" tone="muted">{size(m.bytes)}{state ? ` · ${state}` : ''}</AppText>
                    </View>
                    {picked ? <Icon name="check" size={18} color={c.accentStrong} /> : null}
                  </Pressable>
                );
              })}
            </Card>
            <AppText size="note" tone="faint" auto>{t('vs.arabic.body')}</AppText>
          </>
        ) : null}

        <Card style={{ gap: space.sm }}>
          <AppText size="small">{t('vs.language.is', { language: v.voice.language === 'auto' ? t('vs.language.auto') : languageName(v.voice.language, lang) })}</AppText>
          <AppText size="small">{t('vs.voice.is', { voice: voiceName })}</AppText>
          <Button variant="secondary" label={t('vs.sample.play')} disabled={!route.speak} onPress={() => playSample(ttsInfo?.reads?.length === 1 && ttsInfo.reads[0] === 'ar' ? translate('ar', 'vs.sample.text') : t('vs.sample.text'))} />
        </Card>

        <AppText size="small" weight="semibold" tone="muted">{t('vs.where')}</AppText>
        <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
          {WHERE.map((w, i) => (
            <Pressable key={w} accessibilityRole="radio" accessibilityState={{ checked: v.voice.where === w }} onPress={() => { void setPhoneVoice({ where: w }); }} style={[styles.option, i < WHERE.length - 1 && styles.line]}>
              <AppText style={{ flex: 1 }} auto>{t(`vs.where.${w}` as never)}</AppText>
              {v.voice.where === w ? <Icon name="check" size={18} color={c.accentStrong} /> : null}
            </Pressable>
          ))}
        </Card>
        {setup ? (
          // the computer's cloud voice, read only: providers and keys are set up on the computer
          <Card style={{ gap: space.xs }}>
            <AppText weight="semibold" auto>{t('vcloud.title', { computer: setup.name })}</AppText>
            {computerCloudLines(setup.cloud ?? {}, setup.name, t).map((line) => <AppText key={line} size="small" auto>{line}</AppText>)}
            {setup.cloud?.hearing || setup.cloud?.speaking ? <AppText size="note" tone="muted" auto>{t('vcloud.fallback')}</AppText> : null}
            <AppText size="note" tone="muted" auto>{t('vcloud.keys')}</AppText>
            {(setup.cloud?.hearing || setup.cloud?.speaking) && route.hear === 'phone' && route.speak === 'phone' ? <AppText size="note" tone="faint" auto>{t('vcloud.phone')}</AppText> : null}
          </Card>
        ) : null}

        <AppText size="note" tone="faint" auto>{t('vs.now', { what: route.hear === 'phone' && route.speak === 'phone' ? t('voice.where.phone') : route.hear || route.speak ? t('voice.where.computer') : t('vs.computer.none') })}</AppText>

        {v.space ? <AppText size="note" tone="faint" auto>{t('vs.space', { free: size(v.space.free), used: size(used) })}</AppText> : null}
        {used > 0 ? <Button variant="danger" label={t('vpack.deleteAll')} onPress={confirmDeleteAll} /> : null}

        {devScreensAllowed({ dev: __DEV__, nativeDebug: engineInfo?.debug }) ? (
          <Pressable accessibilityRole="button" onPress={() => router.push('/voice-test')} style={styles.debug}>
            <VoiceIcon name="play" size={16} color={c.muted} />
            <AppText size="small" tone="muted">{t('vs.debug')} · {t('vs.debug.open')}</AppText>
          </Pressable>
        ) : null}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles(({ c }) => ({
  body: { paddingHorizontal: space.lg, paddingBottom: space.xxl, gap: space.md },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  buttons: { flexDirection: 'row', gap: space.sm },
  bar: { height: 6, borderRadius: radius.pill, backgroundColor: c.surface2, overflow: 'hidden' },
  fill: { height: 6, backgroundColor: c.accent },
  option: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md, minHeight: 52 },
  line: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: c.border },
  debug: { flexDirection: 'row', alignItems: 'center', gap: space.sm, padding: space.md },
}));
