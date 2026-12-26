// Settings › Voice, for people: the model that hears you (picked from "All speech models", which downloads it), the
// language it expects where it takes one, the model that reads replies and its voice (with a sample), Telegram voice
// replies, and a folded Storage list of what's downloaded.
import { heading } from '@labib/ui/kashida'; // LABIB: titles in the display face, with their مدة
import { useEffect, useId, useState } from 'react';
import {
  ASR_LEADERBOARD, findVoiceModel, voiceFor,
  type Settings, type VoiceModelId, type VoiceModelStatus,
} from '@appubot/protocol';
// LABIB: chat-core's English about the models said by settingsWords (العربية 6)
import { getLocale, languageChoices, pickVoiceModel, pickedModel, shownLanguage, voiceModelRows, voiceModelSize, type VoiceKind, type VoiceModelRow } from '@appubot/chat-core';
import { Badge, Button, Icon, Select, Spinner, Switch, cn } from '../../../components/ui';
import { ChevronLeft, ChevronRight, Download, Play, Square } from '../../../components/ui/icons';
import { call } from '../../../lib/actions';
import { native } from '../../../lib/native';
import { dateWords, here, keep, rich, st, stn, storedWords, titleWords, voiceAboutWords, voiceFactsWords, voiceNameWords, voiceOptionWords, voiceTagWords } from '../settingsWords'; // LABIB: in the interface's language
import { pushToast, selectSelectedBot, setState, useStore } from '../../../lib/store';
import { percent } from '../../voice/models';
import { readingLanguage, speaker, useReading } from '../../voice/speech';
import { ALL_SPEECH_MODELS_TITLE, ALL_VOICE_MODELS_TITLE, SPEECH_MODEL_TITLE, SPEECH_VOICE_TITLE, TELEGRAM_VOICE_TITLE, VOICE_MODEL_TITLE, VOICE_STORAGE_TITLE, WHICH_LANGUAGE_TITLE } from '../nav';
import { storedModels } from '../voiceChoices'; // LABIB: each one named by settingsWords' storedWords
import {
  SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SectionLoading, SettingRow, SettingsCard, SettingsEmptyState,
  SettingsGroup, updateSettings,
} from './shared';
// LABIB: Settings › Voice › Cloud voices (labib/packages/ui voiceCloud), drawn with these same settings parts
import { CloudVoicesSettings, cloudOf, type CloudVoicesBridge, type CloudVoicesKit } from '@labib/ui/voiceCloud';
import { Input } from '../../../components/ui';
import { confirm } from '../../../lib/actions';
import { t as say } from '../../../lib/i18n'; // LABIB: in the interface's language
// LABIB: Settings › Voice as people get it: one hearing model nobody picks, replies spoken by Labib's server (items 76, 77)
import { VOICE_OFFER, findVoiceModel as offeredModel } from '@appubot/protocol';
import { HearingSettings, SpeechSettings, type SpeechSettingsKit } from '@labib/ui/SpeechSettings';
import { ui } from '../../../lib/store';
import { rpc } from '../../../lib/gateway';

const LABIB_SPEECH_KIT: SpeechSettingsKit = { SettingsGroup, SettingRow, Button, Select, Badge };

