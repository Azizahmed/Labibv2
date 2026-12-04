/**
 * Settings › Vault › Import passwords: the logins in a CSV file a browser or password manager exported, as Vault
 * logins on the computer on screen. The file is read here, in the window (chat-core `passwordCsv.ts`), and its rows go
 * straight to that computer's Vault (`vault.saveMany`, sealed there): nothing is uploaded or kept anywhere else.
 * Logins the Vault already has (same site and username) are left alone unless their passwords are to be replaced.
 */
import { useMemo, useRef, useState } from 'react';
import {
  PASSWORD_EXPORT_STEPS, PasswordFileError, planLoginImport, readPasswordFile,
  type LoginPlanRow, type PasswordFile,
} from '@appubot/chat-core';
// LABIB: the dialog in the interface's language (labib.set.pw.*, العربية 6); chat-core's English said by settingsWords
import { keep, loginsWords, passwordErrorWords, passwordSummaryWords, st, stn } from '../settings/settingsWords';
import { t } from '../../lib/i18n';
import type { VaultItem } from '@appubot/protocol';
import { AlertTriangle, LockKeyhole, Upload } from '../../components/ui/icons';
import { Button, Checkbox, Dialog, Icon, Input, Spinner, Switch, cn } from '../../components/ui';
import { pushToast } from '../../lib/store';
import { errorMessage, gateway } from '../../lib/gateway';
import { saveVaultItems, type VaultSave } from './vaultCarry';

/** a file bigger than any passwords export isn't one */
const FILE_MAX = 8 * 1024 * 1024;

const rowKey = (r: LoginPlanRow, i: number) => `${i}:${r.login.site}:${r.login.username}`;

