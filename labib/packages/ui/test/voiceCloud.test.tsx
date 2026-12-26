/**
 * Cloud voice by API in the window: the provider form's checks and what Save sends (the key only when typed now, and
 * never read back into a form), the line a Test leaves, the one-time privacy line, a bot's Voice row's choices; then
 * Settings › Voice › Cloud voices and the bot's Voice row drawn in English and in Arabic with a stand-in for the app's parts.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { BotSchema, SettingsSchema, type Bot, type CloudVoiceProvider, type Settings } from '@appubot/protocol';
import { installTranslations } from '../src/i18n';
import {
  BotVoiceRow, CloudVoicesSettings, EMPTY_CLOUD, createNoticeGate, botVoiceFromValue, botVoiceGroups, botVoiceValue, speechVoiceWords, cloudOf, emptyForm,
  formFromProvider, formOk, keyPlaceholder, needsNotice, newProviderId, saveParams, switchKind, testLine, useParams, validateForm,
  GOOGLE_VOICE_STYLES, KIND_HINTS, canListen, previewVoice, voiceLabel,
  type BotVoiceKit, type CloudVoiceSettings, type CloudVoicesBridge, type CloudVoicesKit, type ProviderForm,
} from '../src/voiceCloud';

const h = createElement;
const tr = (k: string, p?: Record<string, string>) => t(k, p);
/** an obvious fake: never a real key */
const FAKE_KEY = 'sk-test-0000';

const eleven: CloudVoiceProvider = { id: 'eleven-1', kind: 'elevenlabs', name: 'ElevenLabs', sttModel: 'scribe_v1', ttsModel: 'eleven_multilingual_v2', voice: 'v-rachel', hasKey: true };
const studio: CloudVoiceProvider = { id: 'openai-1', kind: 'openai', name: 'Studio server', baseUrl: 'http://192.168.1.20:8000/v1', ttsModel: 'tts-1', voice: 'alloy', hasKey: false };
const cloud = (o: Partial<CloudVoiceSettings> = {}): CloudVoiceSettings => ({ providers: [eleven, studio], noticeSeen: true, ...o });
const form = (o: Partial<ProviderForm> = {}): ProviderForm => ({
  id: 'fish-abc123', kind: 'fish', name: 'Fish Audio', baseUrl: '', sttModel: '', ttsModel: '', voice: '', key: '', hasKey: false, isNew: true, ...o,
});
const voice = (c?: CloudVoiceSettings): Settings['voice'] => {
  const v = SettingsSchema.parse({}).voice;
  return { ...v, ttsModel: 'kokoro-en', voice: 'af_heart', ...(c ? { cloud: c } : {}) };
};

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

