/**
 * Settings › Voice as people get it (logged items 76 and 77): hearing, which runs on this device with one model nobody
 * picks or sees named (only whether it is here, its one download, and the language you speak), and spoken replies,
 * which Labib's server reads within the account's minutes (how many are left, how the free, plan and bought ones were
 * used, an hour to add, or a way to sign in). Drawn with the settings page's own parts (`kit`, from apps/desktop's
 * Voice.tsx); what it does goes back through the callbacks, so nothing here knows the gateway. A group's title and the
 * language row's go to the page in English (`*_TITLE`): the page says them in the interface's language and the
 * settings search lands on them (nav.ts); the other rows' titles are already said.
 */
import { useState, type ComponentType, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import { DEFAULT_VOICE_STT_MODEL, type VoiceAllowance, type VoiceModelStatus } from '@appubot/protocol';
import { useLang } from '../lang';
import { HEARING_TITLE, SPOKEN_LANGUAGE_TITLE, SPOKEN_REPLIES_TITLE, speechMinutes, speechPrice } from './notice';

/* eslint-disable @typescript-eslint/no-explicit-any -- the app's own components, whose prop types live there */
export interface SpeechSettingsKit {
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; bare?: boolean; children: ReactNode }>;
  SettingRow: ComponentType<{ title: ReactNode; description?: ReactNode; children?: ReactNode }>;
  Button: ComponentType<any>;
  Select: ComponentType<any>;
  Badge: ComponentType<{ tone?: 'neutral' | 'success' | 'danger' | 'accent'; children: ReactNode }>;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** "125 MB", "1.2 GB": a download's size, kept left to right inside Arabic */
const size = (bytes: number): string => (bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.round(bytes / 1e6)} MB`);

/** a language named in the interface's language */
function languageName(lang: string, code: string): string {
  try { return new Intl.DisplayNames([lang], { type: 'language' }).of(code) ?? code; } catch { return code; }
}

export interface HearingProps {
  kit: SpeechSettingsKit;
  /** the hearing model on this computer; undefined where it can't hear */
  model: VoiceModelStatus | undefined;
  /** why this computer can't hear, when it can't */
  reason?: string;
  /** the language saved ('auto': the same as Labib's) and the ones hearing takes */
  language: string;
  languages: readonly string[];
  onLanguage(code: string): void;
  onDownload(): void;
  onCancel(): void;
  /** live dictation in this window (undefined where it can't run) */
  live?: LiveHearing;
  /** more rows of the group (Telegram's voice replies) */
  children?: ReactNode;
}

/** Live dictation's own model: it hears in the window, so it is this device's whatever computer is on screen. */
export interface LiveHearing {
  state: 'looking' | 'missing' | 'downloading' | 'ready' | 'failed';
  /** 0 to 1 while it downloads */
  progress?: number;
  bytes: number;
  /** the languages it hears */
  languages: readonly string[];
  onDownload(): void;
}

/** Live dictation's row: ready, or a small download away (the first dictation downloads it too). */
function LiveRow({ kit, live }: { kit: SpeechSettingsKit; live: LiveHearing }) {
  const { SettingRow, Button, Badge } = kit;
  const p = Math.floor((live.progress ?? 0) * 100);
  return (
    <SettingRow
      title={<>{t('labib.hearing.live')}</>}
      description={<>
        <span className="block">{t('labib.hearing.live.about')}</span>
        {live.state === 'missing' ? <span className="mt-1 block text-note text-muted">{t('labib.hearing.live.missing', { size: `⁨${size(live.bytes)}⁩` })}</span> : null}
        {live.state === 'failed' ? <span role="alert" className="mt-1 block text-note text-danger">{t('labib.hearing.live.failed')}</span> : null}
      </>}
    >
      {live.state === 'ready' ? <Badge tone="success">{t('labib.hearing.ready')}</Badge>
        : live.state === 'downloading' ? <span className="text-ui text-muted tabular-nums" role="progressbar" aria-label={t('labib.hearing.live')} aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}><bdi>{p}%</bdi></span>
          : live.state === 'looking' ? null
            : <Button size="sm" variant="secondary" aria-label={`${t('labib.hearing.download')}: ${t('labib.hearing.live')}`} onClick={live.onDownload}>{t('labib.hearing.download')}</Button>}
    </SettingRow>
  );
}

/** Hearing: on this device, ready or one download away, and the language you speak. No model is named or picked. */
export function HearingSettings({ kit, model, reason, language, languages, onLanguage, onDownload, onCancel, live, children }: HearingProps) {
  const lang = useLang();
  const { SettingsGroup, SettingRow, Button, Select, Badge } = kit;
  const state = (): ReactNode => {
    if (!model) return null;
    if (model.phase === 'ready') return <Badge tone="success">{t('labib.hearing.ready')}</Badge>;
    if (model.phase === 'downloading') {
      const p = Math.floor((model.progress ?? 0) * 100);
      return (
        <>
          <span className="text-ui text-muted tabular-nums" role="progressbar" aria-valuenow={p} aria-valuemin={0} aria-valuemax={100}><bdi>{p}%</bdi></span>
          <Button size="sm" variant="ghost" onClick={onCancel}>{t('common.cancel')}</Button>
        </>
      );
    }
    return <Button size="sm" variant="secondary" onClick={onDownload}>{t('labib.hearing.download')}</Button>;
  };
  // where only this window hears, the languages it hears
  const heard = model || !live ? languages : live.languages;
  const shown = language === 'auto' || !heard.includes(language) ? 'auto' : language;
  const named = heard.map((code) => ({ code, name: languageName(lang, code) })).sort((a, b) => a.name.localeCompare(b.name, lang));
  return (
    <SettingsGroup title={HEARING_TITLE}>
      {live ? <LiveRow kit={kit} live={live} /> : null}
      <SettingRow
        title={<>{t(live ? 'labib.hearing.notes' : 'labib.hearing.title')}</>}
        description={<>
          <span className="block">{reason ?? t(live ? 'labib.hearing.notes.about' : 'labib.hearing.about')}</span>
          {model && model.phase === 'missing' ? <span className="mt-1 block text-note text-muted">{t(model.id === DEFAULT_VOICE_STT_MODEL ? 'labib.hearing.notes.comes' : live ? 'labib.hearing.notes.missing' : 'labib.hearing.missing', { size: `⁨${size(model.bytes)}⁩` })}</span> : null}
          {model && model.phase === 'error' ? <span role="alert" className="mt-1 block text-note text-danger">{model.message ?? t('labib.speech.why.failed')}</span> : null}
        </>}
      >
        {state()}
      </SettingRow>
      {model || live ? (
        <SettingRow title={SPOKEN_LANGUAGE_TITLE} description={t('labib.hearing.language.about')}>
          <Select aria-label={t('labib.hearing.language')} fit value={shown} onChange={(e: { target: { value: string } }) => onLanguage(e.target.value)}>
            <option value="auto">{t('labib.hearing.language.app', { name: languageName(lang, lang) })}</option>
            {named.map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
          </Select>
        </SettingRow>
      ) : null}
      {children}
    </SettingsGroup>
  );
}

export interface SpeechProps {
  kit: SpeechSettingsKit;
  /** the account's minutes as the computer last had them; null while they are asked for */
  allowance: VoiceAllowance | null;
  onRefresh(): Promise<void> | void;
  /** opens the payment page for one more hour; false when it couldn't */
  onBuy(): Promise<boolean>;
  onSignIn(): void;
}

/** Spoken replies: the minutes left, how they were used, and an hour to add; signed out, how to sign in. */
export function SpeechSettings({ kit, allowance, onRefresh, onBuy, onSignIn }: SpeechProps) {
  const lang = useLang();
  const { SettingsGroup, SettingRow, Button } = kit;
  const [buying, setBuying] = useState(false);
  const [opened, setOpened] = useState(false);
  const a = allowance?.allowance;
  const n = (seconds: number): string => `⁨${speechMinutes(seconds)}⁩`;
  const used = (key: string, part: { seconds: number; usedSeconds: number }): ReactNode =>
    (part.seconds > 0 ? <span className="block">{t(key, { used: n(part.usedSeconds), total: n(part.seconds) })}</span> : null);
  const buy = async () => {
    setBuying(true);
    try { setOpened(await onBuy()); } finally { setBuying(false); }
  };

  let body: ReactNode;
  if (allowance && !allowance.signedIn) {
    body = (
      <SettingRow title={<>{t('labib.speech.title')}</>} description={t('labib.speech.signIn')}>
        <Button size="sm" variant="secondary" onClick={onSignIn}>{t('labib.speech.signIn.go')}</Button>
      </SettingRow>
    );
  } else if (!a) {
    // asked for and not here: the server can't be reached, or speech isn't set up there
    body = (
      <SettingRow title={<>{t('labib.speech.title')}</>} description={allowance ? t(`labib.speech.why.${allowance.why ?? 'failed'}`) : '…'}>
        {allowance ? <Button size="sm" variant="ghost" onClick={() => void onRefresh()}>{t('labib.speech.refresh')}</Button> : null}
      </SettingRow>
    );
  } else {
    const ended = a.remainingSeconds <= 0;
    body = (
      <>
        <SettingRow
          title={<>{t('labib.speech.left', { n: n(a.remainingSeconds) })}</>}
          description={<>
            {!a.available ? <span className="block">{t('labib.speech.why.off')}</span> : ended ? <span role="status" className="block text-fg-2">{t('labib.speech.ended')}</span> : null}
            {a.plan ? used('labib.speech.plan', a.plan) : null}
            {used('labib.speech.free', a.free)}
            {used('labib.speech.bought', a.bought)}
            {opened ? <span role="status" className="mt-1 block">{t('labib.speech.buy.opened')}</span> : null}
          </>}
        >
          <Button size="sm" variant="ghost" onClick={() => void onRefresh()}>{t('labib.speech.refresh')}</Button>
          <Button size="sm" variant={ended ? 'primary' : 'secondary'} disabled={buying} onClick={() => void buy()}>
            {t('labib.speech.buy', { price: `⁨${speechPrice(lang, a.extraHour)}⁩` })}
          </Button>
        </SettingRow>
      </>
    );
  }
  return <SettingsGroup title={SPOKEN_REPLIES_TITLE} description={t('labib.speech.about')}>{body}</SettingsGroup>;
}
