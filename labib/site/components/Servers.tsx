'use client';
import { useEffect, useRef, useState } from 'react';
import { ADMIN, REFUSALS, fill } from '@/lib/adminWords';
import { fmtDateTime } from '@/lib/api';
import { useDraft } from '@/lib/drafts';
import type { Call } from '@/lib/ops';
import { num, type Lang } from '@/lib/strings';
import { Sure } from './ops/Acts';
import { CodeField, CopyButton, Say, useAsk } from './ops/Records';

/** one server as the panel is told of it (labib/server/src/panel/service.ts `HostDetailLine`) */
export interface ServerItem {
  name: string; url: string; state: 'active' | 'draining' | 'removed';
  region: string; provider: string; computerDomain: string;
  reachable: boolean; computers: number | null; running: number | null; maxComputers: number | null;
  memAvailableMb: number | null; image: string | null; imagePresent: boolean | null; placed: number;
  maxCpus?: number | null; maxMemoryMb?: number | null; maxDiskGb?: number | null; diskFreeMb?: number | null;
  /** its computers' copies off the server, where a store for them is set up */
  offsite?: { of: number; good: number; oldest: number | null };
  createdAt?: number; createdBy?: string;
}

const serverPath = (name: string): string => `/v1/admin/servers/${encodeURIComponent(name)}`;
/** without this one, no server would take new computers */
const onlyTaker = (servers: ServerItem[], name: string): boolean => !servers.some((s) => s.name !== name && s.state === 'active');

/** what a press is about to do, said in place before it is done. It takes the focus; Escape or Back leaves things as they were */
function ConfirmBox({ title, back, onBack, children }: { title: string; back: string; onBack: () => void; children: React.ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { box.current?.focus(); }, []);
  return (
    <div ref={box} tabIndex={-1} role="group" aria-label={title} className="confirm-box" onKeyDown={(e) => { if (e.key === 'Escape') onBack(); }}>
      <strong>{title}</strong>
      {children}
      <button type="button" className="button button-outline button-sm" onClick={onBack}>{back}</button>
    </div>
  );
}

/**
 * The servers the computers are on: each one's state in words, whether it answers and its room; stopping and starting for
 * whoever runs them, adding and removing for an owner. `children`: what comes between the servers and the way to add one.
 */
