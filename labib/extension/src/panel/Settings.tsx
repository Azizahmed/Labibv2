/** The extension's own settings: how it looks, the sites agents may use, X, and the account. */
import { useState } from 'react';
import { X_ACCOUNT } from '@labib/brand';
import type { Settings as S, XItemView } from '../shared/types';
import { ALL_ORIGINS, X_ORIGINS } from '../shared/hosts';
import { client, clock, failureText, langOf, useModel, useT } from './client';
import { Button, Choice, Field, Page, Switch, TextInput, useNow } from './ui';

const save = (patch: Partial<S>) => client.try(() => client.call('settings.set', { patch }));

function XRow({ x }: { x: XItemView }) {
  const t = useT();
  const lang = langOf(useModel().state);
  const now = useNow(1000, x.status === 'waiting');
  const left = (x.nextAt ?? 0) - now;
  const line = x.status === 'sent' ? t('x.sent') : x.status === 'sending' ? t('x.sending') : x.status === 'failed' ? `${t('x.failed')}. ${failureText(lang, { code: x.error ?? 'failed' })}` : left > 1500 ? `${t('x.waiting')}. ${t('x.next', { time: clock(left) })}` : t('x.waiting');
  return <li className="item"><div className="grow"><b dir="auto" className="clip">{x.text}</b><small className={x.status === 'failed' ? 'bad' : ''}>{line}</small></div>{x.status === 'waiting' || x.status === 'failed' ? <><Button onClick={() => void client.try(() => client.call('x.retry', { id: x.id }))}>{t('x.retry')}</Button><Button kind="quiet" onClick={() => void client.try(() => client.call('x.cancel', { id: x.id }))}>{t('cancel')}</Button></> : null}</li>;
}

function XSettings() {
  const t = useT();
  const { state, data } = useModel();
  const x = state!.settings.x;
  const here = state!.computers.find((c) => c.active);
  const [handle, setHandle] = useState(x.handle || X_ACCOUNT.handle);
  const [botId, setBot] = useState(x.computerId === here?.id ? x.botId ?? '' : '');
  const next = (on: boolean): S['x'] => ({ on, handle, ...(botId && here ? { botId, computerId: here.id } : x.botId ? { botId: x.botId, computerId: x.computerId! } : {}) });
  const turn = async (on: boolean) => {
    if (on) {
      if (!handle.trim() || (!botId && !x.botId)) { client.toast(t('x.need')); return; }
      if (!(await chrome.permissions.request({ origins: X_ORIGINS }).catch(() => false))) { client.toast(t('ask.blocked')); return; }
    }
    await save({ x: next(on) });
  };
  return (
    <section><h2 className="over">{t('x.title')}</h2>
      <p className="hint">{t('x.sub')}</p>
      <Field label={t('x.handle')}>{(id) => <div className="at"><span aria-hidden>@</span><TextInput id={id} dir="ltr" maxLength={16} spellCheck={false} value={handle} onChange={(e) => setHandle(e.target.value.replace(/^@/, ''))} onBlur={() => { if (handle !== x.handle) void save({ x: next(x.on && !!handle.trim()) }); }} /></div>}</Field>
      <Field label={t('x.agent')}>{(id) => <select id={id} className="input" value={botId} disabled={!data.bots.length} onChange={(e) => { const b = e.target.value; setBot(b); if (b && here) void save({ x: { ...next(x.on), botId: b, computerId: here.id } }); }}><option value="">{t('x.agent.none')}</option>{data.bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</select>}</Field>
      <Switch on={x.on} label={t('x.on')} onChange={(on) => void turn(on)} />
      {state!.x.length ? <><h3 className="over">{t('x.queue')}</h3><ul className="list">{state!.x.map((i) => <XRow key={i.id} x={i} />)}</ul></> : null}
    </section>
  );
}

/** Off by itself: every site is asked about until the person says otherwise, here or on the card. */
async function allSites(on: boolean, blocked: string): Promise<void> {
  if (on && !(await chrome.permissions.request({ origins: ALL_ORIGINS }).catch(() => false))) { client.toast(blocked); return; }
  await save({ allSites: on });
}

export function Settings() {
  const t = useT();
  const s = useModel().state!;
  const a = s.account;
  return (
    <Page title={t('settings')} onBack={() => client.go({ at: 'home' })}>
      <section><h2 className="over">{t('set.look')}</h2>
        <div className="line"><span>{t('set.lang')}</span><Choice label={t('set.lang')} value={s.settings.lang ?? 'auto'} options={[{ value: 'auto', label: t('set.lang.auto') }, { value: 'ar', label: 'العربية' }, { value: 'en', label: 'English' }]} onChange={(v) => void save({ lang: v === 'auto' ? undefined : v })} /></div>
        <div className="line"><span>{t('set.theme')}</span><Choice label={t('set.theme')} value={s.settings.theme} options={(['system', 'light', 'dark'] as const).map((v) => ({ value: v, label: t(`set.theme.${v}`) }))} onChange={(theme) => void save({ theme })} /></div>
      </section>
      <section><h2 className="over">{t('set.agents')}</h2>
        <Switch on={s.settings.page} label={t('set.page')} onChange={(page) => void save({ page })} />
        <p className="hint">{t('page.on.sub')}</p>
        <Switch on={s.settings.allSites} label={t('set.all')} onChange={(on) => void allSites(on, t('ask.blocked'))} />
        <p className="hint">{t('set.all.sub')}</p>
      </section>
      <section><h2 className="over">{t('set.sites')}</h2>
        {s.settings.allSites ? null : s.sites.length ? <ul className="list">{s.sites.map((x) => <li key={x.site} className="item"><b className="grow" dir="ltr">{x.site.replace(/^https:\/\//, '')}</b><Button kind="quiet" onClick={() => void client.try(() => client.call('sites.remove', { site: x.site }))}>{t('set.sites.remove')}</Button></li>)}</ul> : <p className="hint">{t('set.sites.none')}</p>}
        <Switch on={s.settings.keepShared} label={t('set.keep')} onChange={(keepShared) => void save({ keepShared })} />
      </section>
      <XSettings />
      <section><h2 className="over">{t('set.account')}</h2>
        <div className="item"><b className="grow" dir="ltr">{a?.email ?? a?.phone}</b><Button kind="danger" onClick={() => void client.try(async () => { client.go({ at: 'home' }); await client.call('signOut'); })}>{t('set.out')}</Button></div>
        <p className="hint">{t('set.out.sub')}</p>
      </section>
      <p className="hint" dir="ltr">{chrome.runtime.getManifest().version}</p>
    </Page>
  );
}
