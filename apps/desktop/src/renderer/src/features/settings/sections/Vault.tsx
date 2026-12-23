import { useCallback, useEffect, useState } from 'react';
import { VAULT_SECRETS, cardBrand, type MethodParams, type VaultContact, type VaultItem, type VaultKind, type VaultSecretField } from '@appubot/protocol';
import { ChevronDown, Contact, CreditCard, Eye, EyeOff, KeyRound, LockKeyhole, ShieldAlert, ShieldCheck, Upload, type LucideIcon } from '../../../components/ui/icons';
import { Badge, Button, Dialog, Field, Icon, Input, Menu, Textarea, cn } from '../../../components/ui';
import { Segmented } from '@labib/ui/segmented'; // LABIB: the app's one bar for a row of choices (wave 4)
import { call } from '../../../lib/actions';
import { useCloudUpToDate, useThisComputer } from '../../cloud/thisComputer';
import { VAULT_TITLE, settingAnchorId } from '../nav';
import { useCloudLacks } from '../../cloud/useCloudLacks';
import { ImportPasswordsDialog } from '../../vault/ImportPasswordsDialog';
import { PasswordManagersGroup } from '../../vault/PasswordManagers';
import { unsealedVaultText } from '../../vault/unsealedText';
import { DeleteButton } from '../../../components/rare/DeleteButton';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingsCard, SettingsEmptyState, SectionLoading } from './shared';
// LABIB: the page in the interface's language (labib.set.vault.*, العربية 6)
import { computerCap, computerName, keep, st } from '../settingsWords';
import { t } from '../../../lib/i18n';

/*
 * Settings › Vault: logins, cards, contact info and API keys every bot can use without seeing the secrets (core
 * `VaultService`: AppuBot types passwords and card details into the window itself, API keys go to a private file the
 * bot reads). The list filters by kind; an item opens in its editor, where a saved secret only shows on request.
 */

// LABIB: each kind's words read as they are shown (labib.set.vault.kind.<kind>, .one.<kind>)
const KINDS: { kind: VaultKind; readonly label: string; readonly one: string; icon: LucideIcon }[] = (
  [['login', LockKeyhole], ['card', CreditCard], ['contact', Contact], ['apiKey', KeyRound]] as const
).map(([kind, icon]) => ({ kind, icon, get label() { return st(`vault.kind.${kind}`); }, get one() { return st(`vault.one.${kind}`); } }));
const kindOf = (k: VaultKind) => KINDS.find((x) => x.kind === k)!;

/** The line under an item's name: what it's for, never a secret. */
function itemLine(i: VaultItem): string {
  const c = i.contact;
  const parts = i.kind === 'login' ? [i.site, i.username]
    // LABIB: in the interface's language, a card's digits and date kept whole
    : i.kind === 'card' ? [i.brand, i.hint && st('vault.ending', { hint: keep(i.hint) }), i.expiry && st('vault.expires', { date: keep(i.expiry) })]
    : i.kind === 'apiKey' ? [i.envName, i.hint && keep(`…${i.hint}`)]
    : [c?.email, c?.phone, [c?.city, c?.country].filter(Boolean).join(t('labib.app.list.comma'))];
  return parts.filter(Boolean).join(' · ') || kindOf(i.kind).one;
}

// LABIB: exported for vaultLocked.test.ts (#81)
export function ItemRow({ item, onOpen, onRemove }: { item: VaultItem; onOpen: () => void; onRemove: () => void }) {
  return (
    <div className={cn(SETTINGS_ROW, 'group flex items-center gap-3')}>
      {/* LABIB: the row's text on the side the page starts */}
      <button type="button" onClick={onOpen} className="flex min-w-0 flex-1 items-center gap-3 text-start focus-visible:outline-none">
        <span className="ab-pill squircle flex size-[34px] shrink-0 items-center justify-center rounded-control bg-surface-2 text-fg-2">
          <Icon icon={kindOf(item.kind).icon} size={16} />
        </span>
        <span className="min-w-0">
          <span className={cn('block truncate', SETTINGS_ROW_TITLE)}>{item.name}</span>
          <span className={cn('mt-0.5 block truncate', SETTINGS_ROW_DESCRIPTION)}>{itemLine(item)}</span>
          {/* LABIB: an item whose saved secret can't be opened here says so, as a locked chat channel does (#81) */}
          {item.locked ? <span role="status" className="mt-0.5 block text-ui leading-snug text-danger">{st('vault.locked')}</span> : null}
        </span>
      </button>
      {/* LABIB: in the interface's language */}
      <Button size="xs" variant="ghost" onClick={onOpen}>{st('edit')}</Button>
      <DeleteButton label={st('removeName', { name: keep(item.name) })} onConfirm={onRemove} />
    </div>
  );
}

