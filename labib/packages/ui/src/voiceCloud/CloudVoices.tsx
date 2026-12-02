/**
 * Settings › Voice › Cloud voices: the providers (ElevenLabs, Fish Audio, any OpenAI-compatible audio API) with their
 * key, models and voice, a Test each, and which one hears and which one speaks ("This computer" or a provider). The
 * first time a provider is picked, a plain line says the voice will leave this computer, and `noticeSeen` is saved with
 * the pick. Drawn with the settings page's own parts (`kit`, from apps/desktop's Voice.tsx) and reaching the computer
 * through `bridge` (`voice.cloud.*`). A key is typed into a password field, sent once, and never shown back.
 */
import { useEffect, useId, useState, type ComponentType, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import { CLOUD_VOICE_KINDS, type CloudVoiceProvider, type MethodParams, type MethodResult } from '@appubot/protocol';
import { useLang } from '../lang';
import { CloseButton } from '../CloseButton';
import {
  KIND_HINTS, canListen, directionChoices, emptyForm, formFromProvider, formOk, keyPlaceholder, kindName, needsNotice, saveParams,
  switchKind, testLine, useParams, validateForm, voiceLabel, previewVoice,
  type CloudVoiceInfo, type CloudVoiceKind, type CloudVoiceSettings, type FormErrors, type FormField, type ProviderForm,
} from './model';

type CloudMethod = 'voice.cloud.save' | 'voice.cloud.delete' | 'voice.cloud.test' | 'voice.cloud.voices' | 'voice.cloud.use' | 'voice.cloud.preview';

export interface CloudVoicesBridge {
  /** a call with the app's error toast (undefined when it failed) */
  call<M extends CloudMethod>(method: M, params: MethodParams<M>, opts?: { errorTitle?: string; success?: string }): Promise<MethodResult<M> | undefined>;
  confirm(o: { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }): void;
  /** plays a voice's preview (an address, or a `data:` WAV); the window's own `Audio` when not given. Resolves when it ends. */
  play?(src: string): Promise<void>;
}

/** a sound played to its end (or until it can't play) */
function playAudio(src: string): Promise<void> {
  return new Promise((resolve) => {
    try {
      const a = new Audio(src);
      a.onended = () => resolve();
      a.onerror = () => resolve();
      void a.play().catch(() => resolve());
    } catch { resolve(); }
  });
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the app's own components, whose prop types live there */
export interface CloudVoicesKit {
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; bare?: boolean; children: ReactNode }>;
  SettingRow: ComponentType<{ title: ReactNode; description?: ReactNode; children?: ReactNode }>;
  Button: ComponentType<any>;
  Input: ComponentType<any>;
  Select: ComponentType<any>;
  Badge: ComponentType<{ tone?: 'neutral' | 'success' | 'danger' | 'accent'; children: ReactNode }>;
  row: string;
  rowTitle: string;
  rowDescription: string;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const cx = (...c: (string | false | undefined)[]): string => c.filter(Boolean).join(' ');
const tr = (key: string, params?: Record<string, string>): string => t(key, params);
type Dir = 'stt' | 'tts';
type TestState = { pending: true } | ReturnType<typeof testLine>;
/** the `<select>` entry that turns the voice list into a field to type in */
const TYPE_VOICE = '\u0000type';
/**
 * A field for a key or an id: typed, it reads left to right in a monospace face; empty, its placeholder is a sentence in
 * the interface's language, so it follows that language's direction and face.
 */
const codeField = (value: string): { dir: 'ltr' | 'auto'; className: string } =>
  (value ? { dir: 'ltr', className: 'font-mono text-copy' } : { dir: 'auto', className: 'text-copy' });

/** One field of the form: its label, the control, and under it its problem or its hint. */
function Field({ kit, id, label, hint, error, children }: { kit: CloudVoicesKit; id: string; label: string; hint?: ReactNode; error?: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className={kit.rowTitle}>{label}</label>
      {children}
      {error ? <span id={`${id}-error`} role="alert" className="text-note text-danger">{t(error)}</span> : hint ? <span className={kit.rowDescription}>{hint}</span> : null}
    </div>
  );
}

/** The Listen button beside the voice: the voice heard before it is picked (Google Live's voices have no preview file). */
function ListenButton({ kit, form, list, onListen, listening }: {
  kit: CloudVoicesKit; form: ProviderForm; list: CloudVoiceInfo[] | undefined; onListen: (voice: string) => void; listening: boolean;
}) {
  const voice = form.voice.trim() || KIND_HINTS[form.kind].voice;
  const info = list?.find((v) => v.id === voice);
  const name = info ? voiceLabel(form.kind, info, tr) : voice || t('labib.voiceCloud.voiceDefault');
  return (
    <kit.Button type="button" size="sm" variant="secondary" className="shrink-0" loading={listening} disabled={listening}
      aria-label={t('labib.voiceCloud.listenLabel', { voice: name })} onClick={() => onListen(form.voice.trim())}>
      {listening ? t('labib.voiceCloud.listening') : t('labib.voiceCloud.listen')}
    </kit.Button>
  );
}

/** The voice: picked from the provider's list (once its key is saved) or typed, with Listen beside it once it can be heard. */
function VoiceField({ kit, id, form, set, list, error, onListen, listening }: {
  kit: CloudVoicesKit; id: string; form: ProviderForm; set: (v: string) => void; list: CloudVoiceInfo[] | undefined; error?: string;
  onListen?: (voice: string) => void; listening?: boolean;
}) {
  const lists = KIND_HINTS[form.kind].lists && !form.isNew && form.hasKey;
  const [typing, setTyping] = useState(false);
  const inList = !form.voice || !!list?.some((v) => v.id === form.voice);
  const listen = onListen && canListen(form) ? <ListenButton kit={kit} form={form} list={list} onListen={onListen} listening={!!listening} /> : null;
  // under Google Live's voice, how its Arabic is read and heard
  const arabic = form.kind === 'google' ? t('labib.voiceCloud.googleArabic') : undefined;
  if (lists && list?.length && inList && !typing) {
    return (
      <Field kit={kit} id={id} label={t('labib.voiceCloud.voice')} {...(arabic ? { hint: arabic } : {})} {...(error ? { error } : {})}>
        <div className="flex items-center gap-2">
          <div className="min-w-0 flex-1">
            <kit.Select id={id} value={form.voice} onChange={(e: { target: { value: string } }) => (e.target.value === TYPE_VOICE ? setTyping(true) : set(e.target.value))}>
              <option value="">{t('labib.voiceCloud.voiceDefault')}</option>
              {list.map((v) => <option key={v.id} value={v.id}>{voiceLabel(form.kind, v, tr)}</option>)}
              <option value={TYPE_VOICE}>{t('labib.voiceCloud.voiceType')}</option>
            </kit.Select>
          </div>
          {listen}
        </div>
      </Field>
    );
  }
  const hint = lists ? (list === undefined ? t('labib.voiceCloud.voiceLoading') : arabic)
    : KIND_HINTS[form.kind].lists ? (form.kind === 'google' ? `${t('labib.voiceCloud.listenSaveFirst')} ${arabic}` : t('labib.voiceCloud.voiceSaveFirst')) : t('labib.voiceCloud.voiceNoList');
  return (
    <Field kit={kit} id={id} label={t('labib.voiceCloud.voice')} {...(hint ? { hint } : {})} {...(error ? { error } : {})}>
      <div className="flex items-center gap-2">
        <div className="min-w-0 flex-1">
          <kit.Input id={id} {...codeField(form.voice)} spellCheck={false} autoComplete="off" value={form.voice}
            placeholder={KIND_HINTS[form.kind].voice || t('labib.voiceCloud.voiceId')} aria-invalid={error ? true : undefined}
            onChange={(e: { target: { value: string } }) => set(e.target.value)} />
        </div>
        {listen}
      </div>
    </Field>
  );
}

/** Adding or editing a provider: kind (when new), name, address, key, models, voice; Save, and the one ✕ (or Esc) to close it. */
export function ProviderFormView({ kit, form, onChange, onSave, onCancel, saving, tried, list, onListen, listening }: {
  kit: CloudVoicesKit; form: ProviderForm; onChange: (f: ProviderForm) => void; onSave: () => void; onCancel: () => void;
  saving: boolean; tried: boolean; list: CloudVoiceInfo[] | undefined;
  /** plays a voice before it is picked (a saved provider) */
  onListen?: (voice: string) => void; listening?: boolean;
}) {
  const base = useId();
  const errors: FormErrors = tried ? validateForm(form) : {};
  const err = (f: FormField) => (errors[f] ? { error: errors[f] } : {});
  const set = (k: keyof ProviderForm) => (e: { target: { value: string } }) => onChange({ ...form, [k]: e.target.value });
  const hints = KIND_HINTS[form.kind];
  const text = (field: 'name' | 'sttModel' | 'ttsModel', label: string, placeholder: string, hint?: string) => (
    <Field kit={kit} id={`${base}-${field}`} label={label} {...(hint ? { hint } : {})} {...err(field)}>
      <kit.Input id={`${base}-${field}`} dir={field === 'name' ? 'auto' : 'ltr'} spellCheck={false} autoComplete="off"
        className={field === 'name' ? undefined : 'font-mono text-copy'} value={form[field]} placeholder={placeholder}
        aria-invalid={errors[field] ? true : undefined} onChange={set(field)} />
    </Field>
  );
  return (
    <form className={cx(kit.row, 'flex flex-col gap-3')} onSubmit={(e) => { e.preventDefault(); onSave(); }} aria-label={form.isNew ? t('labib.voiceCloud.add') : form.name}
      // Esc closes the form as its ✕ does, and goes no further (Settings would close too)
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onCancel(); } }}>
      {/* what the form is, and the one close button (no Cancel beside Save) */}
      <div className="flex items-center justify-between gap-2">
        <span dir="auto" className={cx(kit.rowTitle, 'min-w-0 truncate')}>{form.isNew ? t('labib.voiceCloud.add') : form.name}</span>
        <CloseButton onClose={onCancel} />
      </div>
      {form.isNew ? (
        <Field kit={kit} id={`${base}-kind`} label={t('labib.voiceCloud.kind')} {...(form.kind === 'openai' ? { hint: t('labib.voiceCloud.kind.openaiHint') } : form.kind === 'google' ? { hint: t('labib.voiceCloud.kind.googleHint') } : {})}>
          <kit.Select id={`${base}-kind`} value={form.kind} onChange={(e: { target: { value: string } }) => onChange(switchKind(form, e.target.value as CloudVoiceKind, tr))}>
            {CLOUD_VOICE_KINDS.map((k) => <option key={k} value={k}>{kindName(k, tr)}</option>)}
          </kit.Select>
        </Field>
      ) : null}
      {text('name', t('labib.voiceCloud.name'), kindName(form.kind, tr))}
      <Field kit={kit} id={`${base}-baseUrl`} label={t('labib.voiceCloud.baseUrl')}
        hint={form.kind === 'openai' ? t('labib.voiceCloud.baseUrlHint') : t('labib.voiceCloud.baseUrlOptional', { kind: kindName(form.kind, tr) })} {...err('baseUrl')}>
        <kit.Input id={`${base}-baseUrl`} dir="ltr" type="url" spellCheck={false} autoComplete="off" className="font-mono text-copy" value={form.baseUrl}
          placeholder={hints.baseUrl} aria-invalid={errors.baseUrl ? true : undefined} onChange={set('baseUrl')} />
      </Field>
      <Field kit={kit} id={`${base}-key`} label={t('labib.voiceCloud.key')}
        hint={<>{t('labib.voiceCloud.keyHint')}{form.kind === 'openai' ? <> {t('labib.voiceCloud.keyOptional')}</> : null}</>} {...err('key')}>
        {/* write-only: it starts empty, a saved key is only said in the placeholder */}
        <kit.Input id={`${base}-key`} {...codeField(form.key)} type="password" autoComplete="off" spellCheck={false} value={form.key}
          placeholder={t(keyPlaceholder(form))} aria-invalid={errors.key ? true : undefined} onChange={set('key')} />
      </Field>
      <div className="flex flex-col gap-1.5">
        <div className="grid gap-3 sm:grid-cols-2">
          {text('sttModel', t('labib.voiceCloud.sttModel'), hints.sttModel)}
          {text('ttsModel', t('labib.voiceCloud.ttsModel'), hints.ttsModel)}
        </div>
        {/* one hint for the pair */}
        <span className={kit.rowDescription}>{t('labib.voiceCloud.modelHint')}</span>
      </div>
      <VoiceField kit={kit} id={`${base}-voice`} form={form} list={list} set={(voice) => onChange({ ...form, voice })} {...err('voice')}
        {...(onListen ? { onListen, listening: !!listening } : {})} />
      <div className="flex items-center justify-end gap-2">
        <kit.Button type="submit" variant="primary" size="sm" loading={saving} disabled={saving || (tried && !formOk(form))}>{t('labib.voiceCloud.save')}</kit.Button>
      </div>
    </form>
  );
}

