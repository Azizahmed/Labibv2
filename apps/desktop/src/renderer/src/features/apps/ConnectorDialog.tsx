import { useId, useMemo, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { parseConnectorImport, type Connector, type ConnectorSave, type ConnectorTransport } from '@appubot/protocol';
import { ChevronLeft, ChevronRight, ClipboardPaste, Globe, LogIn, LogOut, Pencil, Plus, RefreshCw, Terminal, Trash2, X, type IconComponent } from '../../components/ui/icons';
import {
  BotAvatar, Button, CardSection, Dialog, FIELD_HINT, FIELD_LABEL, Field, Icon, Input, SETTINGS_ROW, SETTINGS_ROW_BUTTON, SETTINGS_ROW_DESCRIPTION,
  SETTINGS_ROW_TITLE, SettingsSegmented, Spinner, StatusDot, Switch, Textarea, cn,
} from '../../components/ui';
import { pushToast, useStore } from '../../lib/store';
import { checkConnector, removeConnector, saveConnector, setConnectorBots, setConnectorTool, signInConnector, signOutConnector, useConnector } from './connectorsData';
import { connectorSummary, joinArgs, reasonWords, splitArgs } from './connectorText';
// LABIB: the dialog in the interface's language (labib.ft.cn.*); names, addresses, commands and configs kept whole
import { t, tn } from '../../lib/i18n';
import { iso } from '@labib/ui/appWords';

/*
 * Settings › Apps › Custom connectors: adding one (a remote server by its address, a local one by its command, or a
 * config pasted from another app), and one connector's page: how it is doing and why, its tools with a switch each,
 * the bots that may use it, Edit and Remove. Values of headers and variables are typed in and never shown again.
 */

export type ConnectorStep =
  | { kind: 'menu' }
  | { kind: 'form'; transport: 'remote' | 'stdio'; edit?: Connector }
  | { kind: 'paste' }
  | { kind: 'view'; id: string };

/** A connector's tile: its first letter on a colour of its own, and what kind it is in the corner. */
export function ConnectorIcon({ connector: c, size = 36 }: { connector: Pick<Connector, 'name' | 'transport'>; size?: number }) {
  let h = 0;
  for (const ch of c.name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  // the golden angle keeps names that hash close apart in colour
  const hue = Math.round((h % 1000) * 137.508) % 360;
  const letter = (c.name.trim().match(/[\p{L}\p{N}]/u)?.[0] ?? '?').toUpperCase();
  return (
    <span className="relative inline-flex shrink-0" style={{ width: size, height: size }} aria-hidden>
      <span
        className="squircle flex size-full items-center justify-center rounded-[10px] font-semibold text-white"
        style={{ background: `linear-gradient(160deg, hsl(${hue} 62% 58%), hsl(${(hue + 24) % 360} 58% 42%))`, fontSize: Math.round(size * 0.44) }}
      >
        {letter}
      </span>
      {/* LABIB: the corner at the end */}
      <span className="absolute -end-1 -bottom-1 flex size-[17px] items-center justify-center rounded-full bg-surface text-muted shadow-[0_0_0_2px_var(--ab-bg)]">
        <Icon icon={c.transport === 'stdio' ? Terminal : Globe} size={10} />
      </span>
    </span>
  );
}

const TONE = { connected: 'online', connecting: 'busy', signIn: 'warn', error: 'error' } as const;

/** One connector in the list: two lines, so a rounded rectangle, opening its page. */
export function ConnectorRow({ connector: c, onOpen }: { connector: Connector; onOpen: () => void }) {
  const bots = useStore((s) => s.bots.length);
  return (
    <button type="button" onClick={onOpen} className={cn(SETTINGS_ROW, SETTINGS_ROW_BUTTON)}>
      <ConnectorIcon connector={c} />
      <span className="min-w-0 flex-1 space-y-1">
        <span className={cn(SETTINGS_ROW_TITLE, 'block truncate')}>{c.name}</span>
        <span className={cn(SETTINGS_ROW_DESCRIPTION, 'flex items-center gap-1.5', c.status === 'error' && 'text-danger')}>
          {c.status === 'connecting' ? <Spinner size={10} /> : <StatusDot tone={TONE[c.status]} />}
          <span className="truncate">{connectorSummary(c, bots)}</span>
        </span>
      </span>
      <Icon icon={ChevronRight} size={16} className="shrink-0 text-muted" />
    </button>
  );
}

/* --------------------------------------------------------------------- menu */

function MenuRow({ icon, title, description, onClick }: { icon: IconComponent; title: string; description: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className={cn(SETTINGS_ROW, SETTINGS_ROW_BUTTON)}>
      <Icon icon={icon} size={16} className="mt-0.5 shrink-0 self-start text-muted" />
      <span className="min-w-0 flex-1 space-y-1">
        <span className={cn(SETTINGS_ROW_TITLE, 'block')}>{title}</span>
        <span className={cn(SETTINGS_ROW_DESCRIPTION, 'block')}>{description}</span>
      </span>
      <Icon icon={ChevronRight} size={16} className="shrink-0 text-muted" />
    </button>
  );
}

function Menu({ go }: { go: (s: ConnectorStep) => void }) {
  return (
    <CardSection>
      {/* LABIB: Arabic */}
      <MenuRow icon={Globe} title={t('labib.ft.cn.remote')} description={t('labib.ft.cn.remoteLine')} onClick={() => go({ kind: 'form', transport: 'remote' })} />
      <MenuRow icon={Terminal} title={t('labib.ft.cn.local')} description={t('labib.ft.cn.localLine')} onClick={() => go({ kind: 'form', transport: 'stdio' })} />
      <MenuRow icon={ClipboardPaste} title={t('labib.ft.cn.paste')} description={t('labib.ft.cn.pasteLine')} onClick={() => go({ kind: 'paste' })} />
    </CardSection>
  );
}

/* --------------------------------------------------------------------- form */

interface Actions { at: HTMLElement | null; formId: string; onCancel: () => void }

function FooterActions({ actions, children }: { actions: Actions; children: ReactNode }) {
  if (!actions.at) return null;
  return createPortal(<><Button variant="ghost" onClick={actions.onCancel}>{t('labib.ft.cn.cancel') /* LABIB: Arabic */}</Button>{children}</>, actions.at);
}

interface Pair { key: number; name: string; value: string; saved: boolean }

/** Headers or variables: a name and a masked value each; a saved value stays unless a new one is typed. */
function Pairs({ label, hint, add, namePlaceholder, valuePlaceholder, pairs, onChange }: {
  label: string; hint: string; add: string; namePlaceholder: string; valuePlaceholder: string; pairs: Pair[]; onChange: (p: Pair[]) => void;
}) {
  const set = (key: number, patch: Partial<Pair>) => onChange(pairs.map((p) => (p.key === key ? { ...p, ...patch } : p)));
  return (
    <div className="flex flex-col gap-1.5">
      <span className={FIELD_LABEL}>{label}</span>
      {pairs.map((p) => (
        <div key={p.key} className="flex items-center gap-2">
          {/* LABIB: Arabic; a name and its value read left to right */}
          <Input dir="ltr" value={p.name} onChange={(e) => set(p.key, { name: e.target.value })} placeholder={namePlaceholder} spellCheck={false} aria-label={t('labib.ft.cn.pairName', { label })} className="w-[38%] font-mono text-ui" />
          <Input
            dir={p.saved && !p.value ? 'auto' : 'ltr'} type="password" autoComplete="off" spellCheck={false} value={p.value} onChange={(e) => set(p.key, { value: e.target.value })}
            placeholder={p.saved ? t('labib.ft.cn.savedReplace') : valuePlaceholder} aria-label={t('labib.ft.cn.pairValue', { label: p.name || label })} className="min-w-0 flex-1 font-mono text-ui"
          />
          <Button variant="ghost" size="icon-sm" icon={X} aria-label={t('labib.ft.cn.removeName', { name: p.name || t('labib.ft.cn.thisOne') })} onClick={() => onChange(pairs.filter((x) => x.key !== p.key))} />
        </div>
      ))}
      <div><Button size="xs" variant="ghost" icon={Plus} onClick={() => onChange([...pairs, { key: Date.now() + pairs.length, name: '', value: '', saved: false }])}>{add}</Button></div>
      <span className={FIELD_HINT}>{hint}</span>
    </div>
  );
}

const pairsOf = (list: { name: string; saved: boolean }[] | undefined): Pair[] => (list ?? []).map((x, i) => ({ key: i, name: x.name, value: '', saved: x.saved }));
/** What a form's pairs save as: a value typed replaces, none keeps the saved one (or forgets it, if it was cleared to nothing). */
const pairsToSave = (pairs: Pair[]) => pairs.filter((p) => p.name.trim()).map((p) => ({ name: p.name.trim(), ...(p.value || !p.saved ? { value: p.value } : {}) }));

function ConnectorForm({ transport: kind, edit, onSaved, actions }: { transport: 'remote' | 'stdio'; edit?: Connector; onSaved: (c: Connector) => void; actions: Actions }) {
  const [name, setName] = useState(edit?.name ?? '');
  const [url, setUrl] = useState(edit?.url ?? '');
  const [transport, setTransport] = useState<ConnectorTransport>(edit?.transport ?? (kind === 'stdio' ? 'stdio' : 'http'));
  const [command, setCommand] = useState(edit?.command ?? '');
  const [args, setArgs] = useState(joinArgs(edit?.args ?? []));
  const [headers, setHeaders] = useState<Pair[]>(pairsOf(edit?.headers));
  const [env, setEnv] = useState<Pair[]>(pairsOf(edit?.env));
  const [error, setError] = useState<string>();
  const [busy, setBusy] = useState(false);
  const remote = kind === 'remote';

  const submit = async () => {
    const n = name.trim() || (remote ? hostName(url) : command.trim().split(/[\\/]/).pop() ?? '');
    // LABIB: Arabic
    if (!n) return setError(t('labib.ft.cn.giveName'));
    if (remote && !url.trim()) return setError(t('labib.ft.cn.enterAddress'));
    if (!remote && !command.trim()) return setError(t('labib.ft.cn.enterCommand'));
    setError(undefined);
    setBusy(true);
    const p: ConnectorSave = remote
      ? { id: edit?.id, name: n, transport, url: url.trim(), headers: pairsToSave(headers) }
      : { id: edit?.id, name: n, transport: 'stdio', command: command.trim(), args: splitArgs(args), env: pairsToSave(env) };
    const saved = await saveConnector(p, n);
    setBusy(false);
    if (saved) onSaved(saved);
  };

  return (
    <form id={actions.formId} className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); void submit(); }}>
      {/* LABIB: Arabic; an address, a command and its arguments read left to right */}
      <Field label={t('labib.ft.cn.name')} hint={t('labib.ft.cn.nameHint')}>
        <Input dir="auto" value={name} onChange={(e) => setName(e.target.value)} placeholder={t(remote ? 'labib.ft.cn.namePlaceholderRemote' : 'labib.ft.cn.namePlaceholderLocal')} maxLength={40} autoFocus={!edit} />
      </Field>
      {remote ? (
        <>
          <Field label={t('labib.ft.cn.address')}>
            <Input dir="ltr" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://example.com/mcp" spellCheck={false} className="font-mono text-copy" />
          </Field>
          <div className="flex flex-col gap-1.5">
            {/* LABIB: Arabic */}
            <span className={FIELD_LABEL}>{t('labib.ft.cn.connection')}</span>
            <SettingsSegmented label={t('labib.ft.cn.connection')} value={transport} onChange={setTransport} options={[{ value: 'http', label: 'Streamable HTTP' }, { value: 'sse', label: 'SSE' }]} />
            <span className={FIELD_HINT}>{t('labib.ft.cn.connectionHint')}</span>
          </div>
          <Pairs
            label={t('labib.ft.cn.headers')} add={t('labib.ft.cn.addHeader')} namePlaceholder="Authorization" valuePlaceholder="Bearer …" pairs={headers} onChange={setHeaders}
            hint={t('labib.ft.cn.headersHint')}
          />
        </>
      ) : (
        <>
          <div className="grid grid-cols-[2fr_3fr] gap-3">
            {/* LABIB: Arabic */}
            <Field label={t('labib.ft.cn.command')}>
              <Input dir="ltr" value={command} onChange={(e) => setCommand(e.target.value)} placeholder="npx" spellCheck={false} className="font-mono text-copy" />
            </Field>
            <Field label={t('labib.ft.cn.args')}>
              <Input dir="ltr" value={args} onChange={(e) => setArgs(e.target.value)} placeholder="-y @modelcontextprotocol/server-everything" spellCheck={false} className="font-mono text-copy" />
            </Field>
          </div>
          {/* LABIB: Arabic */}
          <span className={cn(FIELD_HINT, '-mt-2')}>{t('labib.ft.cn.argsHint')}</span>
          <Pairs
            label={t('labib.ft.cn.env')} add={t('labib.ft.cn.addVar')} namePlaceholder="API_KEY" valuePlaceholder={t('labib.ft.cn.value')} pairs={env} onChange={setEnv}
            hint={t('labib.ft.cn.envHint')}
          />
        </>
      )}
      {error ? <p className="selectable text-ui leading-snug text-danger">{error}</p> : null}
      <FooterActions actions={actions}>
        <Button type="submit" form={actions.formId} variant="primary" icon={edit ? undefined : Plus} loading={busy}>{t(edit ? 'labib.ft.cn.save' : 'labib.ft.cn.add') /* LABIB: Arabic */}</Button>
      </FooterActions>
    </form>
  );
}

