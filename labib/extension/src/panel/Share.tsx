/** Sharing tabs with an agent, seeing what is shared, and answering what it asks. */
import { useEffect, useState } from 'react';
import type { Ask, AskAnswer, SharedView } from '../shared/types';
import { hostPattern, isWebPage } from '../shared/hosts';
import type { Key } from '../shared/strings';
import { client, useModel, useT } from './client';
import { Button, Face, Icon, Sheet, Switch } from './ui';

interface OpenTab { id: number; title: string; icon?: string; host: string; active: boolean }
async function openTabs(): Promise<OpenTab[]> {
  const win = await chrome.windows.getCurrent();
  const all = (await chrome.tabs.query({ windowType: 'normal' })).filter((t) => t.id !== undefined && isWebPage(t.url));
  return all.map((t) => ({ id: t.id!, title: t.title ?? '', ...(t.favIconUrl?.startsWith('data:') ? { icon: t.favIconUrl } : {}), host: new URL(t.url!).host, active: !!t.active && t.windowId === win.id })).sort((a, b) => Number(b.active) - Number(a.active));
}

export function ShareSheet({ botId, threadId, name, onClose }: { botId: string; threadId?: string; name: string; onClose: () => void }) {
  const t = useT();
  const { state } = useModel();
  const [tabs, setTabs] = useState<OpenTab[] | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  useEffect(() => {
    let first = true;
    const read = () => void openTabs().then((all) => { setTabs(all); if (first) { first = false; const now = all.find((x) => x.active); if (now) setPicked(new Set([now.id])); } });
    read();
    chrome.tabs.onUpdated.addListener(read); chrome.tabs.onRemoved.addListener(read);
    return () => { chrome.tabs.onUpdated.removeListener(read); chrome.tabs.onRemoved.removeListener(read); };
  }, []);
  const mine = new Set(state!.shared.filter((s) => s.botId === botId && !s.auto).map((s) => s.tabId));
  const row = (x: OpenTab) => <li key={x.id}><label className="tabrow"><input type="checkbox" checked={mine.has(x.id) || picked.has(x.id)} disabled={mine.has(x.id)} onChange={(e) => setPicked((p) => { const n = new Set(p); if (e.target.checked) n.add(x.id); else n.delete(x.id); return n; })} />{x.icon ? <img src={x.icon} alt="" /> : <Icon name="tab" size={16} />}<span className="grow"><b dir="auto">{x.title || x.host}</b><small dir="ltr">{x.host}</small></span></label></li>;
  const chosen = [...picked].filter((id) => !mine.has(id) && tabs?.some((x) => x.id === id));
  const share = async () => { const ok = await client.try(async () => { await client.call('share.start', { tabIds: chosen, botId, ...(threadId ? { threadId } : {}) }); return true; }); if (ok) onClose(); };
  return (
    <Sheet title={t('share.title', { name })} onClose={onClose}>
      <p className="hint">{t('share.sub')}</p>
      {tabs && !tabs.length ? <p className="empty">{t('share.none')}</p> : null}
      {tabs?.some((x) => x.active) ? <><h3 className="over">{t('share.this')}</h3><ul className="tabs">{tabs.filter((x) => x.active).map(row)}</ul></> : null}
      {tabs?.some((x) => !x.active) ? <><h3 className="over">{t('share.others')}</h3><ul className="tabs">{tabs.filter((x) => !x.active).map(row)}</ul></> : null}
      <div className="row end"><Button kind="main" disabled={!chosen.length} onClick={() => void share()}>{t('share.go')}</Button></div>
    </Sheet>
  );
}

function SharedRow({ s }: { s: SharedView }) {
  const t = useT();
  const { data } = useModel();
  const [open, setOpen] = useState(false);
  const host = (() => { try { return new URL(s.url).host; } catch { return ''; } })();
  return (
    <li className={s.working ? 'live' : ''}>
      <div className="shared">
        <Face bot={data.bots.find((b) => b.id === s.botId)} size={26} working={s.working} />
        <button type="button" className="grow" aria-expanded={open} onClick={() => setOpen(!open)}><b>{t(s.working ? 'share.working' : 'share.shared', { name: s.botName })}</b><small dir="auto">{s.title || host}</small></button>
        <Button kind="danger" onClick={() => void client.try(() => client.call('share.stop', { tabId: s.tabId }))}>{t('share.stop')}</Button>
      </div>
      {open ? <div className="more"><Switch on={s.keep} label={t('share.keep')} onChange={(keep) => void client.try(() => client.call('share.keep', { tabId: s.tabId, keep }))} /><button type="button" className="link" onClick={() => void client.try(() => client.call('share.show', { tabId: s.tabId }))}>{t('share.show')}</button></div> : null}
    </li>
  );
}
/** Under everything the panel shows, for as long as anything is shared. */
export function SharedBar() {
  const t = useT();
  const { state } = useModel();
  const all = state?.shared ?? [];
  if (!all.length) return null;
  // the pages that went with a message rest in one line; one an agent works in has its own
  const shown = all.filter((s) => !s.auto || s.working), resting = all.length - shown.length;
  return <section className="sharedbar" aria-label={t('share.stop')}>{resting ? <div className="resting"><span className="grow">{t(resting === 1 ? 'share.resting.one' : 'share.resting', { n: resting })}</span>{shown.length ? null : <button type="button" className="link danger" onClick={() => void client.try(() => client.call('share.stop', {}))}>{t('share.stop')}</button>}</div> : null}<ul>{shown.map((s) => <SharedRow key={s.tabId} s={s} />)}</ul>{all.length > 1 && shown.length ? <button type="button" className="link danger" onClick={() => void client.try(() => client.call('share.stop', {}))}>{t('share.stop.all')}</button> : null}</section>;
}