/**
 * LABIB: Settings › Voice. Hearing runs here with the one model people get (`VOICE_OFFER`; never named, never picked:
 * ready or one download away, and the language you speak); replies are spoken by Labib's server within the account's
 * minutes (`voice.allowance`: what is left, an hour to add, or how to sign in). The models, voices, providers and
 * Storage list from before stay below as `VoiceSectionBefore` until they are deleted; nobody is shown them.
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

  if (!settings) return <SectionLoading />;
  const v = settings.voice;
  const hearingId = VOICE_OFFER.stt[0];
  const hearing = status?.supported ? status.models.find((m) => m.id === hearingId) : undefined;
  return (
    <div className="space-y-6">
      <HearingSettings
        kit={LABIB_SPEECH_KIT}
        model={hearing}
        reason={hearing ? undefined : status?.reason ?? (status ? st('voice.cantRun', here()) : st('voice.newer'))}
        language={v.language ?? 'auto'}
        languages={(hearingId ? offeredModel(hearingId)?.languages : undefined) ?? []}
        onLanguage={(language) => updateVoice(v, { language })}
        onDownload={() => { if (hearing) void download(hearing.id); }}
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

// LABIB: what the cloud voices' section draws with, and how it reaches the computer
const LABIB_CLOUD_KIT: CloudVoicesKit = { SettingsGroup, SettingRow, Button, Input, Select, Badge, row: SETTINGS_ROW, rowTitle: SETTINGS_ROW_TITLE, rowDescription: SETTINGS_ROW_DESCRIPTION };
const LABIB_CLOUD_BRIDGE: CloudVoicesBridge = { call, confirm };

type VoiceSettings = Settings['voice'];

const PREVIEW = 'preview';

function updateVoice(current: VoiceSettings, patch: Partial<VoiceSettings>): void {
  void updateSettings({ voice: { ...current, ...patch } });
}

async function act(method: 'voice.models.download' | 'voice.models.cancel' | 'voice.models.remove', id: VoiceModelId, errorTitle: string): Promise<void> {
  const st = await call(method, { id }, { errorTitle });
  if (st) setState({ voice: st });
}

const download = (id: VoiceModelId) => act('voice.models.download', id, st('voice.couldNotDownload')); // LABIB: in the interface's language

// LABIB: a language named in the interface's language
function languageName(code: string): string {
  try { return new Intl.DisplayNames([getLocale() === 'ar' ? 'ar' : navigator.language || 'en'], { type: 'language' }).of(code) ?? code; } catch { return code; }
}

/** a model's download under its row: progress + Cancel, the error + Retry, or what it still needs */
function DownloadLine({ m, missing }: { m: VoiceModelStatus | undefined; missing?: string }) {
  if (!m || m.phase === 'ready') return null;
  const line = 'mt-1.5 flex items-center gap-2 text-note';
  if (m.phase === 'downloading') {
    const p = m.progress ?? 0;
    return (
      <span className={line}>
        {/* LABIB: in the interface's language */}
        <span className="shrink-0 text-muted tabular-nums">{st('voice.downloading', { percent: keep(percent(p)) })}</span>
        <span className="h-1 w-full max-w-40 overflow-hidden rounded-full bg-surface-3" role="progressbar" aria-label={st('voice.download')} aria-valuenow={Math.round(p * 100)} aria-valuemin={0} aria-valuemax={100}>
          <span className="block h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: percent(p) }} />
        </span>
        <button type="button" className="shrink-0 text-muted underline-offset-2 hover:text-fg hover:underline" onClick={() => void act('voice.models.cancel', m.id, st('voice.couldNotCancel'))}>{say('common.cancel') /* LABIB: in the interface's language */}</button>
      </span>
    );
  }
  if (m.phase === 'error') {
    return (
      <span className={line}>
        {/* LABIB: in the interface's language */}
        <span className="min-w-0 text-danger">{m.message ?? st('voice.failed')}</span>
        <button type="button" className="shrink-0 font-medium text-fg underline-offset-2 hover:underline" onClick={() => void download(m.id)}>{st('voice.retry')}</button>
      </span>
    );
  }
  if (!missing) return null;
  return (
    <span className={line}>
      {/* LABIB: in the interface's language, the size kept whole */}
      <span className="text-muted">{missing} · {keep(voiceModelSize(m.bytes))}</span>
      <button type="button" className="shrink-0 font-medium text-fg underline-offset-2 hover:underline" onClick={() => void download(m.id)}>{st('voice.downloadNow')}</button>
    </span>
  );
}