function hostName(url: string): string {
  try { return new URL(url.trim()).hostname.replace(/^(www|mcp|api)\./, '').split('.')[0] ?? ''; } catch { return ''; }
}

/* -------------------------------------------------------------------- paste */

function PasteForm({ onDone, actions }: { onDone: (first?: Connector) => void; actions: Actions }) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const found = useMemo(() => (text.trim() ? parseConnectorImport(text) : null), [text]);
  const add = async () => {
    if (!found?.connectors.length) return;
    setBusy(true);
    const saved: Connector[] = [];
    for (const c of found.connectors) { const s = await saveConnector(c); if (s) saved.push(s); }
    setBusy(false);
    if (!saved.length) return;
    pushToast({ title: saved.length === 1 ? t('labib.ft.cn.added', { name: iso(saved[0]!.name) }) : tn('labib.ft.cn.addedN', saved.length), level: 'success' }); // LABIB: Arabic
    onDone(saved.length === 1 ? saved[0] : undefined);
  };
  return (
    <form id={actions.formId} className="flex flex-col gap-3.5" onSubmit={(e) => { e.preventDefault(); void add(); }}>
      {/* LABIB: Arabic; a config reads left to right */}
      <Field label={t('labib.ft.cn.config')} hint={t('labib.ft.cn.configHint')}>
        <Textarea
          dir="ltr"
          value={text} onChange={(e) => setText(e.target.value)} minRows={7} autoFocus spellCheck={false} className="font-mono text-ui"
          placeholder={'{\n  "mcpServers": {\n    "everything": { "command": "npx", "args": ["-y", "@modelcontextprotocol/server-everything"] }\n  }\n}'}
        />
      </Field>
      {found?.connectors.length ? (
        <CardSection title={t('labib.ft.cn.found', { count: found.connectors.length }) /* LABIB: Arabic */}>
          {found.connectors.map((c, i) => (
            <div key={i} className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
              <ConnectorIcon connector={c} size={28} />
              <span className="min-w-0 flex-1 space-y-0.5">
                <span className={cn(SETTINGS_ROW_TITLE, 'block truncate')}>{c.name}</span>
                {/* LABIB: kept whole; Arabic */}
                <span className={cn(SETTINGS_ROW_DESCRIPTION, 'block truncate font-mono')}>{iso(c.url ?? [c.command, ...(c.args ?? [])].join(' '))}</span>
              </span>
              <span className="shrink-0 text-note text-muted">{c.transport === 'stdio' ? t('labib.ft.cn.localKind') : c.transport === 'sse' ? 'SSE' : 'HTTP'}</span>
            </div>
          ))}
        </CardSection>
      ) : null}
      {found?.problems.length ? <ul className="selectable space-y-1 text-ui leading-snug text-danger">{found.problems.map((p) => <li key={p}>{p}</li>)}</ul> : null}
      <FooterActions actions={actions}>
        <Button type="submit" form={actions.formId} variant="primary" icon={Plus} loading={busy} disabled={!found?.connectors.length}>
          {/* LABIB: Arabic */}
          {found?.connectors.length ? tn('labib.ft.cn.addN', found.connectors.length) : t('labib.ft.cn.addSome')}
        </Button>
      </FooterActions>
    </form>
  );
}

