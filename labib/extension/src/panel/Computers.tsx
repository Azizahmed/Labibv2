/** Which computer the panel shows, and connecting one. */
import type { CloudChoice, ComputerView, PanelState } from '../shared/types';
import type { Key } from '../shared/strings';
import { client, clock, failureText, langOf, useModel, useT, type T } from './client';
import { CodeShown } from './SignIn';
import { Button, Icon, IconButton, Page, Spinner, useNow } from './ui';

const cloudState = (t: T, c: CloudChoice): string => t(`pc.state.${['running', 'asleep', 'waking', 'stopped'].includes(c.state) ? c.state : 'other'}` as Key);

function Connecting({ s }: { s: PanelState }) {
  const t = useT();
  // one Labib began by itself is asked again, or given up for the list, as such
  const again = s.byHand ? 'connect.ask' : 'connect.home', stop = s.byHand ? 'connect.cancel' : 'connect.choose';
  const v = s.connect;
  const now = useNow(1000, v.step === 'asking');
  if (v.step === 'pairing') return <section className="card" role="status"><h2><Spinner /> {t('pc.pairing', { name: v.name })}</h2>{v.slow ? <p className="hint">{t('pc.pairing.slow')}</p> : null}<Button kind="quiet" onClick={() => void client.try(() => client.call(stop))}>{t(s.byHand ? 'cancel' : 'pc.other')}</Button></section>;
  if (v.step === 'asking') return (
    <section className="card">
      <h2>{t('pc.asking')}</h2>
      <p>{t('pc.asking.sub')}</p>
      <div className={v.ended ? 'codebox off' : 'codebox'}><CodeShown code={v.code} label={t('code.label')} /><p role="status">{v.ended ? t('wait.ended') : <><Spinner /> {t('wait.left', { time: clock(v.expiresAt - now) })}</>}</p></div>
      <div className="row">{v.ended ? <Button kind="main" onClick={() => void client.try(() => client.call(again))}>{t('wait.again')}</Button> : null}<Button kind="quiet" onClick={() => void client.try(() => client.call(stop))}>{t(s.byHand ? 'cancel' : 'pc.other')}</Button></div>
    </section>
  );
  return v.error ? <p className="err" role="alert">{failureText(langOf(s), v.error)}</p> : null;
}

function Paired({ c, s }: { c: ComputerView; s: PanelState }) {
  const t = useT();
  const route = c.active && s.conn?.phase === 'connected' ? t(`conn.${s.conn.route}` as Key) : null;
  return (
    <li className="item">
      <Icon name={c.cloud ? 'cloud' : 'pc'} size={22} />
      <div className="grow"><b dir="auto">{c.name}</b>{c.active ? <small>{route ?? t('pc.inuse')}</small> : null}</div>
      {c.active ? null : <Button onClick={() => void client.try(async () => { await client.call('computers.use', { id: c.id }); client.go({ at: 'home' }); })}>{t('pc.use')}</Button>}
      <Button kind="quiet" onClick={() => void client.try(() => client.call('computers.remove', { id: c.id }))}>{t('pc.remove')}</Button>
    </li>
  );
}

/** Signed in, and on the way to the agents: nothing to choose, unless that fails or the person wants another computer. */
export function Opening() {
  const t = useT();
  const s = useModel().state!;
  const error = s.connect.step === 'idle' ? s.connect.error ?? (s.cloud.loading ? undefined : s.cloud.error) : undefined;
  return (
    <Page title={t('pc.open')} right={<IconButton name="gear" label={t('settings')} onClick={() => client.go({ at: 'settings' })} />}>
      {s.connect.step !== 'idle' ? <Connecting s={s} /> : error ? (
        <section className="card"><p className="err" role="alert">{failureText(langOf(s), error)}</p>
          <div className="row"><Button kind="main" onClick={() => void client.try(() => client.call('connect.home'))}>{t('retry')}</Button><Button kind="quiet" onClick={() => void client.try(() => client.call('connect.choose'))}>{t('pc.other')}</Button></div>
        </section>
      ) : <p className="empty" role="status"><Spinner /></p>}
    </Page>
  );
}

export function Computers({ first }: { first?: boolean }) {
  const t = useT();
  const s = useModel().state!;
  const busy = s.connect.step !== 'idle';
  const cloud = s.cloud.items.filter((c) => !c.pairedId);
  return (
    <Page title={t(first ? 'pc.title' : 'pc.list')} {...(first ? { right: <IconButton name="gear" label={t('settings')} onClick={() => client.go({ at: 'settings' })} /> } : { onBack: () => client.go({ at: 'home' }) })}>
      {first ? <p className="sub">{t('pc.sub')}</p> : null}
      <Connecting s={s} />
      {s.computers.length ? <ul className="list">{s.computers.map((c) => <Paired key={c.id} c={c} s={s} />)}</ul> : null}
      {busy ? null : <>
        {first ? null : <h2 className="over">{t('pc.add')}</h2>}
        <ul className="list">
          <li className="item"><Icon name="pc" size={22} /><div className="grow"><b>{t('pc.mine')}</b><small>{t('pc.mine.sub')}</small></div><Button kind={first ? 'main' : 'plain'} onClick={() => void client.try(() => client.call('connect.ask'))}>{t('pc.connect')}</Button></li>
          {cloud.map((c) => <li key={c.key} className="item"><Icon name="cloud" size={22} /><div className="grow"><b dir="auto">{c.name}</b><small>{t('pc.cloud')}, {cloudState(t, c)}</small></div><Button disabled={!c.ready} onClick={() => void client.try(() => client.call('connect.cloud', { key: c.key }))}>{t('pc.connect')}</Button></li>)}
        </ul>
        {s.cloud.loading ? <p className="hint"><Spinner /></p> : s.cloud.error ? <p className="hint">{failureText(langOf(s), s.cloud.error)} <button type="button" className="link inline" onClick={() => void client.try(() => client.call('cloud.refresh'))}>{t('retry')}</button></p> : s.cloud.items.length ? null : <p className="hint">{t('pc.cloud.none')}</p>}
      </>}
    </Page>
  );
}

/** One line under the header while the connection isn't there. */
export function ConnLine() {
  const t = useT();
  const s = useModel().state!;
  const c = s.conn;
  const name = s.computers.find((x) => x.active)?.name ?? '';
  if (!c || c.phase === 'connected' || c.phase === 'none') return null;
  const wait = c.phase === 'finding' || c.phase === 'connecting' || c.phase === 'reconnecting';
  return <div className="conn" role="status">{wait ? <Spinner /> : null}<span>{t(`conn.${c.phase}`, { name })}</span>{c.phase === 'offline' || c.phase === 'reconnecting' ? <button type="button" className="link inline" onClick={() => void client.try(() => client.call('computers.retry'))}>{t('retry')}</button> : c.phase === 'unauthorized' ? <button type="button" className="link inline" onClick={() => client.go({ at: 'computers' })}>{t('pc.connect')}</button> : null}</div>;
}
