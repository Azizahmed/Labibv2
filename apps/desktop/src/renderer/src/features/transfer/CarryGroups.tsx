/**
 * Settings › Transfer, beside the bots: what else this Mac hands the AppuBot computer on screen (protocol `carry.ts`).
 *
 *  - `VaultCarryGroup`: this Mac's Vault items, saved there (`vaultCarryPlan.ts`). This Mac opens each picked secret
 *    (`vault.reveal`, its own window only) and the other computer seals it with its own key; a computer whose Vault
 *    can't seal yet gets nothing.
 *  - `GitCarryGroup`: the name and email git signs commits with and the GitHub sign-in (`github.*`); the other
 *    computer makes an SSH key of its own rather than getting this Mac's.
 *  - `MacFilesGroup`: the folders on this Mac that the bots there may read while it is on (`macLink.*` here,
 *    `macFiles.*` there), and, per folder, a switch letting them save changes there (`macLink.setWritable`, off by
 *    default). A person's own AppuBot computer only, never a team's.
 *
 * Each group reads both computers itself: this Mac through `localGateway()`, the other through its own client.
 */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { VAULT_SECRETS, type GitLocal, type GitSetup, type MacFilesStatus, type MacLinkStatus, type MethodResult, type VaultItem, type VaultSecretField } from '@appubot/protocol';
import { AlertTriangle, CircleCheck, Copy, FolderOpen, X } from '../../components/ui/icons';
import { Button, Checkbox, Icon, Spinner, Switch, cn } from '../../components/ui';
import { errorMessage, localGateway, type GatewayLike } from '../../lib/gateway';
import { useMacName } from '../../lib/macName';
import { native } from '../../lib/native';
import { pushToast } from '../../lib/store';
import { cloudClientReady, useCloudLink } from '../cloud/cloudClient';
import { useCloudUpToDate, useThisComputer } from '../cloud/thisComputer';
import { useCloudLacks } from '../cloud/useCloudLacks';
import { unsealedVaultText } from '../vault/unsealedText';
import { saveVaultItems } from '../vault/vaultCarry';
import { TRANSFER_FILES_TITLE, TRANSFER_GIT_TITLE, TRANSFER_VAULT_TITLE } from '../settings/nav';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingRow, SettingsGroup } from '../settings/sections/shared';
import { carryLine, carrySave, defaultCarryPicks, planVaultCarry } from './vaultCarryPlan';
// LABIB: in the interface's language (labib.app.carry.*), names and paths kept whole
import { iso } from '@labib/ui/appWords';
import { t, tn } from '../../lib/i18n';
import { placeWords, plural } from './transferWords';
const itemsCount = (n: number): string => tn('labib.app.storage.count.items', n);

const isOld = (e: unknown): boolean => /unknown[_ ]method/i.test(errorMessage(e));
const needsRestartHere = (): string => t('labib.app.carry.restartHere'); // LABIB: Arabic
const needsUpdateThere = (): string => t('labib.app.carry.updateThere'); // LABIB: Arabic

