/**
 * Settings › Photos: the photos the account includes (what is left, and buying more), and photos by API: the person's own key for OpenRouter or Meta's Muse Image, which of them the agents
 * use, its model, and how many photos a day. Drawn with the settings page's own parts (`kit`) and reaching the computer
 * through `bridge` (`photos.*`). A key is typed into a password field, sent once, and never shown back.
 */
import { useCallback, useEffect, useId, useState, type ComponentType, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import { PHOTO_DAY_LIMIT, PHOTO_DEFAULT_MODEL, PHOTO_SERVICES, type MethodParams, type MethodResult, type PhotoModel, type PhotoServiceId, type PhotoSettings } from '@appubot/protocol';
import { CloseButton } from '../CloseButton';
import { ExtraRow, photoFacts } from '../extras';
import { useLang } from '../lang';

type PhotosMethod = 'photos.get' | 'photos.save' | 'photos.delete' | 'photos.use' | 'photos.test' | 'photos.models';

export interface PhotosBridge {
  /** a call with the app's error toast (undefined when it failed) */
  call<M extends PhotosMethod>(method: M, params: MethodParams<M>, opts?: { errorTitle?: string; success?: string }): Promise<MethodResult<M> | undefined>;
  confirm(o: { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }): void;
  openLink(url: string): void;
  /** opens the payment page for one more pack; false when it couldn't. Absent: nothing can be bought from here */
  buyPhotos?(): Promise<boolean>;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the app's own components, whose prop types live there */
export interface PhotosKit {
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; bare?: boolean; children: ReactNode }>;
  SettingRow: ComponentType<{ title: ReactNode; description?: ReactNode; children?: ReactNode }>;
  Button: ComponentType<any>;
  Input: ComponentType<any>;
  Select: ComponentType<any>;
  Badge: ComponentType<{ tone?: 'neutral' | 'success' | 'danger' | 'accent'; children: ReactNode }>;
  Meter: ComponentType<{ value: number; className?: string }>;
  row: string;
  rowTitle: string;
  rowDescription: string;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

/** the services' own names, the same in every language, and where each one's keys are made */
export const PHOTO_SERVICE_NAMES: Readonly<Record<PhotoServiceId, string>> = { openrouter: 'OpenRouter', muse: 'Meta Muse' };
const KEY_PAGES: Readonly<Record<PhotoServiceId, string>> = { openrouter: 'https://openrouter.ai/settings/keys', muse: 'https://dev.meta.ai' };
/** the suggested models' names, before the service's list is here */
const DEFAULT_NAMES: Readonly<Record<PhotoServiceId, string>> = { openrouter: 'Google: Nano Banana 2', muse: 'Muse Image 2' };
const PER_DAY = [5, 10, 30, 50, 100, 200, PHOTO_DAY_LIMIT.max];

/** what is wrong with a key as typed (a string's key), or null */
export function keyProblem(key: string): string | null {
  const k = key.trim();
  return !k ? 'labib.photos.err.empty' : /\s/.test(k) ? 'labib.photos.err.spaces' : null;
}

/** the choices of a day's limit, with the one that is set among them */
export const dayChoices = (now: number): number[] => [...new Set([...PER_DAY, now])].sort((a, b) => a - b);

/** the model list as the picker shows it: the suggested one first, then the rest by name, and the one that is set even when the list lacks it */
export function modelChoices(service: PhotoServiceId, set: string | undefined, models: readonly PhotoModel[] | undefined): { value: string; label: string; suggested?: boolean }[] {
  const first = PHOTO_DEFAULT_MODEL[service];
  const rest = (models ?? []).filter((m) => m.id !== first).map((m) => ({ value: m.id, label: m.name })).sort((a, b) => a.label.localeCompare(b.label, 'en'));
  const label = models?.find((m) => m.id === first)?.name ?? DEFAULT_NAMES[service];
  return [{ value: '', label, suggested: true }, ...(set && set !== first && !rest.some((m) => m.value === set) ? [{ value: set, label: set }] : []), ...rest];
}

type Test = { pending: true } | { ok: boolean; line: string };

function KeyForm({ kit, service, bridge, saving, onSave, onClose }: {
  kit: PhotosKit; service: PhotoServiceId; bridge: PhotosBridge; saving: boolean; onSave: (key: string) => void; onClose: () => void;
}) {
  const id = useId();
  const [key, setKey] = useState('');
  const [tried, setTried] = useState(false);
  const problem = tried ? keyProblem(key) : null;
  const name = PHOTO_SERVICE_NAMES[service];
  return (
    <form className="flex flex-col gap-2 pt-2" onSubmit={(e) => { e.preventDefault(); setTried(true); if (!keyProblem(key)) onSave(key.trim()); }}
      // Esc closes the form as its ✕ does, and goes no further (Settings would close too)
      onKeyDown={(e) => { if (e.key === 'Escape' && !e.defaultPrevented) { e.preventDefault(); e.stopPropagation(); onClose(); } }}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className={kit.rowTitle}>{t('labib.photos.key', { service: name })}</label>
        <CloseButton onClose={onClose} />
      </div>
      <kit.Input id={id} type="password" autoComplete="off" spellCheck={false} autoFocus value={key} placeholder={t('labib.photos.keyPlaceholder')}
        dir={key ? 'ltr' : 'auto'} className={key ? 'font-mono text-copy' : 'text-copy'} aria-invalid={problem ? true : undefined} aria-describedby={`${id}-note`}
        onChange={(e: { target: { value: string } }) => setKey(e.target.value)} />
      <span id={`${id}-note`} role={problem ? 'alert' : undefined} className={problem ? 'text-note text-danger' : kit.rowDescription}>{t(problem ?? 'labib.photos.keyHint')}</span>
      <div className="flex items-center justify-end gap-2">
        <kit.Button type="button" size="sm" variant="ghost" onClick={() => bridge.openLink(KEY_PAGES[service])}>{t('labib.photos.getKey')}</kit.Button>
        <kit.Button type="submit" size="sm" variant="primary" loading={saving} disabled={saving}>{t('labib.photos.save')}</kit.Button>
      </div>
    </form>
  );
}

export function PhotosSettings({ kit, bridge, given, online = true, initial }: {
  kit: PhotosKit; bridge: PhotosBridge;
  /** the settings the app holds: a change there (another window, a key deleted in the Vault) is read again */
  given?: PhotoSettings;
  /** the app reaches the computer now: what couldn't load before is asked for again when it does */
  online?: boolean;
  /** tests: what the first call would answer, a form open */
  initial?: { settings?: MethodResult<'photos.get'>; form?: PhotoServiceId; tests?: Partial<Record<PhotoServiceId, Test>>; models?: PhotoModel[] };
}) {
  useLang();
  const [now, setNow] = useState<MethodResult<'photos.get'> | null>(initial?.settings ?? null);
  const [lost, setLost] = useState(false);
  const [form, setForm] = useState<PhotoServiceId | null>(initial?.form ?? null);
  const [saving, setSaving] = useState(false);
  const [tests, setTests] = useState<Partial<Record<PhotoServiceId, Test>>>(initial?.tests ?? {});
  const [buying, setBuying] = useState<'going' | 'opened' | null>(null);
  const [models, setModels] = useState<Partial<Record<PhotoServiceId, PhotoModel[]>>>(initial?.models && initial.settings?.use ? { [initial.settings.use]: initial.models } : {});

  const load = useCallback(async () => {
    setLost(false);
    if (!online) return;
    let r = await bridge.call('photos.get', {});
    // a call can fall between two connections (a switch of computers): once more before saying so
    if (!r) { await new Promise((done) => setTimeout(done, 1500)); r = await bridge.call('photos.get', {}); }
    if (r) setNow(r);
    setLost(!r);
  }, [bridge, online]);
  const seen = JSON.stringify(given ?? null);
  useEffect(() => { void load(); }, [load, seen]);

  // back from the payment page, or after a photo was made: what is left now
  useEffect(() => {
    if (!online) return;
    const onFocus = () => { void bridge.call('photos.get', { refresh: true }).then((r) => { if (r) setNow(r); }); };
    window.addEventListener('focus', onFocus);
    return () => window.removeEventListener('focus', onFocus);
  }, [bridge, online]);

  // the models of the service in use, once
  const use = now?.use;
  const listed = use ? !!models[use] : true;
  useEffect(() => {
    if (!use || listed || !online) return;
    let live = true;
    void bridge.call('photos.models', { service: use }).then((r) => { if (live && r) setModels((m) => ({ ...m, [use]: r.models })); });
    return () => { live = false; };
  }, [bridge, use, listed, online]);

  const change = async (run: Promise<PhotoSettings | undefined>): Promise<boolean> => {
    const next = await run;
    if (next) setNow((n) => ({ ...next, today: n?.today ?? 0, signedIn: n?.signedIn ?? false, ...(n?.included ? { included: n.included } : {}) }));
    return !!next;
  };
  const check = async (service: PhotoServiceId) => {
    setTests((x) => ({ ...x, [service]: { pending: true } }));
    const r = await bridge.call('photos.test', { service });
    setTests((x) => ({ ...x, [service]: r ? { ok: r.ok, line: r.ok ? 'labib.photos.ok' : `labib.photos.why.${r.why ?? 'reply'}` } : undefined }));
  };
  const save = async (service: PhotoServiceId, key: string) => {
    setSaving(true);
    const ok = await change(bridge.call('photos.save', { service, key }, { errorTitle: t('labib.photos.err.save'), success: t('labib.photos.saved', { service: PHOTO_SERVICE_NAMES[service] }) }));
    setSaving(false);
    if (!ok) return;
    setForm(null);
    // checked at once, so a key copied wrong is known here and not in the middle of a chat
    void check(service);
  };
  const remove = (service: PhotoServiceId) => {
    const name = PHOTO_SERVICE_NAMES[service];
    bridge.confirm({
      title: t('labib.photos.removeTitle', { service: name }), body: t('labib.photos.removeBody', { service: name }), confirmLabel: t('labib.photos.remove'), danger: true,
      onConfirm: async () => {
        if (await change(bridge.call('photos.delete', { service }, { errorTitle: t('labib.photos.err.change') }))) setTests((x) => ({ ...x, [service]: undefined }));
      },
    });
  };
  const set = (p: MethodParams<'photos.use'>) => void change(bridge.call('photos.use', p, { errorTitle: t('labib.photos.err.change') }));

  if (!now) {
    return lost ? (
      <div className="flex flex-wrap items-center gap-3">
        <p role="alert" className={kit.rowDescription}>{t('labib.photos.err.load')}</p>
        <kit.Button size="sm" variant="secondary" onClick={() => void load()}>{t('labib.photos.again')}</kit.Button>
      </div>
    ) : null;
  }
  const included = now.included?.available ? now.included : null;
  const buy = async () => {
    setBuying('going');
    setBuying(await bridge.buyPhotos!() ? 'opened' : null);
  };
  const ready = PHOTO_SERVICES.filter((s) => now[s].hasKey);
  return (
    <>
      {included ? (
        <kit.SettingsGroup title={t('labib.photos.included')} description={t('labib.photos.includedDesc')}>
          <ExtraRow kit={kit} title={t('labib.photos.left')} facts={photoFacts(included)} busy={buying === 'going'} {...(bridge.buyPhotos ? { onBuy: () => void buy() } : {})} />
          {buying === 'opened' ? <p role="status" className={`${kit.row} ${kit.rowDescription}`}>{t('labib.extras.opened')}</p> : null}
        </kit.SettingsGroup>
      ) : !now.signedIn ? <p className={kit.rowDescription}>{t('labib.photos.signIn')}</p> : null}
      <kit.SettingsGroup title={t('labib.photos.group')} description={t('labib.photos.groupDesc')}>
        {PHOTO_SERVICES.map((service) => {
          const test = tests[service];
          const pending = !!test && 'pending' in test;
          const line = test && !('pending' in test) ? test : null;
          const has = now[service].hasKey;
          return (
            <div key={service} className={`${kit.row} flex flex-col gap-1`}>
              <div className="flex flex-wrap items-center gap-2">
                <bdi className={kit.rowTitle}>{PHOTO_SERVICE_NAMES[service]}</bdi>
                {has ? <kit.Badge tone="success">{t('labib.photos.keySaved')}</kit.Badge> : null}
                {has && now.use === service ? <kit.Badge tone="accent">{t('labib.photos.inUse')}</kit.Badge> : null}
                <span className="flex-1" />
                {has ? (
                  <>
                    <kit.Button size="xs" variant="secondary" loading={pending} disabled={pending} onClick={() => void check(service)}>{t(pending ? 'labib.photos.checking' : 'labib.photos.check')}</kit.Button>
                    <kit.Button size="xs" variant="ghost" onClick={() => setForm(service)}>{t('labib.photos.changeKey')}</kit.Button>
                    <kit.Button size="xs" variant="ghost" onClick={() => remove(service)}>{t('labib.photos.remove')}</kit.Button>
                  </>
                ) : form === service ? null : <kit.Button size="sm" variant="secondary" onClick={() => setForm(service)}>{t('labib.photos.addKey')}</kit.Button>}
              </div>
              <span className={kit.rowDescription}>{t(`labib.photos.${service}.desc`)}</span>
              <span aria-live="polite" className={`text-note ${line ? (line.ok ? 'text-success' : 'text-danger') : ''}`}>{line ? t(line.line) : null}</span>
              {form === service ? <KeyForm kit={kit} service={service} bridge={bridge} saving={saving} onSave={(key) => void save(service, key)} onClose={() => setForm(null)} /> : null}
            </div>
          );
        })}
      </kit.SettingsGroup>
      {ready.length ? (
        <kit.SettingsGroup>
          <kit.SettingRow title={t('labib.photos.with')} description={t('labib.photos.withDesc')}>
            <kit.Select fit aria-label={t('labib.photos.with')} value={use ?? ''} onChange={(e: { target: { value: string } }) => set({ service: (e.target.value || null) as PhotoServiceId | null })}>
              <option value="">{t(included ? 'labib.photos.useIncluded' : 'labib.photos.none')}</option>
              {ready.map((s) => <option key={s} value={s}>{PHOTO_SERVICE_NAMES[s]}</option>)}
            </kit.Select>
          </kit.SettingRow>
          {use ? (
            <kit.SettingRow title={t('labib.photos.model')} description={t('labib.photos.modelDesc')}>
              <kit.Select fit aria-label={t('labib.photos.model')} value={now[use].model === PHOTO_DEFAULT_MODEL[use] ? '' : now[use].model ?? ''}
                onChange={(e: { target: { value: string } }) => void change(bridge.call('photos.save', { service: use, model: e.target.value || null }, { errorTitle: t('labib.photos.err.change') }))}>
                {modelChoices(use, now[use].model, models[use]).map((m) => <option key={m.value} value={m.value}>{m.suggested ? t('labib.photos.modelDefault', { model: m.label }) : m.label}</option>)}
              </kit.Select>
            </kit.SettingRow>
          ) : null}
          <kit.SettingRow title={t('labib.photos.perDay')} description={t('labib.photos.perDayDesc', { today: String(now.today) })}>
            <kit.Select fit aria-label={t('labib.photos.perDay')} value={String(now.perDay)} onChange={(e: { target: { value: string } }) => set({ perDay: Number(e.target.value) })}>
              {dayChoices(now.perDay).map((n) => <option key={n} value={String(n)}>{n}</option>)}
            </kit.Select>
          </kit.SettingRow>
          <div className={`${kit.row} ${kit.rowDescription}`}>{t('labib.photos.note')}</div>
        </kit.SettingsGroup>
      ) : null}
    </>
  );
}
