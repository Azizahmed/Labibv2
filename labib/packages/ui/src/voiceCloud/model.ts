/**
 * Cloud voice by API, the window's logic with nothing drawn: the add/edit form of a provider (its fields, its checks,
 * what Save sends), the line a Test leaves, when the one-time privacy line comes first, and the choices of a bot's Voice
 * row. The key is write-only: a form never starts with one, and only a key typed now is sent.
 */
import { getLocale, t } from '@appubot/chat-core';
import {
  CLOUD_VOICE_KINDS, CloudVoiceSettingsSchema, findVoiceModel, voiceModelName,
  type Bot, type CloudVoiceProvider, type MethodParams, type MethodResult, type Settings,
} from '@appubot/protocol';

export type CloudVoiceKind = (typeof CLOUD_VOICE_KINDS)[number];
export type CloudVoiceSettings = NonNullable<Settings['voice']['cloud']>;
export type CloudVoiceInfo = MethodResult<'voice.cloud.voices'>['voices'][number];
export type CloudTestResult = MethodResult<'voice.cloud.test'>;

/** no providers, the privacy line not seen: what `settings.voice.cloud` is until its first change (it is absent till then) */
export const EMPTY_CLOUD: CloudVoiceSettings = CloudVoiceSettingsSchema.parse(undefined);
/** a computer from before cloud voices has no `cloud` at all */
export const cloudOf = (voice: Settings['voice'] | undefined): CloudVoiceSettings => voice?.cloud ?? EMPTY_CLOUD;

/** What each kind's form shows in its empty fields (examples from the provider's docs, never sent as values). */
export const KIND_HINTS: Record<CloudVoiceKind, { sttModel: string; ttsModel: string; voice: string; baseUrl: string; lists: boolean }> = {
  elevenlabs: { sttModel: 'scribe_v1', ttsModel: 'eleven_multilingual_v2', voice: '', baseUrl: 'https://api.elevenlabs.io', lists: true },
  fish: { sttModel: '', ttsModel: 'speech-1.6', voice: '', baseUrl: 'https://api.fish.audio', lists: true },
  // the OpenAI audio API has no list of voices: the voice is typed
  openai: { sttModel: 'whisper-1', ttsModel: 'tts-1', voice: 'alloy', baseUrl: 'https://api.openai.com/v1', lists: false },
  // Google's Gemini Live API: the models the core uses when these are empty (voiceCloud/google.ts), and its prebuilt voices
  google: { sttModel: 'gemini-3.5-transcribe-live', ttsModel: 'gemini-4-live', voice: 'Kore', baseUrl: 'https://generativelanguage.googleapis.com', lists: true },
};

/** Google Live's curated prebuilt voices and the style Google gives each (`labib.voiceCloud.style.*` says it in either language) */
export const GOOGLE_VOICE_STYLES: Readonly<Record<string, string>> = {
  Zephyr: 'Bright', Puck: 'Upbeat', Charon: 'Informative', Kore: 'Firm', Fenrir: 'Excitable', Leda: 'Youthful', Orus: 'Firm',
  Aoede: 'Breezy', Callirrhoe: 'Easy-going', Autonoe: 'Bright', Enceladus: 'Breathy', Iapetus: 'Clear', Umbriel: 'Easy-going',
  Algieba: 'Smooth', Despina: 'Smooth', Erinome: 'Clear', Algenib: 'Gravelly', Rasalgethi: 'Informative', Laomedeia: 'Upbeat',
  Achernar: 'Soft', Alnilam: 'Firm', Schedar: 'Even', Gacrux: 'Mature', Pulcherrima: 'Forward', Achird: 'Friendly',
  Zubenelgenubi: 'Casual', Vindemiatrix: 'Gentle', Sadachbia: 'Lively', Sadaltager: 'Knowledgeable', Sulafat: 'Warm',
};

/** A voice as a list shows it: a Google voice with its style in the interface's language ("Kore · حازم"), else its name. */
export function voiceLabel(kind: CloudVoiceKind, v: { id: string; name: string }, tr: (key: string, params?: Record<string, string>) => string): string {
  const style = kind === 'google' ? GOOGLE_VOICE_STYLES[v.id] : undefined;
  return style ? tr('labib.voiceCloud.voiceStyle', { voice: v.name, style: tr(`labib.voiceCloud.style.${style}`) }) : v.name;
}

/**
 * A voice heard before it is picked: its own preview file when the provider's list has one (ElevenLabs, Fish Audio),
 * else a short phrase the provider reads in it (`voice.cloud.preview`: Google Live's voices have no file). Answers
 * whether something played.
 */