/** Plays a sample sentence in the chosen voice. */
function ListenButton({ botName }: { botName: string }) {
  const playing = useReading((r) => r.owner === PREVIEW);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    const off = speaker.on({
      start: (o) => { if (o === PREVIEW) setLoading(false); },
      idle: (o) => { if (o === PREVIEW) setLoading(false); },
      error: (o, message) => { if (o === PREVIEW) pushToast({ title: st('voice.cantPlay'), body: message, level: 'error' }); }, // LABIB: in the interface's language
    });
    return () => { off(); speaker.stop(PREVIEW); };
  }, []);
  if (playing || loading) {
    return (
      <Button size="sm" variant="ghost" icon={playing ? Square : undefined} onClick={() => { speaker.stop(PREVIEW); setLoading(false); }}>
        {loading ? <Spinner size={12} /> : null}{st('voice.stop') /* LABIB: in the interface's language */}
      </Button>
    );
  }
  return (
    <Button
      size="sm" variant="ghost" icon={Play}
      onClick={() => {
        const line = st('voice.sample', { name: botName }); // LABIB: in the interface's language, read in it
        speaker.stop(PREVIEW);
        setLoading(true);
        speaker.enqueue(PREVIEW, line, readingLanguage(line));
      }}
    >
      {st('voice.listen') /* LABIB: in the interface's language */}
    </Button>
  );
}

/** Who made the model a row uses and its license (CC BY asks for the credit), linked to its model card. */
function ModelCredit({ id }: { id: VoiceModelId }) {
  const m = findVoiceModel(id);
  if (!m?.credit.by) return null;
  return (
    <span className="block text-note text-muted">
      {st('voice.by', { model: keep(voiceNameWords(m)), by: keep(m.credit.by) })}{m.credit.note ? <> (<bdi>{m.credit.note}</bdi>)</> : ''} ·{' '}{/* LABIB: in the interface's language */}
      <button type="button" className="text-link hover:underline" onClick={() => void native().openExternal(m.credit.url)}>{m.credit.license}</button>
    </span>
  );
}

/** What picking a model does: saved at once, and downloaded when it isn't here yet. */
function pick(kind: VoiceKind, m: VoiceModelStatus, v: VoiceSettings): void {
  updateVoice(v, pickVoiceModel(kind, m.id, v));
  if (m.phase === 'missing' || m.phase === 'error') void download(m.id);
}

/** A row's right side: In use, its download (size), how far it is, or Use for one already here (the picked one too, while another stands in). */
function RowAction({ row, onPick }: { row: VoiceModelRow; onPick: () => void }) {
  const m = row.status;
  // its progress and Cancel are under its facts
  if (m.phase === 'downloading') return <span className="text-ui text-muted tabular-nums">{percent(m.progress ?? 0)}</span>;
  if (row.inUse) {
    // LABIB: in the interface's language
    return <span className="inline-flex items-center gap-1.5 text-ui font-medium text-accent-strong"><span className="size-1.5 rounded-full bg-current" />{st('voice.inUse')}</span>;
  }
  if (m.phase === 'ready') return <Button size="xs" variant="secondary" onClick={(e) => { e.stopPropagation(); onPick(); }}>{st('voice.use')}</Button>;
  return (
    // LABIB: in the interface's language (العربية 6)
    <Button size="xs" variant="secondary" icon={Download} aria-label={st('voice.downloadName', { name: keep(voiceNameWords(row.info)), size: keep(voiceModelSize(m.bytes)) })} onClick={(e) => { e.stopPropagation(); onPick(); }}>
      {voiceModelSize(m.bytes)}
    </Button>
  );
}

/** One model: name and tag, what it's for, its facts, and its download's progress or error under them. */
function ModelRowView({ row, onPick }: { row: VoiceModelRow; onPick: () => void }) {
  const { info, status: m } = row;
  return (
    <div
      role="button"
      tabIndex={0}
      aria-current={row.picked ? 'true' : undefined}
      onClick={onPick}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } }}
      className={cn(SETTINGS_ROW, 'flex cursor-default items-start gap-4 outline-none hover:bg-[color-mix(in_srgb,var(--ab-fg)_3%,transparent)] focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]')}
    >
      <div className="min-w-0 flex-1 space-y-0.5">
        <div className="flex min-h-5 flex-wrap items-center gap-2">
          {/* LABIB: the name, tag, line and facts in the interface's language */}
          <span className={SETTINGS_ROW_TITLE}>{voiceNameWords(info)}</span>
          {info.tag ? <Badge tone={info.tag === 'Recommended' ? 'accent' : 'neutral'}>{voiceTagWords(info.tag)}</Badge> : null}
        </div>
        {/* LABIB: in the interface's language (العربية 6) */}
        {info.about ? <p className={SETTINGS_ROW_DESCRIPTION}>{voiceAboutWords(info)}</p> : null}
        <p className="text-note text-muted tabular-nums">{voiceFactsWords(info, m.bytes)}</p>
        {m.phase === 'downloading' || m.phase === 'error' ? <DownloadLine m={m} /> : null}
      </div>
      <div className="flex min-h-5 shrink-0 items-center">
        <RowAction row={row} onPick={onPick} />
      </div>
    </div>
  );
}