type Filter = VaultKind | 'all';

export function VaultSection() {
  const [items, setItems] = useState<VaultItem[] | null>(null);
  const [encrypted, setEncrypted] = useState(true);
  const [filter, setFilter] = useState<Filter>('all');
  const [editing, setEditing] = useState<{ kind: VaultKind; item?: VaultItem } | null>(null);
  const [importing, setImporting] = useState(false);
  // payment cards stay off the cloud computer (plan §4.2, D10): its Vault has the other kinds
  const kinds = useCloudLacks().vaultCards ? KINDS.filter((k) => k.kind !== 'card') : KINDS;
  const computer = useThisComputer();
  const upToDate = useCloudUpToDate();
  // an AppuBot computer from before it had a key of its own (cloud-gateway `secretBox.ts`)
  const unsealedRemote = computer.remote && !encrypted;

  const load = useCallback(async () => {
    const r = await call('vault.list', {}, { errorTitle: st('vault.couldNotRead') }); // LABIB: in the interface's language
    if (r) { setItems(r.items); setEncrypted(r.encrypted); }
  }, []);
  useEffect(() => { void load(); }, [load]);

  // asked in place by the row's own bin (Rare UI's delete button): no dialog
  const remove = async (i: VaultItem) => {
    if (await call('vault.delete', { id: i.id }, { errorTitle: st('couldNotRemove', { name: keep(i.name) }), success: st('removed', { name: keep(i.name) }) })) await load(); // LABIB: in the interface's language
  };

  const count = (k: Filter) => (items ?? []).filter((i) => k === 'all' || i.kind === k).length;
  const shown = (items ?? []).filter((i) => filter === 'all' || i.kind === filter).sort((a, b) => a.name.localeCompare(b.name));
  const tabs: { id: Filter; label: string }[] = [{ id: 'all', label: st('vault.all') }, ...kinds.map((k) => ({ id: k.kind, label: k.label }))]; // LABIB: in the interface's language

  const trustPillars = [
    { icon: EyeOff, title: st('vault.safe.hiddenTitle'), body: st('vault.safe.hiddenBody') },
    { icon: ShieldCheck, title: st('vault.safe.approvalTitle'), body: st('vault.safe.approvalBody') },
    { icon: LockKeyhole, title: st('vault.safe.localTitle'), body: st('vault.safe.localBody') },
  ];

  return (
    <div id={settingAnchorId(VAULT_TITLE)} className="flex scroll-mt-24 flex-col gap-5">
      {/* Security & trust header card */}
      <SettingsCard>
        <div className="p-4 sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 items-center gap-3">
              <span className={cn(
                'ab-pill squircle flex size-10 shrink-0 items-center justify-center rounded-[12px]',
                encrypted ? 'bg-accent-soft text-accent-strong' : 'bg-warning-soft text-warning',
              )}>
                <Icon icon={encrypted ? ShieldCheck : ShieldAlert} size={20} />
              </span>
              <div className="min-w-0">
                <h3 className="text-lead leading-snug font-semibold text-fg">{st('vault.safe.title')}</h3>
              </div>
            </div>
            <Badge tone={encrypted ? 'success' : 'warning'}>
              {st(encrypted ? 'vault.safe.badgeEncrypted' : 'vault.safe.badgeUnsealed')}
            </Badge>
          </div>

          <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
            {trustPillars.map((pillar) => (
              <div key={pillar.title} className="rounded-control-lg border border-[color:var(--st-card-edge)] bg-surface-2/60 p-3">
                <div className="flex items-center gap-2 text-ui font-semibold text-fg">
                  <Icon icon={pillar.icon} size={15} className="shrink-0 text-accent-strong" />
                  <span className="truncate">{pillar.title}</span>
                </div>
                <p className="mt-1 text-note leading-relaxed text-muted">{pillar.body}</p>
              </div>
            ))}
          </div>

          {!encrypted ? (
            <div role="status" className="mt-3 rounded-control bg-warning-soft/70 px-3.5 py-2.5 text-note leading-relaxed text-warning">
              {unsealedRemote
                ? unsealedVaultText(computerCap(computer), upToDate, 'page')
                : st('vault.noKeychain', { computer: computerCap(computer) })}
            </div>
          ) : null}
        </div>
      </SettingsCard>

      {/* Toolbar: filter tabs + actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented
          kind="tabs"
          label={st('vault.showTabs')}
          value={filter}
          onChange={setFilter}
          items={tabs.map((tab) => ({ id: tab.id, label: tab.label, extra: <span className="tabular-nums text-muted">{count(tab.id)}</span> }))}
        />
        <div className="flex items-center gap-2">
          {items && !unsealedRemote ? (
            <Button size="sm" variant="outline" icon={Upload} onClick={() => setImporting(true)}>
              {st('vault.importPasswords')}
            </Button>
          ) : null}
          <Menu
            align="end"
            trigger={(p) => <Button size="sm" variant="primary" iconRight={ChevronDown} {...p}>{st('vault.newItem')}</Button>}
            items={kinds.map((k) => ({ label: k.one, icon: k.icon, onSelect: () => setEditing({ kind: k.kind }) }))}
          />
        </div>
      </div>

      {/* Saved items list or welcoming empty state */}
      {!items ? (
        <SectionLoading />
      ) : shown.length ? (
        <SettingsCard>
          {shown.map((i) => <ItemRow key={i.id} item={i} onOpen={() => setEditing({ kind: i.kind, item: i })} onRemove={() => void remove(i)} />)}
        </SettingsCard>
      ) : items.length ? (
        <SettingsEmptyState>{st(`vault.none.${filter}`)}</SettingsEmptyState>
      ) : (
        <SettingsCard>
          <div className="flex flex-col items-center px-5 py-8 text-center">
            <span className="ab-pill squircle flex size-12 items-center justify-center rounded-[14px] bg-accent-soft text-accent-strong">
              <Icon icon={LockKeyhole} size={22} />
            </span>
            <h4 className="mt-3 text-copy font-semibold text-fg">{st('vault.empty.title')}</h4>
            <p className="mt-1 max-w-md text-ui leading-relaxed text-muted">{st('vault.empty.body')}</p>
            <div className={cn('mt-5 grid w-full max-w-xl gap-2', kinds.length === 4 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-1 sm:grid-cols-3')}>
              {kinds.map((k) => (
                <button
                  key={k.kind}
                  type="button"
                  onClick={() => setEditing({ kind: k.kind })}
                  className="ab-press group flex flex-col items-center gap-2 rounded-control-lg border border-[color:var(--st-card-edge)] bg-surface-2/50 px-3 py-3.5 text-center transition-colors hover:border-[color:var(--ab-accent)] hover:bg-accent-soft/50 focus-visible:outline-none"
                >
                  <span className="flex size-8 items-center justify-center rounded-control bg-content text-fg-2 transition-colors group-hover:text-accent-strong">
                    <Icon icon={k.icon} size={16} />
                  </span>
                  <span className="text-ui font-medium text-fg">{k.one}</span>
                </button>
              ))}
            </div>
          </div>
        </SettingsCard>
      )}

      {editing ? <ItemDialog kind={editing.kind} item={editing.item} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void load(); }} /> : null}
      {importing && items ? <ImportPasswordsDialog items={items} where={computerName(computer)} onClose={() => setImporting(false)} onDone={() => { setImporting(false); void load(); }} /> : null}
      <PasswordManagersGroup />
    </div>
  );
}