function AskCard({ a, more }: { a: Ask; more: number }) {
  const t = useT();
  const { data, state } = useModel();
  const [busy, setBusy] = useState<AskAnswer | null>(null);
  const host = (() => { try { return new URL(a.site).host; } catch { return a.site; } })();
  const answer = async (x: AskAnswer) => {
    setBusy(x);
    try {
      if (a.kind === 'site' && x !== 'deny') {
        // Chrome asks in its own words too, and only inside this press
        const ok = await chrome.permissions.request({ origins: [hostPattern(a.site)] }).catch(() => false);
        if (!ok) { client.toast(t('ask.blocked')); return; }
      }
      await client.call('ask.answer', { id: a.id, answer: x });
    } catch (e) { if ((e as { code?: string }).code !== 'ask_gone') client.say(e); } finally { setBusy(null); }
  };
  const everywhere = async () => {
    setBusy('always');
    try {
      // the person closed this site to Labib in the browser itself
      const ok = await chrome.permissions.request({ origins: [hostPattern(a.site)] }).catch(() => false);
      if (!ok) { client.toast(t('ask.blocked')); return; }
      await client.call('settings.set', { patch: { askSites: false } });
      await client.call('ask.answer', { id: a.id, answer: 'once' });
    } catch (e) { if ((e as { code?: string }).code !== 'ask_gone') client.say(e); } finally { setBusy(null); }
  };
  const words: Key = a.kind === 'site' ? 'ask.site' : `ask.${a.what}`;
  return (
    <section className="askcard" role="alertdialog" aria-labelledby={`${a.id}-t`} aria-describedby={`${a.id}-d`}>
      <header><Face bot={data.bots.find((b) => b.id === a.botId)} size={34} waiting /><div className="grow"><h2 id={`${a.id}-t`}>{t(words, { name: a.botName })}</h2><p dir={a.kind === 'site' ? 'ltr' : undefined} className={a.kind === 'site' ? 'site' : 'where'}>{a.kind === 'site' ? <><Icon name={a.site.startsWith('https:') ? 'lock' : 'tab'} size={14} />{host}</> : t('ask.where', { label: a.label, site: host })}</p></div>{more ? <small className="count">+{more}</small> : null}</header>
      <p id={`${a.id}-d`} className="hint">{t(a.kind === 'site' ? 'ask.site.sub' : 'ask.always.asks')}</p>
      {a.kind === 'site' ? <div className="stack"><Button kind="main" busy={busy === 'once'} disabled={!!busy} onClick={() => void answer('once')}>{t('ask.once')} <small>{t('ask.once.sub')}</small></Button><Button busy={busy === 'always'} disabled={!!busy} onClick={() => void answer('always')}>{t('ask.always')}</Button><Button kind="quiet" disabled={!!busy} onClick={() => void answer('deny')}>{t('ask.deny')}</Button>{state!.settings.askSites ? <button type="button" className="link" disabled={!!busy} onClick={() => void everywhere()}>{t('ask.all')}</button> : null}</div>
        : <div className="row"><Button kind="main" busy={busy === 'once'} disabled={!!busy} onClick={() => void answer('once')}>{t('ask.yes')}</Button><Button kind="quiet" disabled={!!busy} onClick={() => void answer('deny')}>{t('ask.deny')}</Button></div>}
      {a.tabId < 0 ? null : <button type="button" className="link danger" onClick={() => void client.try(() => client.call('share.stop', { tabId: a.tabId }))}>{t('share.stop')}</button>}
    </section>
  );
}
export function Asks() {
  const { state } = useModel();
  const a = state?.asks[0];
  return a ? <div className="asks"><AskCard key={a.id} a={a} more={state!.asks.length - 1} /></div> : null;
}