/** "All speech models" / "All voices": every model of a kind, the ones that don't speak English folded at the end. */
function ModelList({ kind, models, v, onBack }: { kind: VoiceKind; models: VoiceModelStatus[]; v: VoiceSettings; onBack: () => void }) {
  const [more, setMore] = useState(false);
  const moreId = useId();
  const { rows, others } = voiceModelRows(kind, models, v);
  const title = kind === 'stt' ? ALL_SPEECH_MODELS_TITLE : ALL_VOICE_MODELS_TITLE;
  const view = (r: VoiceModelRow) => <ModelRowView key={r.info.id} row={r} onPick={() => pick(kind, r.status, v)} />;
  return (
    <div className="space-y-4">
      {/* LABIB: in the interface's language; the back arrow points the way back (Icon turns it over in RTL) */}
      <div className="-ms-2 flex items-center gap-1">
        <Button size="icon-sm" variant="ghost" icon={ChevronLeft} aria-label={st('voice.back')} onClick={onBack} />
        <h2 className="settings-section-title" {...heading(titleWords(title))} />
      </div>
      <SettingsCard>
        {rows.map(view)}
        {others.length ? (
          <>
            <button
              type="button"
              aria-expanded={more}
              aria-controls={moreId}
              onClick={() => setMore((o) => !o)}
              className={cn(SETTINGS_ROW, 'flex w-full items-center gap-2 text-start text-copy text-fg-2 outline-none hover:bg-[color-mix(in_srgb,var(--ab-fg)_3%,transparent)] focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]')}
            >
              <span className="flex-1">{stn('voice.others', others.length) /* LABIB: in the interface's language, text-start above */}</span>
              {/* LABIB: the chevron turns the logical way in right to left */}
              <Icon icon={ChevronRight} size={14} className={cn('shrink-0 text-muted transition-transform duration-150', more && 'rotate-90 rtl:-rotate-90')} />
            </button>
            {more ? <div id={moreId} className="contents">{others.map(view)}</div> : null}
          </>
        ) : null}
      </SettingsCard>
      {kind === 'stt' ? (
        <p className="text-note leading-normal text-muted">
          {/* LABIB: in the interface's language, the board's name kept as it is */}
          {rich('voice.board', {
            board: <button type="button" className="text-link hover:underline" onClick={() => void native().openExternal(ASR_LEADERBOARD.url)}>Open ASR Leaderboard</button>,
          }, { date: dateWords(new Date(`${ASR_LEADERBOARD.asOf}T12:00:00`), { day: 'numeric', month: 'long', year: 'numeric' }), ...here() })}
        </p>
      ) : null}
    </div>
  );
}