/** A saved provider: its name and kind, whether a key is saved, what it's used for; Test, Edit, Remove; the test's line. */
function ProviderRow({ kit, p, cloud, test, onTest, onEdit, onRemove }: {
  kit: CloudVoicesKit; p: CloudVoiceProvider; cloud: CloudVoiceSettings; test: TestState | undefined;
  onTest: () => void; onEdit: () => void; onRemove: () => void;
}) {
  const pending = !!test && 'pending' in test;
  const line = test && !('pending' in test) ? test : null;
  return (
    <div className={cx(kit.row, 'flex flex-col gap-1.5')}>
      <div className="flex flex-wrap items-center gap-2">
        <span dir="auto" className={cx(kit.rowTitle, 'min-w-0 truncate')}>{p.name}</span>
        {p.name !== kindName(p.kind, tr) ? <span className={kit.rowDescription}>{kindName(p.kind, tr)}</span> : null}
        <kit.Badge tone={p.hasKey ? 'success' : 'neutral'}>{p.hasKey ? t('labib.voiceCloud.keySaved') : t('labib.voiceCloud.noKey')}</kit.Badge>
        {cloud.stt === p.id ? <kit.Badge tone="accent">{t('labib.voiceCloud.hears')}</kit.Badge> : null}
        {cloud.tts === p.id ? <kit.Badge tone="accent">{t('labib.voiceCloud.speaks')}</kit.Badge> : null}
        <span className="flex-1" />
        <kit.Button size="xs" variant="secondary" loading={pending} disabled={pending} onClick={onTest}>{pending ? t('labib.voiceCloud.testing') : t('labib.voiceCloud.test')}</kit.Button>
        <kit.Button size="xs" variant="ghost" onClick={onEdit}>{t('labib.voiceCloud.edit')}</kit.Button>
        <kit.Button size="xs" variant="ghost" onClick={onRemove}>{t('labib.voiceCloud.remove')}</kit.Button>
      </div>
      {p.baseUrl ? <span className={cx(kit.rowDescription, 'text-note')}><bdi dir="ltr" className="font-mono">{p.baseUrl}</bdi></span> : null}
      <span aria-live="polite" className={cx('text-note', line ? (line.ok ? 'text-success' : 'text-danger') : '')}>{line ? t(line.key, line.params) : null}</span>
    </div>
  );
}