/** A secret field: empty means "keep what's saved"; Show fetches the saved one into it. */
function SecretInput({ item, field, value, onChange, placeholder, mono = true }: {
  item?: VaultItem; field: VaultSecretField; value: string | undefined; onChange: (v: string) => void; placeholder?: string; mono?: boolean;
}) {
  const [shown, setShown] = useState(false);
  // LABIB: a locked item's saved secret can't be shown: the field asks for it again (#81)
  const saved = !!item?.secrets.includes(field) && !item?.locked;
  const lockedSaved = !!item?.locked && !!item.secrets.includes(field);
  const toggle = async () => {
    if (!shown && value === undefined && saved && item) {
      const r = await call('vault.reveal', { id: item.id, field }, { errorTitle: st('vault.couldNotShow') }); // LABIB: in the interface's language
      if (!r) return;
      onChange(r.value);
    }
    setShown((v) => !v);
  };
  return (
    <div className="relative">
      <Input
        type={shown ? 'text' : 'password'} autoComplete="off" spellCheck={false}
        value={value ?? ''} onChange={(e) => onChange(e.target.value)}
        // LABIB: in the interface's language; the eye on the side the field ends
        placeholder={saved && value === undefined ? st('vault.savedPlaceholder') : lockedSaved ? st('vault.lockedPlaceholder') : placeholder}
        // LABIB: the saved and locked lines are words, not a secret: Arabic letters join in the sans font (#81)
        className={cn('pe-9', mono && 'font-mono text-copy', (saved || lockedSaved) && value === undefined && 'placeholder:font-sans')}
      />
      {saved || value ? (
        // LABIB: in the interface's language (العربية 6)
        <button type="button" onClick={() => void toggle()} aria-label={shown ? st('hide') : st('show')} title={shown ? st('hide') : st('show')} className="absolute top-1/2 end-2 ab-pill flex size-6 -translate-y-1/2 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg">
          <Icon icon={shown ? EyeOff : Eye} size={14} />
        </button>
      ) : null}
    </div>
  );
}