export async function previewVoice(o: {
  id: string; voice: string; list: CloudVoiceInfo[] | undefined;
  preview: (p: MethodParams<'voice.cloud.preview'>) => Promise<MethodResult<'voice.cloud.preview'> | undefined>;
  play: (src: string) => Promise<void>;
}): Promise<boolean> {
  let src = o.voice ? o.list?.find((v) => v.id === o.voice)?.preview : undefined;
  if (!src) {
    const r = await o.preview({ id: o.id, ...(o.voice ? { voice: o.voice } : {}) });
    if (r) src = `data:${r.mimeType};base64,${r.audio}`;
  }
  if (!src) return false;
  await o.play(src);
  return true;
}

/** Whether a voice can be heard before it is picked: the provider is saved (with its key, where it needs one). */
export const canListen = (f: Pick<ProviderForm, 'isNew' | 'hasKey' | 'kind'>): boolean => !f.isNew && (f.hasKey || f.kind === 'openai');

export const NAME_MAX = 60;
export const KEY_MAX = 500;
export const MODEL_MAX = 120;
export const VOICE_MAX = 200;

/** The add/edit form. `key` is only what was typed now: an edit starts with it empty. */
export interface ProviderForm {
  id: string;
  kind: CloudVoiceKind;
  name: string;
  baseUrl: string;
  sttModel: string;
  ttsModel: string;
  voice: string;
  key: string;
  /** a key is already in the Vault (an edit of a provider that has one) */
  hasKey: boolean;
  /** a provider not saved yet */
  isNew: boolean;
}

export type FormField = 'name' | 'baseUrl' | 'key' | 'sttModel' | 'ttsModel' | 'voice';
/** a field's problem as a string key of `strings.ts` */
export type FormErrors = Partial<Record<FormField, string>>;

/** A fresh id for a new provider: its kind and a short random tail, never one already in the list. */
export function newProviderId(kind: CloudVoiceKind, taken: readonly string[], random: () => number = Math.random): string {
  for (;;) {
    const id = `${kind}-${Math.floor(random() * 36 ** 6).toString(36).padStart(6, '0')}`;
    if (!taken.includes(id)) return id;
  }
}

export function kindName(kind: CloudVoiceKind, tr: (key: string) => string): string {
  return tr(`labib.voiceCloud.kind.${kind}`);
}

/** A new provider's form: its kind's name as the name (the person can change it). */
export function emptyForm(kind: CloudVoiceKind, taken: readonly string[], tr: (key: string) => string): ProviderForm {
  return { id: newProviderId(kind, taken), kind, name: kindName(kind, tr), baseUrl: '', sttModel: '', ttsModel: '', voice: '', key: '', hasKey: false, isNew: true };
}

/** A saved provider's form. The key is never read back: the field starts empty, and says one is saved. */
export function formFromProvider(p: CloudVoiceProvider): ProviderForm {
  return {
    id: p.id, kind: p.kind, name: p.name, baseUrl: p.baseUrl ?? '', sttModel: p.sttModel ?? '', ttsModel: p.ttsModel ?? '', voice: p.voice ?? '',
    key: '', hasKey: p.hasKey, isNew: false,
  };
}

/** Another kind picked in a new provider's form: a name that was the old kind's follows, the rest stays. */
export function switchKind(f: ProviderForm, kind: CloudVoiceKind, tr: (key: string) => string): ProviderForm {
  const name = f.name.trim() === '' || f.name === kindName(f.kind, tr) ? kindName(kind, tr) : f.name;
  return { ...f, kind, name };
}

function isWebAddress(s: string): boolean {
  try {
    const u = new URL(s);
    return (u.protocol === 'https:' || u.protocol === 'http:') && !!u.hostname;
  } catch {
    return false;
  }
}

/**
 * What stops Save. An OpenAI-compatible provider needs its address; the others may override theirs. A provider of
 * ElevenLabs or Fish Audio needs a key (typed now, or one already saved); a server of your own may need none.
 */
export function validateForm(f: ProviderForm): FormErrors {
  const e: FormErrors = {};
  const name = f.name.trim();
  if (!name) e.name = 'labib.voiceCloud.err.name';
  else if (name.length > NAME_MAX) e.name = 'labib.voiceCloud.err.nameLong';
  const baseUrl = f.baseUrl.trim();
  if (!baseUrl) { if (f.kind === 'openai') e.baseUrl = 'labib.voiceCloud.err.baseUrl'; }
  else if (!isWebAddress(baseUrl)) e.baseUrl = 'labib.voiceCloud.err.baseUrlBad';
  const key = f.key.trim();
  if (!key) { if (f.kind !== 'openai' && !f.hasKey) e.key = 'labib.voiceCloud.err.key'; }
  else if (key.length > KEY_MAX) e.key = 'labib.voiceCloud.err.keyLong';
  else if (/\s/.test(key)) e.key = 'labib.voiceCloud.err.keySpaces';
  if (f.sttModel.trim().length > MODEL_MAX) e.sttModel = 'labib.voiceCloud.err.long';
  if (f.ttsModel.trim().length > MODEL_MAX) e.ttsModel = 'labib.voiceCloud.err.long';
  if (f.voice.trim().length > VOICE_MAX) e.voice = 'labib.voiceCloud.err.long';
  return e;
}

