/**
 * LABIB: Settings › Computer use while the agents work in the cloud: they use the apps on the person's own computer and no
 * other (the owner, 2027-01-01). The switch makes this computer's link (`macLink.create {for: 'computer'}`, here) and hands
 * it to the cloud computer (`pcUse.link`, there); off takes it back on both. The rows under it are this computer's own
 * settings, since the steps are done here. On the web, and for a team, there is nothing to switch: a line says so.
 */
import { useCallback, useEffect, useState } from 'react';
import type { ComputerStatus, MacLinkStatus, PcUseStatus, Settings } from '@appubot/protocol';
import { iso } from '@labib/ui/appWords';
import { Button, Spinner, Switch, cn } from '../../../components/ui';
import { errorMessage, localGateway } from '../../../lib/gateway';
import { t } from '../../../lib/i18n';
import { useMacName } from '../../../lib/macName';
import { COMPUTER_USE, IS_MAC, IS_WEB, PLATFORM } from '../../../lib/platform';
import { cloudClientReady, useCloudLink } from '../../cloud/cloudClient';
import { useThisComputer } from '../../cloud/thisComputer';
import { WORK_IN_BACKGROUND_TITLE } from '../nav';
import { here, st, titleWords } from '../settingsWords';
import { SETTINGS_ROW, SettingRow, SettingsGroup } from './shared';

const isOld = (e: unknown): boolean => /unknown[_ ]method/i.test(errorMessage(e));
const NOTE = cn(SETTINGS_ROW, 'text-copy leading-snug text-muted');
const WARN = cn(SETTINGS_ROW, 'text-copy leading-snug text-fg');

interface Seen { here: MacLinkStatus | null; there: PcUseStatus; computer: Settings['computer'] | null; status: ComputerStatus | null }