/* --------------------------------------------------------------------- view */

// LABIB: said when shown, in the interface's language
const STATUS_KEYS = { connected: 'labib.ft.cn.connected', connecting: 'labib.ft.cn.connecting', signIn: 'labib.ft.cn.signInToUse', error: 'labib.ft.cn.unreachable' } as const;

function ConnectorView({ id, onEdit, onRemoved }: { id: string; onEdit: (c: Connector) => void; onRemoved: () => void }) {
  const c = useConnector(id);
  const bots = useStore((s) => s.bots);
  const [busy, setBusy] = useState<'check' | 'signIn' | 'remove' | null>(null);
  const [confirm, setConfirm] = useState(false);
  if (!c) return <p className="text-ui text-muted">{t('labib.ft.cn.removed') /* LABIB: Arabic */}</p>;
  const on = c.tools.filter((t) => t.on).length;
  const allBots = c.bots === 'all';
  const botOn = (botId: string) => allBots || (c.bots as string[]).includes(botId);
  const toggleBot = (botId: string, v: boolean) => {
    const now = allBots ? bots.map((b) => b.id) : (c.bots as string[]);
    void setConnectorBots(c.id, v ? [...new Set([...now, botId])] : now.filter((b) => b !== botId));
  };
  const run = async (what: 'check' | 'signIn', fn: () => Promise<unknown>) => { setBusy(what); await fn(); setBusy(null); };
  // LABIB: why it can't be used, by the core's code in the interface's language; what the server said folded under it (#84)
  const why = c.status === 'signIn' || c.status === 'error' ? reasonWords(c.reason, c.error) : undefined;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center gap-3">
        {/* LABIB: kept whole; Arabic */}
        <span className="min-w-0 flex-1 selectable truncate font-mono text-note text-muted">{iso(c.url ?? [c.command, ...c.args].join(' '))}</span>
        <Button size="sm" variant="secondary" icon={Pencil} onClick={() => onEdit(c)}>{t('labib.ft.cn.edit')}</Button>
      </div>

      <CardSection>
        <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
          <span className="min-w-0 flex-1 space-y-1">
            <span className={cn(SETTINGS_ROW_TITLE, 'flex items-center gap-2')}>
              {c.status === 'connecting' ? <Spinner size={10} /> : <StatusDot tone={TONE[c.status]} />}
              {t(STATUS_KEYS[c.status]) /* LABIB: Arabic; the server's name and its errors kept as they are */}
            </span>
            <span dir="auto" className={cn(SETTINGS_ROW_DESCRIPTION, 'selectable block', c.status === 'error' && 'text-danger')}>
              {c.status === 'connected'
                ? [c.server ? iso(`${c.server.name}${c.server.version ? ` ${c.server.version}` : ''}`) : '', c.account ? t('labib.ft.cn.signedInAs', { account: iso(c.account) }) : c.signedIn ? t('labib.ft.cn.signedIn') : ''].filter(Boolean).join(' · ') || t('labib.ft.cn.ready')
                : c.status === 'signIn' ? (why?.line ?? t('labib.ft.cn.asksSignIn'))
                  : c.status === 'error' ? why?.line : c.transport === 'stdio' ? t('labib.ft.cn.starting') : t('labib.ft.cn.reaching')}
            </span>
            {why?.detail ? (
              // LABIB (#84): the server's or its process's own words, as they came (no secret, no file path), folded
              <details className={cn(SETTINGS_ROW_DESCRIPTION, 'block')}>
                <summary className="cursor-pointer select-none">{t('labib.ft.cn.err.details')}</summary>
                <span dir="auto" className="selectable mt-1 block font-mono text-note [overflow-wrap:anywhere]">{why.detail}</span>
              </details>
            ) : null}
          </span>
          {c.status === 'signIn'
            ? <Button size="sm" variant="primary" icon={LogIn} loading={busy === 'signIn'} onClick={() => void run('signIn', () => signInConnector(c.id))}>{t('labib.ft.cn.signIn')}</Button>
            : <Button size="sm" variant="secondary" icon={RefreshCw} loading={busy === 'check' || c.status === 'connecting'} onClick={() => void run('check', () => checkConnector(c.id))}>{t(c.status === 'error' ? 'labib.ft.cn.tryAgain' : 'labib.ft.cn.refresh')}</Button>}
          {c.signedIn ? <Button size="sm" variant="ghost" icon={LogOut} onClick={() => void signOutConnector(c.id)}>{t('labib.ft.cn.signOut')}</Button> : null}
        </div>
      </CardSection>

      {c.tools.length ? (
        // LABIB: Arabic
        <CardSection title={<span>{t('labib.ft.cn.toolsTitle')} <span className="font-normal text-muted">{on === c.tools.length ? t('labib.ft.cn.toolsCount', { count: c.tools.length }) : t('labib.ft.cn.toolsOnCount', { on, total: c.tools.length })}</span></span>}>
          <div className="max-h-[264px] overflow-y-auto">
            {/* LABIB: a tool is `tool` (`t` says the words); its name kept whole, its description in its own direction */}
            {c.tools.map((tool) => (
              <label key={tool.name} className={cn(SETTINGS_ROW, 'flex items-center gap-3 py-2.5')}>
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span dir="ltr" className="block truncate text-start font-mono text-ui text-fg">{tool.name}</span>
                  {tool.description || tool.title ? <span dir="auto" className={cn(SETTINGS_ROW_DESCRIPTION, 'block truncate')}>{tool.description ?? tool.title}</span> : null}
                </span>
                <Switch checked={tool.on} onChange={(v) => void setConnectorTool(c.id, tool.name, v)} label={t('labib.ft.cn.toolOn', { name: tool.name })} />
              </label>
            ))}
          </div>
        </CardSection>
      ) : null}

      {/* LABIB: Arabic */}
      <CardSection title={t('labib.ft.cn.botsTitle')}>
        <label className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
          <span className="min-w-0 flex-1 space-y-1">
            <span className={cn(SETTINGS_ROW_TITLE, 'block')}>{t('labib.ft.cn.allBots')}</span>
            <span className={cn(SETTINGS_ROW_DESCRIPTION, 'block')}>{t('labib.ft.cn.newBotsToo')}</span>
          </span>
          <Switch checked={allBots} onChange={(v) => void setConnectorBots(c.id, v ? 'all' : bots.map((b) => b.id))} label={t('labib.ft.cn.allBots')} />
        </label>
        {allBots ? null : bots.map((b) => (
          <label key={b.id} className={cn(SETTINGS_ROW, 'flex items-center gap-3 py-2.5')}>
            <BotAvatar bot={b} size={22} />
            <span className="min-w-0 flex-1 truncate text-copy text-fg">{b.name}</span>
            <Switch checked={botOn(b.id)} onChange={(v) => toggleBot(b.id, v)} label={t('labib.ft.cn.botCanUse', { bot: b.name, name: c.name }) /* LABIB: Arabic */} />
          </label>
        ))}
      </CardSection>

      <div className="flex items-center justify-between gap-3">
        {/* LABIB: Arabic */}
        <span className="text-note text-muted">{t(c.transport === 'stdio' ? 'labib.ft.cn.runsHere' : c.transport === 'sse' ? 'labib.ft.cn.overSse' : 'labib.ft.cn.overHttp')}</span>
        {confirm ? (
          <span className="flex items-center gap-2">
            <Button size="sm" variant="ghost" onClick={() => setConfirm(false)}>{t('labib.ft.cn.keep')}</Button>
            <Button size="sm" variant="danger" icon={Trash2} loading={busy === 'remove'} onClick={async () => { setBusy('remove'); const ok = await removeConnector(c.id, c.name); setBusy(null); if (ok) onRemoved(); }}>{t('labib.ft.cn.removeName', { name: iso(c.name) })}</Button>
          </span>
        ) : <Button size="sm" variant="ghost" icon={Trash2} onClick={() => setConfirm(true)}>{t('labib.ft.cn.remove') /* LABIB: Arabic */}</Button>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------- dialog */

/** The add flow and a connector's page, in one dialog: \`start\` opens it at a step. */
export function ConnectorDialog({ start, onClose }: { start: ConnectorStep; onClose: () => void }) {
  const [step, setStep] = useState<ConnectorStep>(start);
  const viewed = useConnector(step.kind === 'view' ? step.id : undefined);
  const [footer, setFooter] = useState<HTMLDivElement | null>(null);
  const actions: Actions = { at: footer, formId: useId(), onCancel: step.kind === 'form' && step.edit ? () => setStep({ kind: 'view', id: step.edit!.id }) : onClose };
  const back = step.kind === 'form' || step.kind === 'paste' ? (step.kind === 'form' && step.edit ? { kind: 'view' as const, id: step.edit.id } : start.kind === 'menu' ? { kind: 'menu' as const } : null) : null;
  // LABIB: in the interface's language
  const text = step.kind === 'menu' ? { title: t('labib.ft.cn.addTitle'), description: t('labib.ft.cn.addLine') }
    : step.kind === 'paste' ? { title: t('labib.ft.cn.paste'), description: t('labib.ft.cn.pasteDesc') }
      : step.kind === 'form' ? (step.edit ? { title: t('labib.ft.cn.editTitle', { name: iso(step.edit.name) }), description: undefined } : step.transport === 'remote'
        ? { title: t('labib.ft.cn.remote'), description: t('labib.ft.cn.remoteDesc') }
        : { title: t('labib.ft.cn.local'), description: t('labib.ft.cn.localDesc') })
        : { title: viewed?.name ?? t('labib.ft.cn.connector'), description: undefined };
  return (
    <Dialog
      open
      onClose={onClose}
      size={step.kind === 'view' ? 'lg' : 'md'}
      title={step.kind === 'view' ? (viewed ? <span className="flex items-center gap-3"><ConnectorIcon connector={viewed} size={32} />{viewed.name}</span> : text.title) : back ? (
        <span className="flex items-center gap-1.5">
          <Button variant="ghost" size="icon-sm" icon={ChevronLeft} aria-label={t('labib.ft.cn.back') /* LABIB: Arabic, logical margin */} onClick={() => setStep(back)} className="-ms-2" />
          {text.title}
        </span>
      ) : text.title}
      description={text.description}
      footer={step.kind === 'form' || step.kind === 'paste' ? <div ref={setFooter} className="contents" /> : undefined}
    >
      {step.kind === 'menu' ? <Menu go={setStep} />
        : step.kind === 'paste' ? <PasteForm actions={actions} onDone={(first) => (first ? setStep({ kind: 'view', id: first.id }) : onClose())} />
          : step.kind === 'form' ? <ConnectorForm key={step.edit?.id ?? step.transport} transport={step.transport} edit={step.edit} actions={actions} onSaved={(c) => setStep({ kind: 'view', id: c.id })} />
            : <ConnectorView id={step.id} onEdit={(c) => setStep({ kind: 'form', transport: c.transport === 'stdio' ? 'stdio' : 'remote', edit: c })} onRemoved={onClose} />}
    </Dialog>
  );
}