export const formOk = (f: ProviderForm): boolean => Object.keys(validateForm(f)).length === 0;

/** `voice.cloud.save`'s params: the fields trimmed, empty ones left out, and the key only when one was typed now. */
export function saveParams(f: ProviderForm): MethodParams<'voice.cloud.save'> {
  const opt = (v: string) => (v.trim() ? v.trim() : undefined);
  const provider: MethodParams<'voice.cloud.save'>['provider'] = { id: f.id, kind: f.kind, name: f.name.trim() };
  const baseUrl = opt(f.baseUrl);
  const sttModel = opt(f.sttModel);
  const ttsModel = opt(f.ttsModel);
  const voice = opt(f.voice);
  if (baseUrl) provider.baseUrl = baseUrl;
  if (sttModel) provider.sttModel = sttModel;
  if (ttsModel) provider.ttsModel = ttsModel;
  if (voice) provider.voice = voice;
  const key = f.key.trim();
  return key ? { provider, key } : { provider };
}

/** The key field's placeholder: a saved key is said, never shown. */
export const keyPlaceholder = (f: ProviderForm): string => (f.hasKey ? 'labib.voiceCloud.keyReplace' : 'labib.voiceCloud.keyNew');

/** The line under a provider after Test: what works, or why it didn't. */
export function testLine(r: CloudTestResult): { key: string; params?: Record<string, string>; ok: boolean } {
  // why it failed, in the window's language, then the provider's own words
  if (!r.ok && r.why && r.error) return { key: 'labib.voiceCloud.test.failWhy', params: { why: t(`labib.voiceCloud.why.${r.why}`), error: r.error }, ok: false };
  if (!r.ok) return r.error ? { key: 'labib.voiceCloud.test.fail', params: { error: r.error }, ok: false } : { key: 'labib.voiceCloud.test.failBare', ok: false };
  if (r.stt && r.tts) return { key: 'labib.voiceCloud.test.both', ok: true };
  if (r.stt && r.tts === false) return { key: 'labib.voiceCloud.test.stt', ok: true };
  if (r.tts && r.stt === false) return { key: 'labib.voiceCloud.test.tts', ok: true };
  return { key: 'labib.voiceCloud.test.ok', ok: true };
}

/**
 * The privacy line comes once, before the first provider is used for hearing or speaking: picking a provider while it
 * hasn't been seen asks first; going back to this computer never does.
 */
export function needsNotice(cloud: CloudVoiceSettings, pick: string | null): boolean {
  return pick !== null && !cloud.noticeSeen;
}

/** `voice.cloud.use`'s params for one direction: a provider id, or null for this computer's own model. */
export function useParams(cloud: CloudVoiceSettings, dir: 'stt' | 'tts', pick: string | null): MethodParams<'voice.cloud.use'> {
  return needsNotice(cloud, pick) ? { [dir]: pick, noticeSeen: true } : { [dir]: pick };
}

/** The choices of "Hearing uses" / "Speaking uses": this computer, then every provider. */
export function directionChoices(cloud: CloudVoiceSettings): { value: string; label: string | null }[] {
  return [{ value: '', label: null }, ...cloud.providers.map((p) => ({ value: p.id, label: p.name }))];
}

/* ---------- a bot's Voice row ---------- */

/** `<select>` values: '' as in Settings, `local:<voice>` one of this computer's model's voices, `cloud:<provider>:<voice>`. */
export function botVoiceValue(v: Bot['voice'] | undefined): string {
  if (!v || !v.voice) return '';
  return v.provider ? `cloud:${v.provider}:${v.voice}` : `local:${v.voice}`;
}

/** What `bots.update` saves for a picked value. "As in Settings" is `null`, which takes the bot's own voice off. */
export function botVoiceFromValue(value: string): NonNullable<Bot['voice']> | null {
  if (value.startsWith('local:')) return { voice: value.slice('local:'.length) };
  if (value.startsWith('cloud:')) {
    const rest = value.slice('cloud:'.length);
    const at = rest.indexOf(':');
    if (at > 0) return { provider: rest.slice(0, at), voice: rest.slice(at + 1) };
  }
  return null;
}