describe('the provider form', () => {
  it('needs a name, and an address for an OpenAI-compatible provider only', () => {
    expect(validateForm(form({ name: '  ' })).name).toBe('labib.voiceCloud.err.name');
    expect(validateForm(form({ name: 'x'.repeat(61) })).name).toBe('labib.voiceCloud.err.nameLong');
    expect(validateForm(form({ kind: 'openai', name: 'Mine' })).baseUrl).toBe('labib.voiceCloud.err.baseUrl');
    expect(validateForm(form({ key: FAKE_KEY })).baseUrl).toBeUndefined();
    expect(validateForm(form({ key: FAKE_KEY, baseUrl: 'api.fish.audio' })).baseUrl).toBe('labib.voiceCloud.err.baseUrlBad');
    expect(validateForm(form({ key: FAKE_KEY, baseUrl: 'ftp://x.example' })).baseUrl).toBe('labib.voiceCloud.err.baseUrlBad');
    expect(validateForm(form({ kind: 'openai', name: 'Mine', baseUrl: 'http://localhost:8000/v1' }))).toEqual({});
  });

  it('needs a key for ElevenLabs and Fish Audio unless one is saved, and none for a server of your own', () => {
    expect(validateForm(form()).key).toBe('labib.voiceCloud.err.key');
    expect(validateForm(form({ kind: 'elevenlabs' })).key).toBe('labib.voiceCloud.err.key');
    expect(validateForm(form({ hasKey: true, isNew: false })).key).toBeUndefined();
    expect(validateForm(form({ kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1' })).key).toBeUndefined();
    expect(validateForm(form({ key: 'sk-test 0000' })).key).toBe('labib.voiceCloud.err.keySpaces');
    expect(validateForm(form({ key: 'k'.repeat(501) })).key).toBe('labib.voiceCloud.err.keyLong');
    expect(formOk(form({ key: ` ${FAKE_KEY} ` }))).toBe(true);
  });

  it('holds models and the voice to the protocol’s lengths', () => {
    const e = validateForm(form({ key: FAKE_KEY, sttModel: 'm'.repeat(121), ttsModel: 'm'.repeat(121), voice: 'v'.repeat(201) }));
    expect(e).toEqual({ sttModel: 'labib.voiceCloud.err.long', ttsModel: 'labib.voiceCloud.err.long', voice: 'labib.voiceCloud.err.long' });
  });

  it('sends the key only when one was typed now, trimmed, with empty fields left out', () => {
    expect(saveParams(form({ name: ' My Fish ', key: ` ${FAKE_KEY} `, voice: ' ref-1 ' }))).toEqual({
      provider: { id: 'fish-abc123', kind: 'fish', name: 'My Fish', voice: 'ref-1' }, key: FAKE_KEY,
    });
    const edit = saveParams({ ...formFromProvider(eleven), ttsModel: 'eleven_flash_v2_5' });
    expect(edit).not.toHaveProperty('key');
    expect(edit.provider).toEqual({ id: 'eleven-1', kind: 'elevenlabs', name: 'ElevenLabs', sttModel: 'scribe_v1', ttsModel: 'eleven_flash_v2_5', voice: 'v-rachel' });
    expect(edit.provider).not.toHaveProperty('hasKey');
  });

  it('never starts with a key: a saved one is only said', () => {
    const f = formFromProvider(eleven);
    expect(f.key).toBe('');
    expect(f.hasKey).toBe(true);
    expect(keyPlaceholder(f)).toBe('labib.voiceCloud.keyReplace');
    expect(keyPlaceholder(form())).toBe('labib.voiceCloud.keyNew');
  });

  it('gives a new provider a fresh id of its kind, and its kind’s name until the person names it', () => {
    let n = 0;
    const seq = () => [0.1, 0.1, 0.5][n++]!;
    const first = newProviderId('fish', [], () => 0.1);
    expect(first).toMatch(/^fish-[0-9a-z]{6}$/);
    expect(newProviderId('fish', [first], seq)).not.toBe(first);
    setLocale('en');
    const f = emptyForm('elevenlabs', [], tr);
    expect(f.name).toBe('ElevenLabs');
    expect(switchKind(f, 'openai', tr).name).toBe('OpenAI-compatible');
    expect(switchKind({ ...f, name: 'Work account' }, 'fish', tr).name).toBe('Work account');
  });
});

describe('a test’s line', () => {
  it('says what works, or why not', () => {
    expect(testLine({ ok: true, stt: true, tts: true }).key).toBe('labib.voiceCloud.test.both');
    expect(testLine({ ok: true, stt: true, tts: false }).key).toBe('labib.voiceCloud.test.stt');
    expect(testLine({ ok: true, stt: false, tts: true }).key).toBe('labib.voiceCloud.test.tts');
    expect(testLine({ ok: true }).key).toBe('labib.voiceCloud.test.ok');
    expect(testLine({ ok: false, error: '401' })).toEqual({ key: 'labib.voiceCloud.test.fail', params: { error: '401' }, ok: false });
    expect(testLine({ ok: false }).key).toBe('labib.voiceCloud.test.failBare');
  });
});

describe('the fallback’s line', () => {
  it('shows a provider’s failure once, not for every part of a reply, and again after a quiet minute', () => {
    const show = createNoticeGate(60_000);
    const line = 'ElevenLabs couldn’t read this (the key was refused), so this computer’s voice read it.';
    expect(show(undefined, 0)).toBe(false);
    expect(show('  ', 0)).toBe(false);
    expect(show(line, 1_000)).toBe(true);
    expect(show(line, 2_000)).toBe(false);
    expect(show('Another provider failed.', 3_000)).toBe(true);
    expect(show(line, 62_000)).toBe(true);
  });
});

describe('the privacy line', () => {
  it('comes once, before the first provider is used, and is saved with that pick', () => {
    const fresh = cloud({ noticeSeen: false });
    expect(needsNotice(fresh, 'eleven-1')).toBe(true);
    expect(needsNotice(fresh, null)).toBe(false);
    expect(needsNotice(cloud(), 'eleven-1')).toBe(false);
    expect(useParams(fresh, 'tts', 'eleven-1')).toEqual({ tts: 'eleven-1', noticeSeen: true });
    expect(useParams(cloud(), 'stt', 'eleven-1')).toEqual({ stt: 'eleven-1' });
    expect(useParams(fresh, 'stt', null)).toEqual({ stt: null });
  });
});

describe('a bot’s voice', () => {
  it('round-trips through the row’s values, "As in Settings" as null (the core takes the bot’s voice off)', () => {
    for (const v of [{ voice: 'af_heart' }, { provider: 'eleven-1', voice: 'v-rachel' }, { provider: 'p', voice: 'has:colons' }]) {
      expect(botVoiceFromValue(botVoiceValue(v))).toEqual(v);
    }
    expect(botVoiceValue(undefined)).toBe('');
    expect(botVoiceValue({ voice: '' })).toBe('');
    expect(botVoiceFromValue('')).toBeNull();
  });

  it('offers this computer’s voices, then each provider’s list or its own voice, and keeps a pick that is gone', () => {
    setLocale('en');
    const groups = botVoiceGroups({ voice: voice(cloud()), bot: undefined, lists: { 'eleven-1': [{ id: 'v-rachel', name: 'Rachel' }, { id: 'v-hala', name: 'Hala' }] }, tr });
    expect(groups[0]!.label).toBe('This computer · Kokoro');
    expect(groups[0]!.options.some((o) => o.value === 'local:af_heart')).toBe(true);
    expect(groups[1]).toEqual({ label: 'ElevenLabs', options: [{ value: 'cloud:eleven-1:v-rachel', label: 'Rachel' }, { value: 'cloud:eleven-1:v-hala', label: 'Hala' }] });
    expect(groups[2]).toEqual({ label: 'Studio server', options: [{ value: 'cloud:openai-1:alloy', label: 'alloy' }] });
    const gone = botVoiceGroups({ voice: voice(cloud()), bot: { provider: 'deleted', voice: 'v-old' }, lists: {}, tr });
    expect(gone.at(-1)!.options).toEqual([{ value: 'cloud:deleted:v-old', label: 'v-old (no longer available)' }]);
    // a list still loading: the bot's pick from it shows by its id meanwhile, not as gone
    const loading = botVoiceGroups({ voice: voice(cloud()), bot: { provider: 'eleven-1', voice: 'v-hala' }, lists: {}, tr });
    expect(loading.find((g) => g.label === 'ElevenLabs')!.options).toContainEqual({ value: 'cloud:eleven-1:v-hala', label: 'v-hala' });
  });

  // LABIB: this computer's voices in the window's language, as Settings › Voice says them
  it('names this computer’s model and voices in Arabic in an Arabic window', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const on = (ttsModel: string, v: string): Settings['voice'] => ({ ...voice(), ttsModel: ttsModel as Settings['voice']['ttsModel'], voice: v as Settings['voice']['voice'] });
    const supertonic = botVoiceGroups({ voice: on('supertonic-3', 'F1'), bot: undefined, lists: {}, tr, lang: 'ar' })[0]!;
    expect(supertonic.options.slice(0, 2).map((o) => o.label)).toEqual(['أنثى 1', 'أنثى 2']);
    expect(supertonic.options.find((o) => o.value === 'local:M5')!.label).toBe('ذكر 5');
    const kokoro = botVoiceGroups({ voice: voice(), bot: undefined, lists: {}, tr, lang: 'ar' })[0]!;
    expect(kokoro.options.find((o) => o.value === 'local:af_heart')!.label).toBe('Heart (أمريكية، أنثى)');
    const nabra = botVoiceGroups({ voice: on('nabra-saudi', 'af_msa'), bot: undefined, lists: {}, tr, lang: 'ar' })[0]!;
    expect(nabra.options).toEqual([{ value: 'local:af_msa', label: 'سعودي (سعودية، أنثى)' }]);
    expect(nabra.label).toContain('نبرة سعودي');
    // English as the core names them
    setLocale('en');
    const en = botVoiceGroups({ voice: on('supertonic-3', 'F1'), bot: undefined, lists: {}, tr, lang: 'en' })[0]!;
    expect(en.options[0]!.label).toBe('Female 1');
    expect(speechVoiceWords({ name: 'Heart', about: 'American, female' }, 'en')).toBe('Heart (American, female)');
  });

  it('is read leniently from a saved bot, and a computer from before has no cloud', () => {
    const base = { id: 'b', slug: 'b', name: 'B', emoji: '🙂', color: '#336699', shape: 'circle', providerId: 'claude-code', workspace: '/tmp/b', createdAt: 1, updatedAt: 1 };
    expect(BotSchema.parse({ ...base, voice: { provider: 'eleven-1', voice: 'v-rachel' } }).voice).toEqual({ provider: 'eleven-1', voice: 'v-rachel' });
    expect(BotSchema.parse({ ...base, voice: 42 }).voice).toBeUndefined();
    expect(cloudOf(undefined)).toEqual(EMPTY_CLOUD);
    // absent until the first voice.cloud.* change: read as no providers, the privacy line not seen
    expect(SettingsSchema.parse({ voice: {} }).voice.cloud).toBeUndefined();
    expect(cloudOf(SettingsSchema.parse({ voice: {} }).voice)).toEqual({ providers: [], noticeSeen: false });
    expect(BotSchema.parse({ ...base, voice: { voice: '' } }).voice).toBeUndefined();
  });
});

/* ---------- drawn ---------- */

const kit: CloudVoicesKit = {
  SettingsGroup: ({ title, description, children }: { title?: string; description?: ReactNode; children: ReactNode }) => h('section', null, h('h2', null, title), h('p', null, description), children),
  SettingRow: ({ title, description, children }: { title: ReactNode; description?: ReactNode; children?: ReactNode }) => h('div', { className: 'setting' }, h('h3', null, title), h('p', null, description), children),
  Button: ({ children, loading: _l, icon: _i, variant: _v, size: _s, ...rest }: Record<string, unknown>) => h('button', rest, children as ReactNode),
  Input: (p: Record<string, unknown>) => h('input', p),
  Select: ({ fit: _f, children, ...rest }: Record<string, unknown>) => h('select', rest, children as ReactNode),
  Badge: ({ children }: { children: ReactNode }) => h('em', null, children),
  row: 'row', rowTitle: 'title', rowDescription: 'desc',
};
const bridge: CloudVoicesBridge = { call: async () => { throw new Error('not called while rendering'); }, confirm: () => undefined };
const render = (c: CloudVoiceSettings, initial?: Parameters<typeof CloudVoicesSettings>[0]['initial']) =>
  renderToStaticMarkup(h(CloudVoicesSettings, { kit, bridge, cloud: c, ...(initial ? { initial } : {}) }));
const arabic = async () => { setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); };

describe('Settings › Voice › Cloud voices', () => {
  it('starts empty with a way to add one, and no choice of direction yet', () => {
    setLocale('en');
    const out = render(EMPTY_CLOUD);
    expect(out).toContain('Cloud voices');
    expect(out).toContain('No provider yet.');
    expect(out).toContain('Add a provider');
    expect(out).not.toContain('Hearing uses');
  });

  it('lists the providers with their key said, not shown, and which hears and which speaks', () => {
    setLocale('en');
    const out = render(cloud({ tts: 'eleven-1' }), { tests: { 'eleven-1': { key: 'labib.voiceCloud.test.both', ok: true }, 'openai-1': { key: 'labib.voiceCloud.test.fail', params: { error: 'The provider answered 401.' }, ok: false } } });
    expect(out).toContain('ElevenLabs');
    expect(out).toContain('Key saved ✓');
    expect(out).toContain('No key');
    expect(out).toContain('Speaks');
    expect(out).toContain('It works: it hears and it speaks.');
    expect(out).toContain('It didn’t work: The provider answered 401.');
    expect(out).toContain('Hearing uses');
    expect(out).toContain('Speaking uses');
    expect(out).toContain('This computer');
    expect(out).toContain('this computer’s own model takes over by itself');
    expect(out).toContain('<span class="desc text-note"><bdi dir="ltr" class="font-mono">http://192.168.1.20:8000/v1</bdi></span>');
  });

  it('opens a saved provider’s form with the key field empty and write-only', () => {
    setLocale('en');
    const out = render(cloud(), { form: formFromProvider(eleven), lists: { 'eleven-1': [{ id: 'v-rachel', name: 'Rachel' }] } });
    expect(out).toMatch(/<input[^>]*type="password"[^>]*placeholder="Key saved ✓ Paste a new one to replace it" value=""\/>/);
    expect(out).toContain('It goes straight into the Vault on this computer and is never shown again.');
    expect(out).toContain('<option value="v-rachel" selected="">Rachel</option>');
    expect(out).toContain('Type a voice ID…');
    expect(out).not.toContain(FAKE_KEY);
  });

  it('asks for the address of an OpenAI-compatible provider, and says what is missing after Save', () => {
    setLocale('en');
    const out = render(EMPTY_CLOUD, { form: form({ kind: 'openai', name: 'Mine' }), tried: true });
    expect(out).toContain('OpenAI, Groq, DeepInfra, Together, or a server of your own.');
    expect(out).toContain('An OpenAI-compatible provider needs its address.');
    expect(out).toContain('A server of your own may not need one.');
    expect(out).toContain('Type the voice’s name as the service knows it, such as alloy.');
  });

  it('shows the privacy line before the first provider is used', () => {
    setLocale('en');
    const out = render(cloud({ noticeSeen: false }), { notice: { dir: 'tts', id: 'eleven-1' } });
    expect(out).toContain('Your voice will leave this computer');
    expect(out).toContain('what you say is sent to ElevenLabs to be heard');
    expect(out).toContain('Use ElevenLabs');
    expect(out).toContain('Not now');
  });

  it('draws in Arabic, addresses left to right and an empty key field in the placeholder’s own direction', async () => {
    await arabic();
    const out = render(cloud({ tts: 'eleven-1', noticeSeen: false }), { form: formFromProvider(studio), notice: { dir: 'stt', id: 'eleven-1' } });
    expect(out).toContain('الأصوات السحابية');
    expect(out).toContain('السمع عبر');
    expect(out).toContain('النطق عبر');
    expect(out).toContain('هذا الكمبيوتر');
    expect(out).toContain('حُفظ المفتاح ✓');
    expect(out).toContain('ينطق');
    expect(out).toContain('سيخرج صوتك من هذا الكمبيوتر');
    expect(out).toContain('استخدام ElevenLabs');
    // empty, the key field follows the Arabic of its placeholder; addresses stay left to right
    expect(out).toMatch(/<input[^>]*dir="auto"[^>]*type="password"[^>]*placeholder="الصق المفتاح" value=""/);
    expect(out).toMatch(/<input[^>]*dir="ltr"[^>]*type="url"[^>]*value="http:\/\/192\.168\.1\.20:8000\/v1"/);
    // one close button on the provider form (✕ / Esc, no Cancel beside Save)
    expect(out).toContain('aria-label="إغلاق"');
    expect(out).not.toContain('>إلغاء<');
    expect(out).not.toMatch(/Cloud voices|Hearing uses|Key saved/);
    setLocale('en');
    const enOut = render(cloud(), { form: formFromProvider(studio) });
    expect(enOut).toContain('aria-label="Close"');
    expect(enOut).not.toContain('>Cancel<');
  });
});

describe('the bot’s Voice row', () => {
  const rowKit: BotVoiceKit = {
    Row: ({ label, children }: { label: string; children: ReactNode }) => h('div', { className: 'row' }, h('span', null, label), children),
    Select: kit.Select,
  };
  const bot = (v?: Bot['voice']) => ({ id: 'bot_1', name: 'Ledger', ...(v ? { voice: v } : {}) }) as unknown as Bot;
  const row = (b: Bot, v: Settings['voice'] | undefined) => renderToStaticMarkup(h(BotVoiceRow, {
    kit: rowKit, bridge: { voices: async () => undefined }, bot: b, voice: v, onSave: () => undefined,
    initialLists: { 'eleven-1': [{ id: 'v-rachel', name: 'Rachel' }] },
  }));

  it('offers "As in Settings", this computer’s voices and the providers’ voices, the bot’s own picked', () => {
    setLocale('en');
    const out = row(bot({ provider: 'eleven-1', voice: 'v-rachel' }), voice(cloud()));
    expect(out).toContain('<span>Voice</span>');
    expect(out).toContain('As in Settings');
    expect(out).toContain('<optgroup label="This computer · Kokoro">');
    expect(out).toContain('<optgroup label="ElevenLabs"><option value="cloud:eleven-1:v-rachel" selected="">Rachel</option></optgroup>');
    expect(out).toContain('<option value="cloud:openai-1:alloy">alloy</option>');
  });

  it('draws nothing without the computer’s voice settings', () => {
    expect(row(bot(), undefined)).toBe('');
  });

  it('draws in Arabic', async () => {
    await arabic();
    const out = row(bot(), voice(cloud()));
    expect(out).toContain('<span>الصوت</span>');
    expect(out).toContain('كما في الإعدادات');
    expect(out).toContain('هذا الكمبيوتر · Kokoro');
    setLocale('en');
  });
});

describe('the fallback line the core asks for (voiceCloudNotice)', () => {
  it('says what failed and who did the work, in English and Arabic, from Labib’s strings', async () => {
    const { voiceCloudNotice } = await import('../src/voiceCloud/notice');
    expect(voiceCloudNotice('en', { provider: 'My voice', kind: 'tts', why: 'auth' })).toBe('My voice couldn’t read this (the key was refused), so this computer’s voice read it.');
    expect(voiceCloudNotice('ar', { provider: 'My voice', kind: 'stt', why: 'network' })).toBe('تعذّر الاستماع عبر My voice (لا اتصال)، فاستُخدم نموذج هذا الكمبيوتر.');
    expect(voiceCloudNotice('ar', { provider: 'My voice', kind: 'tts', why: 'timeout', alsoFailed: true })).toBe('تعذّر على My voice قراءة هذا (لم يُجب خلال 15 ثانية).');
  });
});

/* ---------- Google Live ---------- */

const googleLive: CloudVoiceProvider = { id: 'google-1', kind: 'google', name: 'Google Live', voice: 'Kore', hasKey: true };
const googleVoices = [{ id: 'Kore', name: 'Kore' }, { id: 'Puck', name: 'Puck' }, { id: 'Najm', name: 'Najm', languages: ['ar-SA'] }];

describe('Google Live in the window', () => {
  it('is a kind like the others: a key is needed, the models and voice default to Google’s current ones', () => {
    setLocale('en');
    expect(validateForm(form({ kind: 'google', name: 'Google Live' })).key).toBe('labib.voiceCloud.err.key');
    expect(validateForm(form({ kind: 'google', name: 'Google Live', key: FAKE_KEY }))).toEqual({});
    expect(KIND_HINTS.google).toEqual({ sttModel: 'gemini-3.5-transcribe-live', ttsModel: 'gemini-4-live', voice: 'Kore', baseUrl: 'https://generativelanguage.googleapis.com', lists: true });
    expect(switchKind(form({ name: 'Fish Audio' }), 'google', tr).name).toBe('Google Live');
    // the model a person types is what Save sends
    expect(saveParams(form({ kind: 'google', name: 'Google Live', key: FAKE_KEY, ttsModel: ' gemini-3.8-live ' })).provider.ttsModel).toBe('gemini-3.8-live');
    expect(Object.keys(GOOGLE_VOICE_STYLES)).toHaveLength(30);
  });

  it('says a voice with its style in either language', async () => {
    setLocale('en');
    expect(voiceLabel('google', { id: 'Kore', name: 'Kore' }, tr)).toBe('Kore · Firm');
    expect(voiceLabel('google', { id: 'Najm', name: 'Najm' }, tr)).toBe('Najm');
    expect(voiceLabel('elevenlabs', { id: 'Kore', name: 'Kore' }, tr)).toBe('Kore');
    await arabic();
    expect(voiceLabel('google', { id: 'Kore', name: 'Kore' }, tr)).toBe('Kore · حازم');
    expect(voiceLabel('google', { id: 'Sulafat', name: 'Sulafat' }, tr)).toBe('Sulafat · دافئ');
    setLocale('en');
  });

  it('plays a voice before it is picked: a provider’s own file, else a phrase it reads', async () => {
    const played: string[] = [];
    const asked: unknown[] = [];
    const play = async (src: string) => { played.push(src); };
    const preview = async (p: unknown) => { asked.push(p); return { audio: 'UklGRg==', mimeType: 'audio/wav' as const, durationMs: 600 }; };
    // Google's voices have no file: the provider reads a phrase in the voice
    expect(await previewVoice({ id: 'google-1', voice: 'Puck', list: googleVoices, preview, play })).toBe(true);
    expect(asked).toEqual([{ id: 'google-1', voice: 'Puck' }]);
    expect(played).toEqual(['data:audio/wav;base64,UklGRg==']);
    // no voice picked: the provider's own
    await previewVoice({ id: 'google-1', voice: '', list: googleVoices, preview, play });
    expect(asked[1]).toEqual({ id: 'google-1' });
    // a voice with a preview file plays it, and asks the provider nothing
    await previewVoice({ id: 'eleven-1', voice: 'v1', list: [{ id: 'v1', name: 'Rachel', preview: 'https://example.com/p.mp3' }], preview, play });
    expect(asked).toHaveLength(2);
    expect(played.at(-1)).toBe('https://example.com/p.mp3');
    // a preview that failed (the app's toast said why) plays nothing
    expect(await previewVoice({ id: 'google-1', voice: 'Kore', list: undefined, preview: async () => undefined, play })).toBe(false);
    expect(played).toHaveLength(3);
    // only a saved provider with its key can be heard
    expect(canListen({ isNew: true, hasKey: false, kind: 'google' })).toBe(false);
    expect(canListen({ isNew: false, hasKey: false, kind: 'google' })).toBe(false);
    expect(canListen({ isNew: false, hasKey: true, kind: 'google' })).toBe(true);
  });

  it('says why a Test failed in the window’s language, then Google’s words', async () => {
    setLocale('en');
    const fail = { ok: false, error: '1007: API key not valid. Please pass a valid API key.', why: 'auth' as const };
    const en = testLine(fail);
    expect(t(en.key, en.params)).toBe('It didn’t work: the key was refused. (1007: API key not valid. Please pass a valid API key.)');
    expect(t(...((l) => [l.key, l.params] as const)(testLine({ ok: false, error: 'User location is not supported for the API use.', why: 'region' })))).toBe('It didn’t work: it isn’t offered in this country or region. (User location is not supported for the API use.)');
    await arabic();
    const ar = testLine({ ok: false, error: 'You exceeded your current quota.', why: 'quota' });
    expect(t(ar.key, ar.params)).toBe('لم ينجح: نفد الرصيد أو بلغ حد الطلبات. (You exceeded your current quota.)');
    const net = testLine({ ok: false, error: 'Couldn’t reach generativelanguage.googleapis.com.', why: 'network' });
    expect(t(net.key, net.params)).toMatch(/^لم ينجح: لا اتصال\./);
    setLocale('en');
  });

  it('draws Settings › Voice with Google Live chosen, in English', () => {
    setLocale('en');
    const c: CloudVoiceSettings = { providers: [googleLive], stt: 'google-1', tts: 'google-1', noticeSeen: true };
    const list = render(c);
    expect(list).toContain('Google Live');
    expect(list).toContain('Hears');
    expect(list).toContain('Speaks');
    expect(list).toContain('<option value="google-1" selected="">Google Live</option>');
    const out = render(c, { form: formFromProvider(googleLive), lists: { 'google-1': googleVoices } });
    expect(out).toContain('<option value="Kore" selected="">Kore · Firm</option>');
    expect(out).toContain('<option value="Puck">Puck · Upbeat</option>');
    expect(out).toContain('<option value="Najm">Najm</option>');
    expect(out).toContain('aria-label="Listen to Kore · Firm"');
    expect(out).toContain('>Listen</button>');
    expect(out).toContain('Arabic is read in Modern Standard Arabic, and hearing finds the language by itself.');
    expect(out).toMatch(/placeholder="gemini-4-live"/);
    expect(out).toMatch(/placeholder="gemini-3.5-transcribe-live"/);
    expect(out).toContain('Leave it empty to use Google Live’s own address.');
    // a new Google Live: how to get the key, and Listen only once it is saved
    const add = render(EMPTY_CLOUD, { form: form({ kind: 'google', name: 'Google Live' }) });
    expect(add).toContain('<option value="google" selected="">Google Live</option>');
    expect(add).toContain('Use an API key from Google AI Studio');
    expect(add).toContain('Save the key, then listen to a voice before you pick it.');
    expect(add).not.toContain('>Listen</button>');
  });

  it('draws Settings › Voice with Google Live chosen, in Arabic', async () => {
    await arabic();
    const c: CloudVoiceSettings = { providers: [googleLive], stt: 'google-1', tts: 'google-1', noticeSeen: true };
    const out = render(c, { form: formFromProvider(googleLive), lists: { 'google-1': googleVoices } });
    expect(out).toContain('<option value="Kore" selected="">Kore · حازم</option>');
    expect(out).toContain('aria-label="الاستماع إلى Kore · حازم"');
    expect(out).toContain('>الاستماع</button>');
    expect(out).toContain('يُقرأ النص العربي بالفصحى، وتُكتشف لغة الكلام تلقائيا.');
    expect(out).toContain('اتركه فارغا لاستخدام عنوان Google Live نفسه.');
    const add = render(EMPTY_CLOUD, { form: form({ kind: 'google', name: 'Google Live' }) });
    expect(add).toContain('واجهة Gemini Live من Google');
    expect(add).not.toMatch(/Listen|Arabic is read|Google AI Studio \(aistudio/);
    setLocale('en');
  });

  it('the bot’s Voice row lists Google Live’s voices with their style', () => {
    setLocale('en');
    const out = renderToStaticMarkup(h(BotVoiceRow, {
      kit: { Row: ({ label, children }: { label: string; children: ReactNode }) => h('div', null, h('span', null, label), children), Select: kit.Select },
      bridge: { voices: async () => undefined }, bot: { id: 'bot_1', name: 'Ledger', voice: { provider: 'google-1', voice: 'Puck' } } as unknown as Bot,
      voice: voice({ providers: [googleLive], tts: 'google-1', noticeSeen: true }), onSave: () => undefined, initialLists: { 'google-1': googleVoices },
    }));
    expect(out).toContain('<optgroup label="Google Live"><option value="cloud:google-1:Kore">Kore · Firm</option><option value="cloud:google-1:Puck" selected="">Puck · Upbeat</option>');
  });

  it('the fallback line names the region when Google doesn’t serve it, in English and Arabic', async () => {
    const { voiceCloudNotice } = await import('../src/voiceCloud/notice');
    expect(voiceCloudNotice('en', { provider: 'Google Live', kind: 'tts', why: 'region' })).toBe('Google Live couldn’t read this (it isn’t offered in this country or region), so this computer’s voice read it.');
    expect(voiceCloudNotice('ar', { provider: 'Google Live', kind: 'stt', why: 'region' })).toBe('تعذّر الاستماع عبر Google Live (الخدمة غير متاحة في هذا البلد أو المنطقة)، فاستُخدم نموذج هذا الكمبيوتر.');
  });
});