/** The one-time privacy line, before the first provider is used: Use it, or Not now. */
function PrivacyNotice({ kit, provider, onOk, onCancel }: { kit: CloudVoicesKit; provider: string; onOk: () => void; onCancel: () => void }) {
  return (
    <div role="alertdialog" aria-labelledby="voice-cloud-privacy" className={cx(kit.row, 'flex flex-col gap-2 bg-warning-soft')}>
      <h3 id="voice-cloud-privacy" className={kit.rowTitle}>{t('labib.voiceCloud.privacyTitle')}</h3>
      <p className={kit.rowDescription}>{t('labib.voiceCloud.privacyBody', { provider })}</p>
      <div className="flex items-center justify-end gap-2">
        <kit.Button size="sm" variant="ghost" onClick={onCancel}>{t('labib.voiceCloud.privacyCancel')}</kit.Button>
        <kit.Button size="sm" variant="primary" onClick={onOk}>{t('labib.voiceCloud.privacyOk', { provider })}</kit.Button>
      </div>
    </div>
  );
}

export function CloudVoicesSettings({ kit, bridge, cloud: given, initial }: {
  kit: CloudVoicesKit; bridge: CloudVoicesBridge; cloud: CloudVoiceSettings;
  /** tests and the preview: a form open, a test's line, the privacy line waiting */
  initial?: { form?: ProviderForm; tests?: Record<string, TestState>; notice?: { dir: Dir; id: string }; tried?: boolean; lists?: Record<string, CloudVoiceInfo[]> };
}) {
  useLang();
  // what the last call answered, until the settings the app holds catch up
  const [answered, setAnswered] = useState<CloudVoiceSettings | null>(null);
  useEffect(() => setAnswered(null), [given]);
  const cloud = answered ?? given;
  const [form, setForm] = useState<ProviderForm | null>(initial?.form ?? null);
  const [tried, setTried] = useState(!!initial?.tried);
  const [saving, setSaving] = useState(false);
  const [tests, setTests] = useState<Record<string, TestState>>(initial?.tests ?? {});
  const [notice, setNotice] = useState<{ dir: Dir; id: string } | null>(initial?.notice ?? null);
  const [lists, setLists] = useState<Record<string, CloudVoiceInfo[]>>(initial?.lists ?? {});
  const [listening, setListening] = useState(false);

  // the voices of the provider being edited, once its key is saved and it has a list
  const listFor = form && !form.isNew && form.hasKey && KIND_HINTS[form.kind].lists ? form.id : null;
  useEffect(() => {
    if (!listFor || lists[listFor]) return;
    let live = true;
    void bridge.call('voice.cloud.voices', { id: listFor }).then((r) => { if (live) setLists((l) => ({ ...l, [listFor]: r?.voices ?? [] })); });
    return () => { live = false; };
  }, [listFor, bridge, lists]);

  const open = (f: ProviderForm | null) => { setForm(f); setTried(false); };
  const save = async () => {
    if (!form) return;
    setTried(true);
    if (!formOk(form)) return;
    setSaving(true);
    const saved = await bridge.call('voice.cloud.save', saveParams(form), { errorTitle: t('labib.voiceCloud.saveError'), success: t('labib.voiceCloud.saved', { name: form.name.trim() }) });
    setSaving(false);
    if (!saved) return;
    // the key typed is dropped with the form: it lives in the Vault now, and is never read back
    open(null);
    setAnswered({ ...cloud, providers: [...cloud.providers.filter((p) => p.id !== saved.id), saved] });
    setTests(({ [saved.id]: _gone, ...rest }) => rest);
    setLists(({ [saved.id]: _gone, ...rest }) => rest);
  };
  const remove = (p: CloudVoiceProvider) => bridge.confirm({
    title: t('labib.voiceCloud.removeTitle', { name: p.name }),
    body: t('labib.voiceCloud.removeBody'),
    confirmLabel: t('labib.voiceCloud.remove'),
    danger: true,
    onConfirm: async () => {
      const ok = await bridge.call('voice.cloud.delete', { id: p.id }, { errorTitle: t('labib.voiceCloud.removeError') });
      if (!ok) return;
      if (form?.id === p.id) open(null);
      const { stt, tts, ...rest } = cloud;
      setAnswered({ ...rest, providers: cloud.providers.filter((x) => x.id !== p.id), ...(stt && stt !== p.id ? { stt } : {}), ...(tts && tts !== p.id ? { tts } : {}) });
    },
  });
  const test = async (id: string) => {
    setTests((s) => ({ ...s, [id]: { pending: true } }));
    const r = await bridge.call('voice.cloud.test', { id });
    setTests((s) => ({ ...s, [id]: testLine(r ?? { ok: false }) }));
  };
  const use = async (dir: Dir, pick: string | null) => {
    setNotice(null);
    const next = await bridge.call('voice.cloud.use', useParams(cloud, dir, pick), { errorTitle: t('labib.voiceCloud.useError') });
    if (next) setAnswered(next);
  };
  /** a voice heard before it is picked: its own preview file when the provider has one, else a phrase read by the provider */
  const listen = async (id: string, voice: string) => {
    setListening(true);
    try {
      await previewVoice({
        id, voice, list: lists[id], play: bridge.play ?? playAudio,
        preview: (p) => bridge.call('voice.cloud.preview', p, { errorTitle: t('labib.voiceCloud.listenError') }),
      });
    } finally {
      setListening(false);
    }
  };
  const choose = (dir: Dir, value: string) => {
    const pick = value || null;
    if (needsNotice(cloud, pick)) setNotice({ dir, id: pick! });
    else void use(dir, pick);
  };

  const choices = directionChoices(cloud);
  const noticeName = notice ? cloud.providers.find((p) => p.id === notice.id)?.name : undefined;
  const direction = (dir: Dir) => (
    <kit.SettingRow
      title={dir === 'stt' ? t('labib.voiceCloud.hearing') : t('labib.voiceCloud.speaking')}
      description={dir === 'stt' ? t('labib.voiceCloud.hearingDesc') : t('labib.voiceCloud.speakingDesc')}
    >
      <kit.Select fit aria-label={dir === 'stt' ? t('labib.voiceCloud.hearing') : t('labib.voiceCloud.speaking')} value={cloud[dir] ?? ''}
        onChange={(e: { target: { value: string } }) => choose(dir, e.target.value)}>
        {choices.map((c) => <option key={c.value} value={c.value}>{c.label ?? t('labib.voiceCloud.thisComputer')}</option>)}
      </kit.Select>
    </kit.SettingRow>
  );

  return (
    <kit.SettingsGroup title={t('labib.voiceCloud.group')} description={t('labib.voiceCloud.groupDesc')}>
      {cloud.providers.map((p) => (form && !form.isNew && form.id === p.id
        ? <ProviderFormView key={p.id} kit={kit} form={form} onChange={setForm} onSave={() => void save()} onCancel={() => open(null)} saving={saving} tried={tried} list={lists[p.id]}
            onListen={(voice) => void listen(p.id, voice)} listening={listening} />
        : <ProviderRow key={p.id} kit={kit} p={p} cloud={cloud} test={tests[p.id]} onTest={() => void test(p.id)} onEdit={() => open(formFromProvider(p))} onRemove={() => remove(p)} />))}
      {!cloud.providers.length && !form ? <div className={cx(kit.row, kit.rowDescription)}>{t('labib.voiceCloud.empty')}</div> : null}
      {form?.isNew
        ? <ProviderFormView kit={kit} form={form} onChange={setForm} onSave={() => void save()} onCancel={() => open(null)} saving={saving} tried={tried} list={undefined} />
        : cloud.providers.length < 10 ? (
          <div className={kit.row}>
            <kit.Button size="sm" variant="secondary" onClick={() => open(emptyForm('elevenlabs', cloud.providers.map((p) => p.id), tr))}>{t('labib.voiceCloud.add')}</kit.Button>
          </div>
        ) : null}
      {cloud.providers.length ? <>{direction('stt')}{direction('tts')}</> : null}
      {notice && noticeName ? <PrivacyNotice kit={kit} provider={noticeName} onOk={() => void use(notice.dir, notice.id)} onCancel={() => setNotice(null)} /> : null}
      {cloud.providers.length ? <div className={cx(kit.row, kit.rowDescription)}>{t('labib.voiceCloud.fallback')}</div> : null}
    </kit.SettingsGroup>
  );
}