/** What's downloaded, folded: one quiet line each with its size and Remove. */
function Storage({ models }: { models: VoiceModelStatus[] }) {
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const { models: stored, bytes } = storedModels(models);
  if (!stored.length) return null;
  return (
    <SettingsGroup title={VOICE_STORAGE_TITLE} bare>
      <SettingsCard>
        <button
          type="button"
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={() => setOpen((o) => !o)}
          // the focus ring sits inside the button: an outline outside it would be clipped by the card into a stray line
          className={cn(SETTINGS_ROW, 'flex w-full items-center gap-2 text-start outline-none hover:bg-[color-mix(in_srgb,var(--ab-fg)_3%,transparent)] focus-visible:shadow-[inset_0_0_0_2px_var(--ab-ring)]')}
        >
          <span className={cn('flex-1', SETTINGS_ROW_TITLE)}>
            {st('voice.files') /* LABIB: in the interface's language, text-start above */} <span className="font-normal text-muted">· {keep(voiceModelSize(bytes))}</span>
          </span>
          {/* LABIB: the chevron turns the logical way in right to left */}
          <Icon icon={ChevronRight} size={14} className={cn('shrink-0 text-muted transition-transform duration-150', open && 'rotate-90 rtl:-rotate-90')} />
        </button>
        {open ? (
          <div id={bodyId} className="contents">
            {stored.map((m) => (
              <div key={m.id} className="flex items-center gap-2 px-4 py-1.5 text-copy">
                {/* LABIB: in the interface's language */}
                <span className="min-w-0 flex-1 truncate text-fg-2">{storedWords({ ...m, info: findVoiceModel(m.id) })}</span>
                <bdi className="text-note text-muted tabular-nums">{voiceModelSize(m.bytes)}</bdi>
                <Button size="xs" variant="ghost" className="text-muted" onClick={() => void act('voice.models.remove', m.id, st('voice.couldNotRemove'))}>{st('remove')}</Button>
              </div>
            ))}
          </div>
        ) : null}
      </SettingsCard>
    </SettingsGroup>
  );
}

