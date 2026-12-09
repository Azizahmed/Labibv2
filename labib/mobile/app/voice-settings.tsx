/**
 * Settings > Voice on the phone, as people get it (logged items 76 and 77). Hearing: one model nobody picks or sees
 * named, downloaded after install (core/voice/phonePack.ts): its size, its progress, pause and resume, Wi-Fi or mobile
 * data, the language you speak, where hearing runs (this phone, or the paired computer), and Delete. Spoken replies:
 * Labib's server reads them, asked through the paired computer, within the account's minutes: how many are left, and
 * an hour to add. The models, voices and "same as my computer" from before stay in the code (core/voice) until they
 * are deleted; this screen no longer shows them.
 */
import { useRouter } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Alert, Linking, Pressable, ScrollView, StyleSheet } from 'react-native';
import { findVoiceModel } from '@appubot/protocol';
import { modelSize, type PhoneVoice } from '../src/core/voice/phoneModels';
import {
  currentRoute, engineInfo, fullPack, loadVoice, refreshAllowance, refreshComputerVoice, removeAllModels, setPhoneVoice, usedBytes, voiceHourCheckout, voiceStore,
} from '../src/platform/voice';
import { PackStatus, useVoiceSetup } from '../src/ui/voice/VoiceSetup';
import { devScreensAllowed } from '../src/core/devOnly';
import { Icon } from '../src/ui/Icon';
import { useWords } from '../src/ui/hooks';
import { AppText, Button, Card, Header, Screen } from '../src/ui/kit';
import { VoiceIcon } from '../src/ui/voice/VoiceIcon';
import { makeStyles, radius, space, useTheme } from '../src/ui/theme';

const useVoice = () => useSyncExternalStore(voiceStore.subscribe, voiceStore.get, voiceStore.get);
/** a size kept left to right inside Arabic text ("682 MB", not "MB 682") */
const size = (bytes: number) => `\u2066${modelSize(bytes)}\u2069`;
/** minutes for people: whole ones rounded down ("14"), the last one by its seconds ("0:40"), kept left to right */
const minutes = (seconds: number) => {
  const s = Math.max(0, Math.floor(seconds));
  return `\u2066${s >= 60 || s === 0 ? String(Math.floor(s / 60)) : `0:${String(s).padStart(2, '0')}`}\u2069`;
};

/** "Arabic" / "العربية" for 'ar' where the phone's Intl knows it, else the code */
function languageName(code: string, lang: string): string {
  try { return new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code; } catch { return code; }
}

const WHERE: PhoneVoice['where'][] = ['auto', 'phone', 'computer'];

export default function VoiceSettings() {
  const { c } = useTheme();
  const styles = useStyles();
  const router = useRouter();
  const { t, lang } = useWords();
  const v = useVoice();
  const packSheet = useVoiceSetup();
  const [buying, setBuying] = useState(false);

  useEffect(() => {
    void (async () => {
      await loadVoice(true);
      await Promise.all([refreshComputerVoice(), refreshAllowance()]);
    })();
  }, []);

  const route = currentRoute();
  const pack = fullPack();
  // the languages the hearing people get takes; unpicked ('auto'), it is told Labib's own
  const languages = [...(findVoiceModel(v.voice.sttModel)?.languages ?? [])].sort((a, b) => languageName(a, lang).localeCompare(languageName(b, lang), lang));
  const picked = v.voice.language === 'auto' || !languages.includes(v.voice.language) ? 'auto' : v.voice.language;
  const used = usedBytes();
  const confirmDeleteAll = () => Alert.alert(t('vpack.deleteAll'), t('vpack.deleteAll.body', { size: size(used) }), [
    { text: t('common.cancel'), style: 'cancel' },
    { text: t('vs.delete'), style: 'destructive', onPress: () => { void removeAllModels(); } },
  ]);
  const a = v.allowance?.allowance;
  const price = a ? (a.extraHour.currency === 'SAR' ? t('speech.price.sar', { n: `\u2066${a.extraHour.amount / 100}\u2069` }) : `\u2066${a.extraHour.currency} ${a.extraHour.amount / 100}\u2069`) : '';
  const buy = () => {
    void (async () => {
      setBuying(true);
      try {
        const url = await voiceHourCheckout();
        if (url) await Linking.openURL(url);
        else Alert.alert(t('speech.buy.failed'));
      } catch { Alert.alert(t('speech.buy.failed')); } finally { setBuying(false); }
    })();
  };

  return (
    <Screen edges={['top', 'bottom']}>
      {packSheet.sheet}
      <Header back title={t('vs.title')} />
      <ScrollView contentContainerStyle={styles.body}>
        <AppText size="small" weight="semibold" tone="muted">{t('hearing.title')}</AppText>
        {pack.length ? (
          <Card style={{ gap: space.sm }}>
            <AppText weight="semibold">{t('vsetup.title')}</AppText>
            <AppText size="small" tone="muted" auto>{t('hearing.about')}</AppText>
            {v.consent?.choice === 'computer' ? <AppText size="small" tone="muted" auto>{t('vpack.computer')}</AppText> : null}
            <PackStatus onStart={() => { void packSheet.ask({ canComputer: false }); }} />
          </Card>
        ) : null}

        <AppText size="small" weight="semibold" tone="muted">{t('hearing.language')}</AppText>
        <Card style={{ padding: 0, gap: 0, overflow: 'hidden' }}>
          {['auto', ...languages].map((code, i) => (
            <Pressable key={code} accessibilityRole="radio" accessibilityState={{ checked: picked === code }} onPress={() => { void setPhoneVoice({ language: code }); }} style={[styles.option, i < languages.length && styles.line]}>
              <AppText style={{ flex: 1 }} auto>{code === 'auto' ? t('hearing.language.app', { name: languageName(lang, lang) }) : languageName(code, lang)}</AppText>
              {picked === code ? <Icon name="check" size={18} color={c.accentStrong} /> : null}
            </Pressable>
          ))}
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

        <AppText size="small" weight="semibold" tone="muted">{t('speech.title')}</AppText>
        <Card style={{ gap: space.sm }}>
          <AppText size="small" tone="muted" auto>{t('speech.about')}</AppText>
          {!v.allowance ? <AppText size="small" auto>{t('speech.unknown')}</AppText>
            : !v.allowance.signedIn ? <AppText size="small" auto>{t('speech.why.signed_out')}</AppText>
              : !a ? <AppText size="small" auto>{t(`speech.why.${v.allowance.why ?? 'failed'}` as never)}</AppText>
                : (
                  <>
                    <AppText weight="semibold">{t('speech.left', { n: minutes(a.remainingSeconds) })}</AppText>
                    {!a.available ? <AppText size="small" auto>{t('speech.why.off')}</AppText> : a.remainingSeconds <= 0 ? <AppText size="small" auto>{t('speech.ended')}</AppText> : null}
                    <Button variant={a.remainingSeconds <= 0 ? 'primary' : 'secondary'} label={t('speech.buy', { price })} busy={buying} onPress={buy} />
                  </>
                )}
          <Button variant="ghost" label={t('speech.refresh')} onPress={() => { void refreshAllowance(); }} />
        </Card>

        <AppText size="note" tone="faint" auto>{t('vs.now', { what: route.hear && route.speak ? (route.hear === route.speak ? t(route.hear === 'phone' ? 'voice.where.phone' : 'voice.where.computer') : t('voice.where.mixed', { hear: t(`voice.place.${route.hear}` as never), speak: t(`voice.place.${route.speak}` as never) })) : route.hear || route.speak ? t('voice.where.computer') : t('vs.computer.none') })}</AppText>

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