export function Servers({ lang, servers, call, canRun, canHost, onChanged, onRead, children }: {
  lang: Lang; servers: ServerItem[]; call: Call; canRun: boolean; canHost: boolean;
  /** a server was added, stopped, started or removed: read everything again */
  onChanged: () => Promise<void>;
  /** one server was asked again: this is what it answered */
  onRead: (s: ServerItem) => void;
  children?: React.ReactNode;
}) {
  const c = ADMIN[lang];
  const { busy, said, say, ask } = useAsk(lang);
  const [asking, setAsking] = useState<{ name: string; what: 'stop' | 'remove' } | null>(null);
  /** the server something was last asked about: what came of it is said on its card, or at the top once it is gone */
  const [about, setAbout] = useState('');
  const onCard = servers.some((s) => s.name === about) ? about : '';

  const open = (name: string, what: 'stop' | 'remove'): void => { setAbout(name); say(null); setAsking({ name, what }); };
  /** back out of the box, and back to the button that opened it */
  const close = (): void => {
    if (asking) document.getElementById(`srv-${asking.what}-${asking.name}`)?.focus();
    say(null);
    setAsking(null);
  };
  const change = (name: string, state: ServerItem['state'], with_: { confirm: string; reason?: string; code?: string } = { confirm: name }): Promise<boolean> => {
    setAbout(name);
    return ask(async () => {
      await call(`${serverPath(name)}/state`, { state, ...with_ });
      setAsking(null);
      await onChanged();
      return fill(c.serverIs[state], { name });
    });
  };
  const test = (name: string): void => {
    setAbout(name);
    void ask(async () => {
      const s = await call<ServerItem>(`${serverPath(name)}/test`, {});
      onRead(s);
      say({ ok: s.reachable, text: fill(s.reachable ? c.testOk : c.testBad, { name }) });
    });
  };

  return (
    <div>
      <Say said={onCard ? null : said} />
      {servers.length === 0 ? <p className="panel-card field-hint">{c.noServers}</p> : null}
      <div className="server-grid">
        {servers.map((s) => {
          const taking = s.state === 'active';
          // why Remove can't work now, said in its place
          const stays = s.placed > 0 ? fill(c.removeBusy, { n: num(s.placed) }) : onlyTaker(servers, s.name) ? c.removeLast : '';
          const box = asking?.name === s.name ? asking.what : null;
          return (
            <article key={s.name} className="server-card" aria-labelledby={`srv-${s.name}`}>
              <div className="server-card-top">
                <div style={{ minWidth: 0 }}>
                  <h3 id={`srv-${s.name}`} className="mono" style={{ fontSize: 19 }}>{s.name}</h3>
                  <div className="field-hint mono" style={{ overflowWrap: 'anywhere' }}><bdi dir="ltr">{s.url}</bdi></div>
                </div>
                <div className="server-state">
                  <span className={s.reachable ? 'pill pill-ok' : 'pill pill-danger'}>{s.reachable ? c.reachable : c.unreachable}</span>
                  <span className={taking ? 'pill pill-neutral' : 'pill pill-warn'}>{taking ? c.active : c.draining}</span>
                </div>
              </div>
              <p className="server-room">{s.computers !== null && s.maxComputers !== null ? fill(c.room, { n: num(s.computers), max: num(s.maxComputers) }) : c.roomUnknown}</p>
              <div className="spec-list" style={{ marginBlock: 0 }}>
                <div className="spec-item"><small>{c.freeMemory}</small><strong dir="ltr">{s.memAvailableMb !== null ? `${(s.memAvailableMb / 1024).toFixed(1)} GB` : '—'}</strong></div>
                <div className="spec-item"><small>{c.freeDisk}</small><strong dir="ltr">{s.diskFreeMb != null ? `${Math.floor(s.diskFreeMb / 1024)} GB` : '—'}</strong></div>
                <div className="spec-item"><small>{c.placed}</small><strong>{num(s.placed)}</strong>{s.running !== null ? <small>{fill(c.running, { n: num(s.running) })}</small> : null}</div>
                {s.offsite ? <div className="spec-item"><small>{c.offsite}</small><strong><bdi dir="ltr">{s.offsite.good} / {s.offsite.of}</bdi></strong>{s.offsite.oldest !== null ? <small>{fill(c.offsiteOldest, { date: fmtDateTime(s.offsite.oldest, lang) })}</small> : null}</div> : null}
                <div className="spec-item"><small>{c.region}</small><strong><bdi>{s.region} · {s.provider}</bdi></strong></div>
              </div>
              <div className="field-hint">
                {c.domain}: <bdi className="mono">*.{s.computerDomain}</bdi> · {c.image}: <bdi className="mono">{s.image ?? '—'}</bdi>
                {s.imagePresent === false ? <> <span className="pill pill-danger">{c.imageMissing}</span></> : null}
              </div>
              {canRun ? (
                <div className="server-actions">
                  <button type="button" className="button button-outline button-sm" disabled={busy} onClick={() => test(s.name)}>{c.testBtn}</button>
                  <button type="button" id={`srv-stop-${s.name}`} className="button button-outline button-sm" disabled={busy} aria-expanded={taking ? box === 'stop' : undefined} onClick={() => (taking ? open(s.name, 'stop') : void change(s.name, 'active'))}>{taking ? c.drainBtn : c.activateBtn}</button>
                  {canHost && !stays ? <button type="button" id={`srv-remove-${s.name}`} className="button button-outline button-sm" disabled={busy} aria-expanded={box === 'remove'} onClick={() => open(s.name, 'remove')}>{c.removeBtn}</button> : null}
                </div>
              ) : null}
              {canHost && stays ? <p className="field-hint">{stays}</p> : null}
              {box === 'stop' && taking ? (
                <ConfirmBox title={fill(c.stopTitle, { name: s.name })} back={c.back} onBack={close}>
                  <p>{fill(c.stopBody, { n: num(s.placed) })}</p>
                  {onlyTaker(servers, s.name) ? <p className="alert alert-warn">{c.stopLast}</p> : null}
                  <button type="button" className="button button-danger button-sm" disabled={busy} onClick={() => void change(s.name, 'draining')}>{c.stopYes}</button>
                </ConfirmBox>
              ) : null}
              {box === 'remove' && !stays ? (
                <ConfirmBox title={fill(c.removeTitle, { name: s.name })} back={c.back} onBack={close}>
                  <p>{c.removeBody}</p>
                  <Sure lang={lang} confirmLabel={fill(c.confirmServer, { name: `\u2068${s.name}\u2069` })} go={c.removeYes} danger busy={busy} onGo={(b) => change(s.name, 'removed', b)} />
                </ConfirmBox>
              ) : null}
              <Say said={onCard === s.name ? said : null} />
            </article>
          );
        })}
      </div>

      {children}

      {canHost ? <AddServer lang={lang} call={call} onChanged={onChanged} /> : canRun ? <p className="panel-card field-hint">{REFUSALS.hostOwner![lang]}</p> : null}
    </div>
  );
}

const NEW_SERVER = { name: 'host2', url: 'https://host2.labib.bot', token: '', domain: 'host2.c.labib.bot', region: 'riyadh-1', provider: 'hostinger', skipProbe: false };
interface Enrol { command: string; expiresAt: number; hostName: string }