/** `labib.set.<key>` in Arabic (words/settings.ts), or the English as it came where Labib has none */
function setWord(key: string, english: string, lang: string): string {
  if (lang !== 'ar') return english;
  const said = t(`labib.set.${key}`);
  return said === `labib.set.${key}` ? english : said;
}

/**
 * One of this computer's reading voices in a picker, in the window's language: "Female 1", "Heart (American, female)";
 * in Arabic «أنثى 1», «Heart (أمريكية، أنثى)». Settings › Voice and a bot's Voice row both say it so.
 */
export function speechVoiceWords(v: { name: string; about?: string }, lang: string = getLocale()): string {
  const who = /^(Female|Male) (\d+)$/.exec(v.name);
  const name = lang !== 'ar' ? v.name : who ? t(`labib.set.voice.who.${who[1]}`, { n: who[2]! }) : setWord(`voice.who.${v.name}`, v.name, lang);
  const about = v.about ? setWord(`voice.accent.${v.about}`, v.about, lang) : '';
  return about ? `${name} (${about})` : name;
}

export interface BotVoiceGroup {
  label: string;
  options: { value: string; label: string }[];
}

/**
 * The Voice row's groups: this computer's reading model's voices, then each provider's (its list, or for one without a
 * list the voice it was set up with). A saved voice found nowhere stays at the end, marked, so a pick is never lost silently.
 */
export function botVoiceGroups(o: {
  voice: Settings['voice'];
  bot: Bot['voice'] | undefined;
  lists: Record<string, CloudVoiceInfo[] | undefined>;
  tr: (key: string, params?: Record<string, string>) => string;
  /** the window's language: this computer's model and its voices are named in it */
  lang?: string;
}): BotVoiceGroup[] {
  const model = findVoiceModel(o.voice.ttsModel);
  const lang = o.lang ?? getLocale();
  const groups: BotVoiceGroup[] = [];
  if (model?.voices?.length) {
    groups.push({
      label: o.tr('labib.voiceCloud.bot.local', { model: voiceModelName(model, lang) }),
      options: model.voices.map((v) => ({ value: `local:${v.id}`, label: speechVoiceWords(v, lang) })),
    });
  }
  for (const p of cloudOf(o.voice).providers) {
    const list = o.lists[p.id];
    const options = list?.length
      ? list.map((v) => ({ value: `cloud:${p.id}:${v.id}`, label: voiceLabel(p.kind, v, o.tr) }))
      : p.voice ? [{ value: `cloud:${p.id}:${p.voice}`, label: p.voice }] : [];
    // its list still loading: the bot's own pick from it is shown by its id meanwhile
    if (list === undefined && o.bot?.provider === p.id && o.bot.voice && !options.some((x) => x.value === botVoiceValue(o.bot))) {
      options.push({ value: botVoiceValue(o.bot), label: o.bot.voice });
    }
    if (options.length) groups.push({ label: p.name, options });
  }
  const current = botVoiceValue(o.bot);
  if (current && !groups.some((g) => g.options.some((x) => x.value === current))) {
    groups.push({ label: '', options: [{ value: current, label: o.tr('labib.voiceCloud.bot.gone', { voice: o.bot!.voice }) }] });
  }
  return groups;
}

/* ---------- the fallback's line ---------- */

/** how long the same fallback line stays quiet after it was shown (a call reads a reply in many parts) */
export const NOTICE_QUIET_MS = 60_000;

/**
 * Whether a `notice` from `voice.speak` / `voice.transcribe` (the provider failed, this computer's model did the work;
 * one line in the computer's language) is shown now: once, then not again for `NOTICE_QUIET_MS` while it is the same line.
 */
export function createNoticeGate(quietMs = NOTICE_QUIET_MS): (notice: string | undefined, now?: number) => boolean {
  const shown = new Map<string, number>();
  return (notice, now = Date.now()) => {
    const line = notice?.trim();
    if (!line) return false;
    const at = shown.get(line);
    if (at !== undefined && now - at < quietMs) return false;
    shown.set(line, now);
    return true;
  };
}

const gate = createNoticeGate();

/**
 * Shows the fallback's line the way the window shows a voice note (an `info` toast; the app hands in its `pushToast`).
 * Call it with every result: no notice, or the same one again within a minute, shows nothing.
 */
export function voiceNotice(notice: string | undefined, push: (t: { title: string; level: 'info' }) => void): void {
  if (gate(notice)) push({ title: notice!.trim(), level: 'info' });
}