function Note({ children, tone = 'muted' }: { children: React.ReactNode; tone?: 'muted' | 'warn' | 'ok' }) {
  return (
    <div className={cn(SETTINGS_ROW, 'flex gap-2 text-copy leading-snug', tone === 'warn' ? 'text-fg' : 'text-muted')}>
      {tone === 'warn' ? <Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0 text-attention" /> : null}
      {tone === 'ok' ? <Icon icon={CircleCheck} size={14} className="mt-0.5 shrink-0 text-success" /> : null}
      <span>{children}</span>
    </div>
  );
}

/** the other computer's client (the one on screen), by the team it belongs to */
function useThere(): () => Promise<GatewayLike> {
  const team = useCloudLink((s) => s.team);
  return useCallback(() => cloudClientReady(team ?? undefined), [team]);
}

/* ------------------------------------------------------------------ Vault */

export function VaultCarryGroup() {
  const macName = useMacName();
  const target = useThisComputer();
  const upToDate = useCloudUpToDate();
  const there = useThere();
  const cards = !useCloudLacks().vaultCards;
  const [macItems, setMac] = useState<VaultItem[] | null>(null);
  const [dst, setDst] = useState<MethodResult<'vault.list'> | null>(null);
  const [error, setError] = useState('');
  const [picked, setPicked] = useState<Set<string> | null>(null);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [brought, setBrought] = useState(0);
  const mac = iso(macName); // LABIB: Arabic
  const { target: place } = placeWords(target);

  const load = useCallback(async () => {
    setError('');
    try {
      const [m, d] = await Promise.all([localGateway().call('vault.list', {}), there().then((g) => g.call('vault.list', {}))]);
      setMac(m.items);
      setDst(d);
    } catch (e) {
      setError(t('labib.app.carry.readVaultsFailed', { error: errorMessage(e) })); // LABIB: Arabic
    }
  }, [there]);
  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => (macItems && dst ? planVaultCarry(macItems, dst.items, { cards }) : []), [macItems, dst, cards]);
  const ticks = picked ?? defaultCarryPicks(rows);
  const going = rows.filter((r) => !r.blocked && ticks.has(r.item.id));
  const toggle = (id: string) => setPicked(() => { const n = new Set(ticks); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  const run = async () => {
    if (!going.length) return;
    setError('');
    setBusy({ done: 0, total: going.length });
    try {
      const src = localGateway();
      const saves = [];
      for (const row of going) {
        const secrets: Partial<Record<VaultSecretField, string>> = {};
        for (const f of VAULT_SECRETS[row.item.kind]) {
          if (row.item.secrets.includes(f)) secrets[f] = (await src.call('vault.reveal', { id: row.item.id, field: f })).value;
        }
        saves.push(carrySave(row, secrets));
      }
      await saveVaultItems(await there(), saves, (done, total) => setBusy({ done, total }));
      setBrought(going.length);
      setPicked(null);
      await load();
    } catch (e) {
      setError(isOld(e) ? needsRestartHere() : t('labib.app.carry.bringFailed', { error: errorMessage(e) })); // LABIB: Arabic
    } finally {
      setBusy(null);
    }
  };

  return (
    <SettingsGroup
      title={TRANSFER_VAULT_TITLE}
      // LABIB: in the interface's language
      description={t('labib.app.carry.vaultDesc', { mac, target: place })}
    >
      {error ? <Note tone="warn">{error}</Note> : null}
      {!macItems || !dst ? (error ? null : <div className={cn(SETTINGS_ROW, 'flex items-center gap-2 text-copy text-muted')}><Spinner size={13} />{t('labib.app.carry.readingVaults') /* LABIB: Arabic */}</div>) : !dst.encrypted ? (
        <Note tone="warn">{unsealedVaultText(target.cap, upToDate, 'carry')}</Note>
      ) : !rows.length ? (
        <Note>{t('labib.app.carry.vaultEmpty', { mac }) /* LABIB: Arabic */}</Note>
      ) : (
        <>
          <div className="max-h-[300px] overflow-y-auto">
            {rows.map((r) => {
              const locked = !!r.blocked || !!busy;
              return (
                <label key={r.item.id} className={cn(SETTINGS_ROW, 'flex items-center gap-3', locked ? 'cursor-default' : 'cursor-pointer')}>
                  <Checkbox disabled={locked} checked={!r.blocked && ticks.has(r.item.id)} onChange={() => toggle(r.item.id)} aria-label={t('labib.app.tr.bring', { name: r.item.name }) /* LABIB: Arabic */} />
                  <div className={cn('min-w-0 flex-1', r.blocked && 'opacity-55')}>
                    <div className={cn(SETTINGS_ROW_TITLE, 'truncate')}>{r.item.name}</div>
                    <p className={cn(SETTINGS_ROW_DESCRIPTION, 'truncate')}>{carryLine(r.item)}</p>
                  </div>
                  <span className="shrink-0 text-note text-muted">
                    {r.blocked ?? (r.existing ? (ticks.has(r.item.id) ? t('labib.app.carry.replaces', { name: r.existing.name }) : t('labib.app.carry.alreadyThere')) : '') /* LABIB: Arabic */}
                  </span>
                </label>
              );
            })}
          </div>
          <div className={cn(SETTINGS_ROW, 'flex items-center justify-between gap-3')}>
            <span className="text-ui text-muted">
              {/* LABIB: in the interface's language */}
              {busy ? <span className="flex items-center gap-2"><Spinner size={13} />{t('labib.app.carry.sealing', { done: busy.done, total: busy.total })}</span>
                : brought ? <span className="flex items-center gap-2 text-fg"><Icon icon={CircleCheck} size={14} className="text-success" />{t('labib.app.carry.inVault', { items: itemsCount(brought), target: place })}</span>
                : t('labib.app.carry.picked', { items: itemsCount(going.length) })}
            </span>
            <Button size="sm" variant="primary" loading={!!busy} disabled={!going.length} onClick={() => void run()}>{t('labib.app.carry.bringItems', { items: itemsCount(going.length) })}</Button>
          </div>
        </>
      )}
    </SettingsGroup>
  );
}

/* ------------------------------------------------------------------ git and GitHub */

export function GitCarryGroup() {
  const macName = useMacName();
  const target = useThisComputer();
  const there = useThere();
  const [macGit, setMac] = useState<GitLocal | null>(null);
  const [dst, setDst] = useState<GitSetup | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState<'carry' | 'key' | null>(null);
  const mac = iso(macName); // LABIB: Arabic
  const { target: place } = placeWords(target);

  const load = useCallback(async () => {
    setError('');
    try {
      const m = await localGateway().call('github.local', {}).catch((e: unknown) => { throw new Error(isOld(e) ? needsRestartHere() : errorMessage(e)); });
      const d = await there().then((g) => g.call('github.status', {})).catch((e: unknown) => { throw new Error(isOld(e) ? needsUpdateThere() : errorMessage(e)); });
      setMac(m);
      setDst(d);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [there]);
  useEffect(() => { void load(); }, [load]);

  const carry = async () => {
    if (!macGit) return;
    setBusy('carry');
    setError('');
    try {
      const token = macGit.hasToken ? (await localGateway().call('github.localToken', {})).token : undefined;
      const g = await there();
      setDst(await g.call('github.setup', { ...(macGit.name ? { name: macGit.name } : {}), ...(macGit.email ? { email: macGit.email } : {}), ...(token ? { token } : {}) }, { timeoutMs: 60_000 }));
      pushToast({ title: t(token ? 'labib.app.carry.gitDoneToken' : 'labib.app.carry.gitDone'), level: 'success' }); // LABIB: Arabic
    } catch (e) {
      setError(t('labib.app.carry.setupFailed', { error: errorMessage(e) })); // LABIB: Arabic
    } finally {
      setBusy(null);
    }
  };
  const makeKey = async () => {
    setBusy('key');
    setError('');
    try {
      setDst(await (await there()).call('github.setup', { sshKey: true }, { timeoutMs: 60_000 }));
    } catch (e) {
      setError(t('labib.app.carry.keyFailed', { error: errorMessage(e) })); // LABIB: Arabic
    } finally {
      setBusy(null);
    }
  };
  const copyKey = async () => {
    if (!dst?.sshKey) return;
    try { await navigator.clipboard.writeText(dst.sshKey); pushToast({ title: t('labib.app.carry.keyCopied'), level: 'success' }); /* LABIB: Arabic */ } catch { /* the key is on screen to copy by hand */ }
  };

  // LABIB: in the interface's language, the name and address kept whole
  const who = (g: { name?: string; email?: string } | null) => (g?.name || g?.email ? iso([g.name, g.email && `<${g.email}>`].filter(Boolean).join(' ')) : t('labib.app.carry.notSet'));
  const nothing = macGit && !macGit.name && !macGit.email && !macGit.hasToken;

  return (
    <SettingsGroup
      title={TRANSFER_GIT_TITLE}
      // LABIB: in the interface's language
      description={t('labib.app.carry.gitDesc', { mac, target: place })}
    >
      {error ? <Note tone="warn">{error}</Note> : null}
      {!macGit || !dst ? (error ? null : <div className={cn(SETTINGS_ROW, 'flex items-center gap-2 text-copy text-muted')}><Spinner size={13} />{t('labib.app.carry.lookingGit') /* LABIB: Arabic */}</div>) : !dst.git ? (
        <Note tone="warn">{t('labib.app.carry.noGit', { target: place }) /* LABIB: Arabic */}</Note>
      ) : (
        <>
          {/* LABIB: in the interface's language */}
          <SettingRow title={t('labib.app.carry.commitName')} description={t('labib.app.carry.commitNameDesc', { mac, target: place, here: macGit.git ? who(macGit) : t('labib.app.carry.gitMissing'), there: who(dst) })} />
          <SettingRow
            title={t('labib.app.carry.signIn')}
            description={t('labib.app.carry.commitNameDesc', { mac, target: place, here: macGit.hasToken ? t(macGit.via === 'gh' ? 'labib.app.carry.foundGh' : 'labib.app.carry.foundGit') : t('labib.app.carry.noneFound'), there: dst.login ? t('labib.app.carry.signedInAs', { login: iso(dst.login) }) : t('labib.app.carry.notSignedIn') })}
          >
            <Button size="sm" variant="primary" loading={busy === 'carry'} disabled={!!busy || !!nothing} onClick={() => void carry()}>
              {t(dst.login || dst.name ? 'labib.app.carry.bringAgain' : 'labib.app.carry.bringOver') /* LABIB: Arabic */}
            </Button>
          </SettingRow>
          <SettingRow
            // LABIB: in the interface's language
            title={t('labib.app.carry.sshKey')}
            description={dst.sshKey ? t('labib.app.carry.sshKeyHas') : t('labib.app.carry.sshKeyNone', { mac, target: place })}
          >
            {dst.sshKey ? <Button size="sm" variant="ghost" icon={Copy} onClick={() => void copyKey()}>{t('labib.app.carry.copy')}</Button> : <Button size="sm" variant="ghost" loading={busy === 'key'} disabled={!!busy} onClick={() => void makeKey()}>{t('labib.app.carry.makeKey')}</Button>}
          </SettingRow>
          {dst.sshKey ? <div className={cn(SETTINGS_ROW, 'selectable break-all font-mono text-note leading-snug text-muted')}>{dst.sshKey}</div> : null}
        </>
      )}
    </SettingsGroup>
  );
}

/* ------------------------------------------------------------------ files on this Mac */

const tilde = (path: string): string => path.replace(/^\/Users\/[^/]+(?=\/|$)/, '~').replace(/^\/home\/[^/]+(?=\/|$)/, '~').replace(/^[A-Za-z]:\\Users\\[^\\]+(?=\\|$)/, '~');

export function MacFilesGroup() {
  const macName = useMacName();
  const target = useThisComputer();
  const there = useThere();
  const team = useCloudLink((s) => s.team);
  const [macLink, setMac] = useState<MacLinkStatus | null>(null);
  const [dst, setDst] = useState<MacFilesStatus | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [checked, setChecked] = useState<{ ok: boolean; text: string } | null>(null);
  const mac = iso(macName); // LABIB: Arabic
  const { target: place, Target: Place } = placeWords(target);

  const load = useCallback(async () => {
    setError('');
    try {
      const m = await localGateway().call('macLink.status', {}).catch((e: unknown) => { throw new Error(isOld(e) ? needsRestartHere() : errorMessage(e)); });
      const d = await there().then((g) => g.call('macFiles.status', {})).catch((e: unknown) => { throw new Error(isOld(e) ? needsUpdateThere() : errorMessage(e)); });
      setMac(m);
      setDst(d);
    } catch (e) {
      setError(errorMessage(e));
    }
  }, [there]);
  useEffect(() => { if (!team) void load(); }, [load, team]);

  // one person's files for a whole team's bots is nobody's intent
  if (team) return null;

  const link = macLink && dst?.linked ? macLink.links.find((l) => l.id === dst.linked!.linkId) : undefined;
  const on = !!link;
  // links this Mac gave that the computer on screen doesn't hold (given before, or to another computer)
  const others = macLink?.links.filter((l) => l.id !== link?.id) ?? [];

  const act = async (fn: () => Promise<void>) => {
    setBusy(true);
    setError('');
    setChecked(null);
    try { await fn(); } catch (e) { setError(errorMessage(e)); } finally { setBusy(false); void load(); }
  };
  const turnOn = () => act(async () => {
    const src = localGateway();
    const grant = await src.call('macLink.create', { name: target.cap });
    try {
      await (await there()).call('macFiles.link', { linkId: grant.id, token: grant.token, connectId: grant.connectId, connectKey: grant.connectKey, name: macName });
    } catch (e) {
      // the other computer didn't take it: nothing is left holding a token here
      await src.call('macLink.revoke', { id: grant.id }).catch(() => undefined);
      throw new Error(t('labib.app.carry.linkFailed', { Target: Place, error: errorMessage(e) })); // LABIB: Arabic
    }
  });
  const turnOff = () => act(async () => {
    await (await there()).call('macFiles.unlink', {}).catch(() => undefined);
    if (link) await localGateway().call('macLink.revoke', { id: link.id });
  });
  const setFolders = (folders: string[]) => act(async () => { setMac(await localGateway().call('macLink.setFolders', { folders })); });
  const setWritable = (folder: string, v: boolean) => act(async () => { setMac(await localGateway().call('macLink.setWritable', { folder, on: v })); });
  const addFolders = async () => {
    const picked = await native().pickFiles({ directories: true, multiple: true }).catch(() => [] as string[]);
    if (picked.length && macLink) await setFolders([...macLink.folders, ...picked]);
  };
  const check = async () => {
    setBusy(true);
    setChecked(null);
    try {
      const r = await (await there()).call('macFiles.check', {}, { timeoutMs: 45_000 });
      const saves = r.folders?.filter((f) => f.writable).length ?? 0;
      // LABIB: in the interface's language
      const folders = plural(r.folders?.length ?? 0, 'folder');
      setChecked(r.ok ? { ok: true, text: saves ? t('labib.app.carry.reachedSaves', { Target: Place, mac, folders, saves }) : t('labib.app.carry.reached', { Target: Place, mac, folders }) } : { ok: false, text: r.error ?? t('labib.app.carry.unreachable') });
    } catch (e) {
      setChecked({ ok: false, text: errorMessage(e) });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsGroup
      title={TRANSFER_FILES_TITLE}
      // LABIB: in the interface's language
      description={t('labib.app.carry.filesDesc', { mac, target: place })}
    >
      {error ? <Note tone="warn">{error}</Note> : null}
      {!macLink || !dst ? (error ? null : <div className={cn(SETTINGS_ROW, 'flex items-center gap-2 text-copy text-muted')}><Spinner size={13} />{t('labib.app.carry.checking') /* LABIB: Arabic */}</div>) : (
        <>
          {/* LABIB: in the interface's language */}
          <SettingRow title={t('labib.app.carry.letRead', { mac })} description={on ? t('labib.app.carry.onLine', { last: `${link?.lastUsedAt ? t('labib.app.carry.lastRead', { when: iso(new Date(link.lastUsedAt).toLocaleString()) }) : t('labib.app.carry.nothingRead')}${link?.lastSavedAt ? ` ${t('labib.app.carry.lastSaved', { name: link.lastSavedName ? iso(link.lastSavedName) : t('labib.app.tool.aFile'), when: iso(new Date(link.lastSavedAt).toLocaleString()) })}` : ''}` }) : t('labib.app.carry.off')}>
            <Switch checked={on} disabled={busy} onChange={(v) => void (v ? turnOn() : turnOff())} label={t('labib.app.carry.letRead', { mac })} />
          </SettingRow>
          {macLink.folders.length ? macLink.folders.map((f) => (
            <div key={f} className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
              <Icon icon={FolderOpen} size={15} className="shrink-0 text-muted" />
              <span className="selectable min-w-0 flex-1 truncate text-copy text-fg" title={f}>{tilde(f)}</span>
              {macLink.writable ? (
                <span className="flex shrink-0 items-center gap-2 text-ui text-muted">
                  {t('labib.app.carry.canSave') /* LABIB: Arabic */}
                  <Switch checked={macLink.writable.includes(f)} disabled={busy} onChange={(v) => void setWritable(f, v)} label={t('labib.app.carry.canSaveIn', { folder: iso(tilde(f)) })} />
                </span>
              ) : null}
              <Button size="icon-sm" variant="ghost" icon={X} aria-label={t('labib.app.carry.stopLending', { folder: iso(tilde(f)) }) /* LABIB: Arabic */} disabled={busy} onClick={() => void setFolders(macLink.folders.filter((x) => x !== f))} />
            </div>
          )) : <Note>{t(on ? 'labib.app.carry.noFoldersOn' : 'labib.app.carry.noFolders') /* LABIB: Arabic */}</Note>}
          <div className={cn(SETTINGS_ROW, 'flex flex-wrap items-center justify-between gap-3')}>
            {/* LABIB: in the interface's language */}
            <span className="text-note leading-snug text-muted">{t('labib.app.carry.neverLent')}</span>
            <span className="flex shrink-0 gap-2">
              {on ? <Button size="sm" variant="ghost" disabled={busy} onClick={() => void check()}>{t('labib.app.carry.checkNow')}</Button> : null}
              <Button size="sm" variant="ghost" icon={FolderOpen} disabled={busy} onClick={() => void addFolders()}>{t('labib.app.carry.addFolder')}</Button>
            </span>
          </div>
          {on && macLink.blocked ? <Note tone="warn">{macLink.blocked}</Note> : null}
          {checked ? <Note tone={checked.ok ? 'ok' : 'warn'}>{checked.text}</Note> : null}
          {others.map((l) => (
            <div key={l.id} className={cn(SETTINGS_ROW, 'flex items-center justify-between gap-3')}>
              {/* LABIB: in the interface's language */}
              <span className="min-w-0 text-ui text-muted">{t('labib.app.carry.alsoLent', { name: l.name, date: iso(new Date(l.createdAt).toLocaleDateString()) })}</span>
              <Button size="xs" variant="ghost" disabled={busy} onClick={() => void act(async () => { await localGateway().call('macLink.revoke', { id: l.id }); })}>{t('labib.app.carry.remove')}</Button>
            </div>
          ))}
        </>
      )}
    </SettingsGroup>
  );
}