export function PcControlGroup() {
  const team = useCloudLink((s) => s.team);
  const target = useThisComputer();
  const pcName = useMacName();
  const [seen, setSeen] = useState<Seen | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<{ ok: boolean; text: string } | null>(null);
  const there = useCallback(() => cloudClientReady(team ?? undefined), [team]);
  /** this window is on a computer that has apps to use */
  const able = !IS_WEB && COMPUTER_USE;

  const load = useCallback(async () => {
    try {
      const cloud = await there();
      const [linked, link, settings, status] = await Promise.all([
        cloud.call('pcUse.status', {}),
        able ? localGateway().call('macLink.status', {}) : null,
        able ? localGateway().call('settings.get', {}) : null,
        able ? localGateway().call('computer.status', {}) : null,
      ]);
      setSeen({ here: link, there: linked, computer: settings?.computer ?? null, status });
    } catch (e) {
      setError(isOld(e) ? st('cu.pc.old') : errorMessage(e));
    }
  }, [there, able]);
  useEffect(() => { if (!team) void load(); }, [load, team]);

  const group = (body: React.ReactNode) => <SettingsGroup title="Your own computer" description={st('cu.pc.groupDesc')}>{body}</SettingsGroup>;
  if (team) return group(<div className={NOTE}>{st('cu.pc.team')}</div>);

  const linked = seen?.there.linked;
  const on = !!linked && linked.linkId === seen?.here?.computer?.id;
  if (!able) {
    return group(<div className={NOTE}>{error || (!seen ? <Spinner size={13} /> : linked ? st('cu.pc.webOn', { name: iso(linked.name) }) : st('cu.pc.web'))}</div>);
  }

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setAnswer(null);
    try { await fn(); } catch (e) { setError(isOld(e) ? st('cu.pc.old') : st('cu.pc.failed', { error: errorMessage(e) })); } finally { setBusy(false); void load(); }
  };
  const turnOn = () => act(async () => {
    const pc = localGateway();
    const cloud = await there();
    await cloud.call('pcUse.status', {}); // an older cloud computer says so before anything is made here
    const grant = await pc.call('macLink.create', { name: target.cap, for: 'computer' });
    try {
      await cloud.call('pcUse.link', { linkId: grant.id, token: grant.token, connectId: grant.connectId, connectKey: grant.connectKey, name: pcName, platform: PLATFORM });
    } catch (e) {
      await pc.call('macLink.revoke', { id: grant.id }).catch(() => undefined);
      throw e;
    }
    // the switch for every agent, on both: off on either, this one would do nothing
    for (const g of [pc, cloud]) {
      const { computer } = await g.call('settings.get', {});
      if (!computer.enabled) await g.call('settings.update', { computer: { ...computer, enabled: true } });
    }
  });
  const turnOff = () => act(async () => {
    const id = seen?.here?.computer?.id;
    // this computer first: it is what the agents reach
    if (id) await localGateway().call('macLink.revoke', { id });
    await (await there()).call('pcUse.unlink', {}).catch(() => undefined);
  });
  const set = (patch: Partial<Settings['computer']>) => act(async () => {
    const { computer } = await localGateway().call('settings.get', {});
    await localGateway().call('settings.update', { computer: { ...computer, ...patch } });
  });
  const check = () => act(async () => {
    const res = await (await there()).call('pcUse.check', {}, { timeoutMs: 45_000 });
    setAnswer(res.ok ? { ok: true, text: st('cu.pc.reached', { name: iso(res.name ?? pcName) }) } : { ok: false, text: res.error ?? st('cu.pc.noAnswer') });
  });
  const c = seen?.computer;
  const p = seen?.status?.permissions;
  const missing = IS_MAC && !!p && !(p.accessibility && p.screenRecording);

  return group(
    <>
      {error ? <div role="alert" className={WARN}>{error}</div> : null}
      {!seen ? (error ? null : <div className={cn(NOTE, 'flex items-center gap-2')}><Spinner size={13} />{t('labib.app.carry.checking')}</div>) : (
        <>
          <SettingRow title="Let your agents use this computer" description={st('cu.pc.desc')}>
            <Switch checked={on} disabled={busy} onChange={(v) => void (v ? turnOn() : turnOff())} label={titleWords('Let your agents use this computer')} />
          </SettingRow>
          {linked && !on ? <div className={NOTE}>{st('cu.pc.other', { name: iso(linked.name) })}</div> : null}
          {on && seen.here?.blocked ? <div className={WARN}>{seen.here.blocked}</div> : null}
          {on && missing ? (
            <div className={cn(WARN, 'flex items-center justify-between gap-3')}>
              <span>{st('cu.permsMac')}</span>
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => void act(async () => { await localGateway().call('computer.requestPermissions', {}); })}>{st('cu.pc.allow')}</Button>
            </div>
          ) : null}
          {on && c ? (
            <>
              <SettingRow title={WORK_IN_BACKGROUND_TITLE} description={st('cu.background', here())}>
                <Switch label={titleWords(WORK_IN_BACKGROUND_TITLE)} checked={c.background} disabled={busy} onChange={(background) => void set({ background })} />
              </SettingRow>
              <SettingRow title="Show the bot's cursor" description={st(PLATFORM === 'linux' ? 'cu.cursorLinux' : 'cu.cursor')}>
                <Switch label={titleWords("Show the bot's cursor")} checked={c.agentCursor} disabled={busy} onChange={(agentCursor) => void set({ agentCursor })} />
              </SettingRow>
              <div className={cn(SETTINGS_ROW, 'flex items-center justify-between gap-3')}>
                <span role="status" className={cn('min-w-0 text-copy leading-snug', answer && !answer.ok ? 'text-fg' : 'text-muted')}>{answer?.text ?? st('cu.pc.checkLine')}</span>
                <Button size="sm" variant="ghost" disabled={busy} onClick={() => void check()}>{t('labib.app.carry.checkNow')}</Button>
              </div>
            </>
          ) : null}
        </>
      )}
    </>,
  );
}