/** LABIB: Settings › Voice as it was (every model, voice and provider to pick from): kept until the older models are deleted */
export function VoiceSectionBefore() {
  const settings = useStore((s) => s.settings);
  const status = useStore((s) => s.voice);
  const botName = useStore((s) => selectSelectedBot(s)?.name ?? s.bots[0]?.name ?? 'Labib');
  const [browsing, setBrowsing] = useState<VoiceKind | null>(null);

  // the models' state may have moved while this window wasn't listening (a download that ended)
  useEffect(() => { void call('voice.status').then((st) => { if (st) setState({ voice: st }); }); }, []);

  if (!settings) return <SectionLoading />;
  // a computer that reads aloud but hears nothing (your AppuBot computer): its voice alone is here
  const speaksOnly = !!status && !status.supported && !!status.speaks;
  if (!status || (!status.supported && !speaksOnly)) {
    return (
      <div className="space-y-6">{/* LABIB: Cloud voices below the empty state: a provider is then this computer's only voice */}
      <SettingsGroup bare>
        <SettingsEmptyState>{status?.reason ?? (status ? st('voice.cantRun', here()) : st('voice.newer')) /* LABIB: in the interface's language */}</SettingsEmptyState>
      </SettingsGroup>
      {/* LABIB: cloud voices: a provider and its key, what hears and what speaks (contract 3) */}
      {status ? <CloudVoicesSettings kit={LABIB_CLOUD_KIT} bridge={LABIB_CLOUD_BRIDGE} cloud={cloudOf(settings.voice)} /> : null}
      </div>
    );
  }
  const v = settings.voice;
  if (browsing) return <ModelList kind={browsing} models={status.models} v={v} onBack={() => setBrowsing(null)} />;

  const byId = new Map(status.models.map((m) => [m.id as string, m]));
  const sttId = pickedModel('stt', v);
  const ttsId = pickedModel('tts', v);
  const hearing = byId.get(sttId);
  const voiceModel = byId.get(ttsId);
  const sttInfo = findVoiceModel(sttId);
  const ttsInfo = findVoiceModel(ttsId);
  const languages = languageChoices(sttId);
  const shown = shownLanguage(v);
  const voices = ttsInfo?.voices ?? [];
  const voice = voiceFor(ttsId, v.voice);
  const picker = (kind: VoiceKind, name: string | undefined, label: string) => (
    // LABIB: in the interface's language
    <Button size="sm" variant="secondary" iconRight={ChevronRight} aria-label={`${titleWords(label)}: ${name ?? ''}`} onClick={() => setBrowsing(kind)}>
      {name ?? st('voice.choose')}
    </Button>
  );

  return (
    <div className="space-y-6">
      <SettingsGroup title="Speech" description={speaksOnly ? st('voice.speaksOnly') : undefined /* LABIB: in the interface's language */}>
        {speaksOnly ? null : <SettingRow
          title={SPEECH_MODEL_TITLE}
          description={<>
            {/* LABIB: in the interface's language */}
            <span className="block">{st('voice.hearYou', here())}</span>
            <DownloadLine m={hearing} missing={st('voice.firstTalk')} />
            <ModelCredit id={sttId as VoiceModelId} />
          </>}
        >
          {picker('stt', sttInfo ? voiceNameWords(sttInfo) : hearing?.name, SPEECH_MODEL_TITLE) /* LABIB: in the interface's language */}
        </SettingRow>}
        {languages.length && !speaksOnly ? (
          // LABIB: in the interface's language
          <SettingRow title={WHICH_LANGUAGE_TITLE} description={languages[0] === 'auto' ? st('voice.autoDesc') : st('voice.needsLang', { model: sttInfo ? keep(voiceNameWords(sttInfo)) : st('voice.thisModel') })}>
            <Select aria-label={titleWords(WHICH_LANGUAGE_TITLE)} fit value={shown} onChange={(e) => updateVoice(v, { language: e.target.value })}>
              {languages.map((code) => ({ code, name: code === 'auto' ? st('voice.auto') : languageName(code) }))
                .sort((a, b) => (a.code === 'auto' ? -1 : b.code === 'auto' ? 1 : a.name.localeCompare(b.name)))
                .map((l) => <option key={l.code} value={l.code}>{l.name}</option>)}
            </Select>
          </SettingRow>
        ) : null}

        <SettingRow
          title={VOICE_MODEL_TITLE}
          description={<>
            {/* LABIB: in the interface's language */}
            <span className="block">{st('voice.readsDesc')}</span>
            <DownloadLine m={voiceModel} missing={st('voice.firstBotTalk')} />
            <ModelCredit id={ttsId as VoiceModelId} />
          </>}
        >
          {picker('tts', ttsInfo ? voiceNameWords(ttsInfo) : voiceModel?.name, VOICE_MODEL_TITLE) /* LABIB: in the interface's language */}
        </SettingRow>
        <SettingRow title={SPEECH_VOICE_TITLE} description={st('voice.soundDesc') /* LABIB: in the interface's language */}>
          {!voiceModel || voiceModel.phase === 'ready' ? (
            <>
              <ListenButton botName={botName} />
              {/* LABIB: each voice in the interface's language ("Female 1": أنثى 1) */}
              <Select aria-label={titleWords(SPEECH_VOICE_TITLE)} fit value={voice} onChange={(e) => updateVoice(v, { voice: e.target.value })}>
                {voices.map((x) => <option key={x.id} value={x.id}>{voiceOptionWords(x)}</option>)}
              </Select>
            </>
          ) : voiceModel.phase === 'missing' ? (
            <Button size="sm" variant="secondary" icon={Download} onClick={() => void download(voiceModel.id)}>
              {st('voice.downloadVoice', { size: keep(voiceModelSize(voiceModel.bytes)) }) /* LABIB: in the interface's language */}
            </Button>
          ) : null}
        </SettingRow>

        {/* a voice message has to be heard before it can be answered: only where the computer hears */}
        {/* LABIB: in the interface's language */}
        {speaksOnly ? null : <SettingRow title={TELEGRAM_VOICE_TITLE} description={st('voice.telegramDesc')}>
          <Switch label={titleWords(TELEGRAM_VOICE_TITLE)} checked={v.telegramVoiceReplies} onChange={(telegramVoiceReplies) => updateVoice(v, { telegramVoiceReplies })} />
        </SettingRow>}
      </SettingsGroup>

      {/* LABIB: cloud voice by API: the providers, which one hears and which one speaks */}
      <CloudVoicesSettings kit={LABIB_CLOUD_KIT} bridge={LABIB_CLOUD_BRIDGE} cloud={cloudOf(v)} />

      <Storage models={status.models} />
    </div>
  );
}