// LABIB: each field's label by its key (labib.set.vault.c.<key>), said when drawn
const CONTACT_FIELDS: { key: keyof VaultContact; half?: boolean; type?: string }[] = [
  { key: 'fullName' },
  { key: 'email', half: true, type: 'email' },
  { key: 'phone', half: true, type: 'tel' },
  { key: 'company' },
  { key: 'address1' },
  { key: 'address2' },
  { key: 'city', half: true },
  { key: 'region', half: true },
  { key: 'postalCode', half: true },
  { key: 'country', half: true },
];

const EMPTY_CONTACT: VaultContact = { fullName: '', email: '', phone: '', company: '', address1: '', address2: '', city: '', region: '', postalCode: '', country: '' };

function ItemDialog({ kind, item, onClose, onSaved }: { kind: VaultKind; item?: VaultItem; onClose: () => void; onSaved: () => void }) {
  const k = kindOf(kind);
  const [name, setName] = useState(item?.name ?? '');
  const [site, setSite] = useState(item?.site ?? '');
  const [username, setUsername] = useState(item?.username ?? '');
  const [cardholder, setCardholder] = useState(item?.cardholder ?? '');
  const [expiry, setExpiry] = useState(item?.expiry ?? '');
  const [envName, setEnvName] = useState(item?.envName ?? '');
  const [notes, setNotes] = useState(item?.notes ?? '');
  const [contact, setContact] = useState<VaultContact>({ ...EMPTY_CONTACT, ...item?.contact });
  // undefined: keep what's saved
  const [secrets, setSecrets] = useState<Partial<Record<VaultSecretField, string>>>({});
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const setSecret = (f: VaultSecretField) => (v: string) => setSecrets((s) => ({ ...s, [f]: v }));
  const brand = secrets.number ? cardBrand(secrets.number) : item?.brand;

  const save = async () => {
    // LABIB: in the interface's language
    if (!name.trim()) return setError(st('vault.err.name'));
    const missing = VAULT_SECRETS[kind].filter((f) => f !== 'cvc' && !item?.secrets.includes(f) && !secrets[f]?.trim());
    if (missing.length) return setError(st(kind === 'login' ? 'vault.err.password' : kind === 'card' ? 'vault.err.card' : 'vault.err.key'));
    setBusy(true);
    setError(undefined);
    const params: MethodParams<'vault.save'> = {
      id: item?.id, kind, name: name.trim(), notes: notes.trim() || undefined,
      ...(kind === 'login' ? { site: site.trim() || undefined, username: username.trim() || undefined } : {}),
      ...(kind === 'card' ? { cardholder: cardholder.trim() || undefined, expiry: expiry.trim() || undefined } : {}),
      ...(kind === 'contact' ? { contact } : {}),
      ...(kind === 'apiKey' ? { envName: envName.trim() } : {}),
      secrets: Object.fromEntries(Object.entries(secrets).filter(([, v]) => v !== undefined)),
    };
    const said = { name: keep(name.trim()) }; // LABIB: in the interface's language
    const r = await call('vault.save', params, { errorTitle: st('vault.couldNotSave', said), success: st(item ? 'vault.saved' : 'vault.added', said) });
    setBusy(false);
    if (r) onSaved();
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={
        <span className="flex items-center gap-3">
          <span className="ab-pill flex size-9 shrink-0 items-center justify-center rounded-control-lg bg-accent-soft text-accent-strong"><Icon icon={k.icon} size={18} /></span>
          {/* LABIB: in the interface's language */}
          {item ? item.name : st(`vault.new.${kind}`)}
        </span>
      }
      // LABIB: in the interface's language (العربية 6)
      description={st(kind === 'contact' ? 'vault.desc.contact' : kind === 'apiKey' ? 'vault.desc.apiKey' : 'vault.desc.secret')}
      footer={(
        <>
          {/* LABIB: in the interface's language (العربية 6) */}
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>{st(item ? 'save' : 'add')}</Button>
        </>
      )}
    >
      <form className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        {/* LABIB: a locked item's line, as a locked chat channel's (#81) */}
        {item?.locked ? <div role="status" dir="auto" className="selectable rounded-control bg-danger-soft px-3 py-2.5 text-copy leading-snug text-danger">{st('vault.lockedEdit')}</div> : null}
        {/* LABIB: the form in the interface's language (labib.set.vault.f.*); what is typed takes its own direction */}
        <Field label={st('vault.f.name')} hint={st('vault.f.nameHint')}>
          <Input
            value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoFocus dir="auto"
            placeholder={kind === 'login' ? 'GitHub' : kind === 'card' ? st('vault.ph.card') : kind === 'contact' ? st('vault.ph.contact') : 'OpenAI'}
          />
        </Field>
        {kind === 'login' ? (
          <>
            <Field label={st('vault.f.site')}><Input value={site} onChange={(e) => setSite(e.target.value)} placeholder="github.com" spellCheck={false} dir="ltr" /></Field>
            <Field label={st('vault.f.username')}><Input value={username} onChange={(e) => setUsername(e.target.value)} autoComplete="off" spellCheck={false} dir="auto" /></Field>
            <Field label={st('vault.f.password')}><SecretInput item={item} field="password" value={secrets.password} onChange={setSecret('password')} /></Field>
          </>
        ) : null}
        {/* LABIB: the form in the interface's language */}
        {kind === 'card' ? (
          <>
            <Field label={st('vault.f.number')} hint={brand ? brand : undefined}>
              <SecretInput item={item} field="number" value={secrets.number} onChange={setSecret('number')} placeholder="1234 5678 9012 3456" />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              {/* LABIB: in the interface's language (العربية 6) */}
              <Field label={st('vault.f.expiry')}><Input value={expiry} onChange={(e) => setExpiry(e.target.value)} placeholder="MM/YY" maxLength={5} className="font-mono text-copy" dir="ltr" /></Field>
              <Field label={st('vault.f.cvc')}><SecretInput item={item} field="cvc" value={secrets.cvc} onChange={setSecret('cvc')} placeholder="CVC" /></Field>
            </div>
            {/* LABIB: in the interface's language (العربية 6) */}
            <Field label={st('vault.f.cardholder')}><Input value={cardholder} onChange={(e) => setCardholder(e.target.value)} dir="auto" /></Field>
          </>
        ) : null}
        {kind === 'contact' ? (
          <div className="grid grid-cols-2 gap-3">
            {CONTACT_FIELDS.map((f) => (
              // LABIB: in the interface's language (العربية 6)
              <Field key={f.key} label={st(`vault.c.${f.key}`)} className={f.half ? undefined : 'col-span-2'}>
                <Input type={f.type} dir="auto" value={contact[f.key]} onChange={(e) => setContact((c) => ({ ...c, [f.key]: e.target.value }))} />
              </Field>
            ))}
          </div>
        ) : null}
        {/* LABIB: the form in the interface's language */}
        {kind === 'apiKey' ? (
          <>
            <Field label={st('vault.f.env')} hint={st('vault.f.envHint')}>
              <Input value={envName} onChange={(e) => setEnvName(e.target.value.toUpperCase().replace(/[^A-Z0-9_]/g, '_'))} placeholder="OPENAI_API_KEY" spellCheck={false} className="font-mono text-copy" dir="ltr" />
            </Field>
            {/* LABIB: in the interface's language (العربية 6) */}
            <Field label={st('vault.f.key')}><SecretInput item={item} field="key" value={secrets.key} onChange={setSecret('key')} placeholder="sk-…" /></Field>
          </>
        ) : null}
        {/* LABIB: in the interface's language (العربية 6) */}
        <Field label={st('vault.f.notes')} hint={st('vault.f.notesHint')}>
          <Textarea value={notes} onChange={(e) => setNotes(e.target.value)} minRows={2} maxLength={1000} dir="auto" placeholder=" " />
        </Field>
        {error ? <p className="selectable text-ui leading-snug text-danger">{error}</p> : null}
        <button type="submit" hidden />
      </form>
    </Dialog>
  );
}