/** a new server, by its hostd's address or by one command run on it. The owner's, with a code from their authenticator */
function AddServer({ lang, call, onChanged }: { lang: Lang; call: Call; onChanged: () => Promise<void> }) {
  const c = ADMIN[lang];
  const { busy, said, ask } = useAsk(lang);
  const [mode, setMode] = useState<'direct' | 'enrol'>('direct');
  // what is typed is kept while another section is looked at; the code is good once, so it isn't
  const [form, setForm, forget] = useDraft('server:new', NEW_SERVER);
  const [code, setCode] = useState('');
  const [enrol, setEnrol] = useState<Enrol | null>(null);
  const direct = mode === 'direct';

  const named = (value: string): void => {
    const name = value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 30);
    setForm({ ...form, name, ...(name ? { url: `https://${name}.labib.bot`, domain: `${name}.c.labib.bot` } : {}) });
  };
  const add = (e: React.FormEvent): void => {
    e.preventDefault();
    void ask(async () => {
      const what = { name: form.name, region: form.region, provider: form.provider, computerDomain: form.domain, code };
      if (!direct) {
        const r = await call<Enrol>('/v1/admin/servers/enrol-token', what);
        setEnrol(r);
        return fill(c.enrolReady, { name: r.hostName });
      }
      const r = await call<{ host: ServerItem; probeError?: string }>('/v1/admin/servers', { ...what, url: form.url, token: form.token, skipProbe: form.skipProbe });
      forget();
      await onChanged();
      return `${fill(r.host.state === 'active' ? c.added : c.addedWaiting, { name: r.host.name })}${r.probeError ? ` ${fill(c.addedNote, { why: r.probeError })}` : ''}`;
    }).finally(() => setCode(''));
  };
  const field = (id: string, label: string, key: 'url' | 'token' | 'domain' | 'region' | 'provider' | 'name', more: React.InputHTMLAttributes<HTMLInputElement> = {}) => (
    <div className="field"><label htmlFor={id}>{label}</label><input id={id} dir="ltr" autoComplete="off" value={form[key]} onChange={(e) => (key === 'name' ? named(e.target.value) : setForm({ ...form, [key]: e.target.value }))} {...more} /></div>
  );

  return (
    <div className="panel-card">
      <div className="panel-card-head"><div><h2>{c.addServerTitle}</h2><p className="field-hint" style={{ marginTop: 4 }}>{c.addServerSub}</p></div></div>
      <div className="auth-tabs" role="group" aria-label={c.addServerTitle} style={{ maxWidth: 540 }}>
        {(['direct', 'enrol'] as const).map((k) => <button key={k} type="button" className="auth-tab" aria-selected={mode === k} aria-pressed={mode === k} onClick={() => setMode(k)}>{k === 'direct' ? c.modeDirect : c.modeEnrol}</button>)}
      </div>
      <form onSubmit={add}>
        <div className="panel-grid-2">
          {field('srv-name', c.hostName, 'name', { required: true, placeholder: 'host2' })}
          {field('srv-dom', c.computerDomain, 'domain', { required: true, placeholder: 'host2.c.labib.bot' })}
          {field('srv-region', c.region, 'region', { placeholder: 'riyadh-1' })}
          {field('srv-prov', c.provider, 'provider', { placeholder: 'hostinger' })}
          {direct ? field('srv-url', c.hostUrl, 'url', { type: 'url', required: true, placeholder: 'https://host2.labib.bot' }) : null}
          {direct ? field('srv-tok', c.hostToken, 'token', { type: 'password', required: true, minLength: 32 }) : null}
          <CodeField lang={lang} value={code} set={setCode} />
        </div>
        {direct ? <label className="check"><input type="checkbox" checked={form.skipProbe} onChange={(e) => setForm({ ...form, skipProbe: e.target.checked })} />{c.skipProbe}</label> : null}
        <div className="alert alert-warn">
          <strong>{c.dnsTitle}</strong>
          <div className="mono" dir="ltr" style={{ marginTop: 6, overflowWrap: 'anywhere' }}>A &nbsp;{form.name || 'host2'}.labib.bot &nbsp;→ &lt;VPS_IP&gt;<br />A &nbsp;*.{form.domain || 'host2.c.labib.bot'} &nbsp;→ &lt;VPS_IP&gt;</div>
        </div>
        <Say said={said} />
        <button type="submit" className="button" style={{ whiteSpace: 'normal' }} disabled={busy}>{direct ? c.addBtn : c.enrolBtn}</button>
      </form>
      {enrol ? (
        <div style={{ marginTop: 20 }}>
          <strong>{fill(c.enrolFor, { name: enrol.hostName })}</strong>
          <pre className="code-box" style={{ marginBlock: '10px 8px' }}>{enrol.command}</pre>
          <CopyButton lang={lang} text={enrol.command} />
          <p className="field-hint" style={{ marginTop: 6 }}>{fill(c.enrolUntil, { date: fmtDateTime(enrol.expiresAt, lang) })}</p>
        </div>
      ) : null}
    </div>
  );
}
