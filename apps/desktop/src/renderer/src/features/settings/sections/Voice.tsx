// Settings › Voice. LABIB: hearing runs here with the one model people get (never named, never picked), and Labib's
// server speaks the replies. AppuBot's lists of models and voices are gone (docs/FEEDBACK.md, item 10b).
import { useEffect, useState } from 'react';
import { DEFAULT_VOICE_STT_MODEL, voiceModelInfo, type Settings, type VoiceModelId } from '@appubot/protocol';
import { LIVE_LANGUAGES, dictationReady, hearsLive, packBytes, prepareDictation } from '@labib/dictation';
import { HearingSettings, SpeechSettings, type LiveHearing, type SpeechSettingsKit } from '@labib/ui/SpeechSettings';
import { Badge, Button, Select, Switch } from '../../../components/ui';
import { call } from '../../../lib/actions';
import { rpc } from '../../../lib/gateway';
import { t as say, useLocale } from '../../../lib/i18n';
import { native } from '../../../lib/native';
import { setState, ui, useStore } from '../../../lib/store';
import { heardLanguage } from '../../voice/models';
import { TELEGRAM_VOICE_TITLE } from '../nav';
import { here, st, titleWords } from '../settingsWords';
import { SectionLoading, SettingRow, SettingsGroup, updateSettings } from './shared';

const LABIB_SPEECH_KIT: SpeechSettingsKit = { SettingsGroup, SettingRow, Button, Select, Badge };

/** LABIB: live dictation's model for the language spoken: whether it is on this device, and its download. */
function useLiveHearing(voice: Settings['voice'] | undefined): LiveHearing | undefined {
  const ui = useLocale();
  const spoken = heardLanguage(voice, ui);
  const runs = LIVE_LANGUAGES.some(hearsLive);
  // the row stays for someone who speaks another language, about the language it would hear: Labib's own
  const language = hearsLive(spoken) ? spoken : hearsLive(ui) ? ui : 'en';
  const [at, setAt] = useState<{ language: string; state: LiveHearing['state']; progress?: number }>({ language, state: 'looking' });
  useEffect(() => {
    if (!runs) return undefined;
    let on = true;
    void dictationReady(language).then((ready) => { if (on) setAt({ language, state: ready ? 'ready' : 'missing' }); });
    return () => { on = false; };
  }, [language, runs]);
  if (!runs) return undefined;
  const now = at.language === language ? at : { state: 'looking' as const };
  // a download that ends after another language was picked says nothing about that one
  const say = (next: Omit<typeof at, 'language'>) => setAt((cur) => (cur.language === language ? { language, ...next } : cur));
  return {
    ...now, bytes: packBytes(language), languages: LIVE_LANGUAGES,
    onDownload: () => {
      say({ state: 'downloading', progress: 0 });
      void prepareDictation(language, (progress) => say({ state: 'downloading', progress })).then(() => say({ state: 'ready' }), () => say({ state: 'failed' }));
    },
  };
}

/**
 * Hearing: ready or one download away, and the language you speak. Replies are spoken within the account's minutes
 * (`voice.allowance`: what is left, an hour to add, or how to sign in).
 */
export function VoiceSection() {
  const settings = useStore((s) => s.settings);
  const status = useStore((s) => s.voice);
  const allowance = useStore((s) => s.voiceAllowance);
  const refresh = async () => {
    // quietly: a computer from before spoken minutes has no such method, and the row says what it has
    const a = await rpc('voice.allowance', { refresh: true }).catch(() => ({ signedIn: true, why: 'failed' as const }));
    setState({ voiceAllowance: a });
  };
  // the models' state may have moved while this window wasn't listening, and the minutes are the server's to say
  useEffect(() => {
    void call('voice.status').then((st) => { if (st) setState({ voice: st }); });
    void refresh();
  }, []);

  const live = useLiveHearing(settings?.voice);

  if (!settings) return <SectionLoading />;
  const v = settings.voice;
  const hearing = status?.supported ? status.models.find((m) => m.id === DEFAULT_VOICE_STT_MODEL) : undefined;
  return (
    <div className="space-y-6">
      <HearingSettings
        kit={LABIB_SPEECH_KIT}
        model={hearing}
        reason={hearing ? undefined : status?.reason ?? (status ? st('voice.cantRun', here()) : st('voice.newer'))}
        language={v.language ?? 'auto'}
        languages={voiceModelInfo(DEFAULT_VOICE_STT_MODEL).languages}
        onLanguage={(language) => updateVoice(v, { language })}
        live={live}
        onDownload={() => { if (hearing) void act('voice.models.download', hearing.id, st('voice.couldNotDownload')); }}
        onCancel={() => { if (hearing) void act('voice.models.cancel', hearing.id, st('voice.couldNotCancel')); }}
      >
        {/* a voice message has to be heard before it can be answered: only where the computer hears */}
        {hearing ? (
          <SettingRow title={TELEGRAM_VOICE_TITLE} description={st('voice.telegramDesc')}>
            <Switch label={titleWords(TELEGRAM_VOICE_TITLE)} checked={v.telegramVoiceReplies} onChange={(telegramVoiceReplies) => updateVoice(v, { telegramVoiceReplies })} />
          </SettingRow>
        ) : null}
      </HearingSettings>
      <SpeechSettings
        kit={LABIB_SPEECH_KIT}
        allowance={allowance}
        onRefresh={refresh}
        onBuy={async () => {
          const res = await call('voice.allowance.buy', {}, { errorTitle: say('labib.speech.buy.failed') });
          if (!res) return false;
          void native().openExternal(res.checkoutUrl);
          return true;
        }}
        onSignIn={() => ui.openSettings('account')}
      />
    </div>
  );
}

function updateVoice(current: Settings['voice'], patch: Partial<Settings['voice']>): void {
  void updateSettings({ voice: { ...current, ...patch } });
}

async function act(method: 'voice.models.download' | 'voice.models.cancel', id: VoiceModelId, errorTitle: string): Promise<void> {
  const status = await call(method, { id }, { errorTitle });
  if (status) setState({ voice: status });
}