export function ImportPasswordsDialog({ items, where, onClose, onDone }: {
  /** the Vault as it stands (to find the logins already saved) */
  items: VaultItem[];
  /** "this Mac" / "your AppuBot computer" */
  where: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [file, setFile] = useState<PasswordFile | null>(null);
  const [fileName, setFileName] = useState('');
  const [error, setError] = useState('');
  const [off, setOff] = useState<Set<string>>(new Set());
  const [replace, setReplace] = useState(false);
  const [query, setQuery] = useState('');
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const plan = useMemo(() => (file ? planLoginImport(file.logins, items) : []), [file, items]);
  const rows = useMemo(() => plan.map((r, i) => ({ r, key: rowKey(r, i) })), [plan]);
  const picked = rows.filter(({ r, key }) => !off.has(key) && (replace || !r.existing));
  const there = plan.filter((r) => r.existing).length;
  const q = query.trim().toLowerCase();
  const shown = q ? rows.filter(({ r }) => `${r.login.name} ${r.login.site} ${r.login.username}`.toLowerCase().includes(q)) : rows;

  const read = async (f: File | undefined | null) => {
    if (!f) return;
    setError('');
    // LABIB: in the interface's language
    if (f.size > FILE_MAX) return setError(st('pw.tooLarge'));
    try {
      const parsed = readPasswordFile(await f.text());
      // LABIB: in the interface's language (العربية 6)
      if (!parsed.logins.length) return setError(st('pw.noLogins'));
      setFile(parsed);
      setFileName(f.name);
      setOff(new Set());
    } catch (e) {
      setError(e instanceof PasswordFileError ? passwordErrorWords(e.message) : st('pw.cantRead', { error: errorMessage(e) })); // LABIB: in the interface's language
    }
  };

  const run = async () => {
    const byId = new Map(items.map((i) => [i.id, i]));
    const saves: VaultSave[] = picked.map(({ r }) => {
      const ex = r.existing ? byId.get(r.existing.id) : undefined;
      // one already saved keeps its name, site and notes: only its password is replaced
      if (ex) return { id: ex.id, kind: 'login', name: ex.name, site: ex.site, username: ex.username, notes: ex.notes, secrets: { password: r.login.password } };
      return { kind: 'login', name: r.login.name, site: r.login.site || undefined, username: r.login.username || undefined, notes: r.login.notes, secrets: { password: r.login.password } };
    });
    if (!saves.length) return;
    setError('');
    setBusy({ done: 0, total: saves.length });
    try {
      await saveVaultItems(gateway(), saves, (done, total) => setBusy({ done, total }));
      pushToast({ title: st('pw.toast', { logins: loginsWords(saves.length) }), body: st('pw.toastBody'), level: 'success' }); // LABIB: in the interface's language
      onDone();
    } catch (e) {
      setError(st('pw.cantAdd', { error: errorMessage(e) })); // LABIB: in the interface's language
      setBusy(null);
    }
  };

  return (
    <Dialog
      open
      onClose={busy ? () => undefined : onClose}
      size="lg"
      title={(
        <span className="flex items-center gap-3">
          <span className="ab-pill flex size-9 shrink-0 items-center justify-center rounded-control-lg bg-accent-soft text-accent-strong"><Icon icon={LockKeyhole} size={18} /></span>
          {st('vault.importPasswords') /* LABIB: in the interface's language */}
        </span>
      )}
      description={st('pw.desc', { computer: where })}
      footer={file ? (
        <>
          {/* LABIB: in the interface's language (العربية 6) */}
          <Button variant="ghost" disabled={!!busy} onClick={() => { setFile(null); setError(''); }}>{st('pw.another')}</Button>
          <Button variant="primary" loading={!!busy} disabled={!picked.length} onClick={() => void run()}>
            {/* LABIB: in the interface's language (العربية 6) */}
            {busy ? st('pw.adding', { done: busy.done, total: busy.total }) : stn('pw.add', picked.length)}
          </Button>
        </>
      // LABIB: in the interface's language (العربية 6)
      ) : <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>}
    >
      <input ref={input} type="file" accept=".csv,text/csv,text/plain" hidden onChange={(e) => { void read(e.target.files?.[0]); e.target.value = ''; }} />
      {!file ? (
        <div className="flex flex-col gap-4">
          <button
            type="button"
            onClick={() => input.current?.click()}
            onDragOver={(e) => { e.preventDefault(); setOver(true); }}
            onDragLeave={() => setOver(false)}
            onDrop={(e) => { e.preventDefault(); setOver(false); void read(e.dataTransfer.files[0]); }}
            className={cn(
              'flex flex-col items-center gap-2 rounded-card border border-dashed px-6 py-8 text-center transition-colors focus-visible:outline-none',
              over ? 'border-[var(--ab-accent)] bg-accent-soft' : 'border-[var(--ab-hairline)] hover:bg-surface-2',
            )}
          >
            <Icon icon={Upload} size={20} className="text-muted" />
            {/* LABIB: in the interface's language; each app's own menu path kept as the app says it, left to right */}
            <span className="text-copy font-medium text-fg">{st('pw.choose')}</span>
            <span className="text-ui text-muted">{st('pw.drop', { ext: keep('.csv') })}</span>
          </button>
          <div className="flex flex-col gap-2">
            {/* LABIB: in the interface's language (العربية 6) */}
            <div className="text-ui font-medium text-fg">{st('pw.where')}</div>
            <ul className="flex flex-col gap-1.5">
              {PASSWORD_EXPORT_STEPS.map((s) => (
                // LABIB: in the interface's language (العربية 6)
                <li key={s.app} className="text-ui leading-snug text-muted"><span className="text-fg">{s.app === '1Password, Bitwarden, others' ? st('pw.others') : s.app}:</span> <bdi dir="ltr">{s.steps}</bdi></li>
              ))}
            </ul>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-copy font-medium text-fg">{fileName}</div>
              {/* LABIB: in the interface's language */}
              <div className="text-ui text-muted">{passwordSummaryWords(file, plan)}</div>
            </div>
            <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t('common.search')} className="h-8 w-44 shrink-0 text-copy" spellCheck={false} dir="auto" />
          </div>
          {there ? (
            <label className="ab-pill flex cursor-pointer items-center justify-between gap-3 rounded-control-lg border border-[var(--ab-hairline)] px-3.5 py-2.5">
              {/* LABIB: in the interface's language */}
              <span className="text-copy text-fg">{st('pw.replace', { count: there.toLocaleString('en-US') })}</span>
              <Switch checked={replace} disabled={!!busy} onChange={setReplace} label={st('pw.replaceLabel')} />
            </label>
          ) : null}
          <div className="max-h-[320px] overflow-y-auto rounded-card border border-[var(--ab-hairline)]">
            {shown.length ? shown.map(({ r, key }) => {
              const skipped = !!r.existing && !replace;
              return (
                <label key={key} className={cn('flex items-center gap-3 border-b border-[var(--ab-hairline)] px-3.5 py-2 last:border-b-0', skipped || busy ? 'cursor-default' : 'cursor-pointer')}>
                  <Checkbox disabled={skipped || !!busy}
                    checked={!skipped && !off.has(key)}
                    onChange={() => setOff((s) => { const n = new Set(s); if (n.has(key)) n.delete(key); else n.add(key); return n; })}
                  />
                  <span className={cn('min-w-0 flex-1', skipped && 'opacity-55')}>
                    <span className="block truncate text-copy text-fg">{r.login.name}</span>
                    {/* LABIB: in the interface's language */}
                    <span className="block truncate text-note text-muted">{[r.login.site, r.login.username].filter(Boolean).join(' · ') || st('pw.noSite')}</span>
                  </span>
                  {r.existing ? <span className="shrink-0 text-note text-muted">{st(replace ? 'pw.replaced' : 'pw.already')}</span> : null}
                </label>
              );
            }) : <div className="px-3.5 py-6 text-center text-copy text-muted">{st('pw.noMatch', { query: keep(query.trim()) })}</div>}
          </div>
          <div className="flex items-center justify-between gap-3 text-ui text-muted">
            {/* LABIB: in the interface's language */}
            <span>{busy ? <span className="flex items-center gap-2"><Spinner size={13} />{st('pw.sealing')}</span> : stn('pw.picked', picked.length)}</span>
            {!busy ? (
              <span className="flex gap-3">
                {/* LABIB: in the interface's language (العربية 6) */}
                <button type="button" className="hover:text-fg" onClick={() => setOff(new Set())}>{st('pw.selectAll')}</button>
                <button type="button" className="hover:text-fg" onClick={() => setOff(new Set(rows.map((x) => x.key)))}>{st('pw.selectNone')}</button>
              </span>
            ) : null}
          </div>
        </div>
      )}
      {error ? <p className="selectable mt-3 flex gap-2 text-ui leading-snug text-danger"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span>{error}</span></p> : null}
    </Dialog>
  );
}
