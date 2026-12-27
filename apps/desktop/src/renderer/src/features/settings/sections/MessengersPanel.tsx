/**
 * Per-bot direct messenger channels ported from AppuBot: WhatsApp (QR & pairing code, dedicated/personal modes),
 * iMessage (Photon OAuth + automatic vCard contact card), Slack (Socket Mode), and Discord (Gateway).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, ExternalLink, Plus, X } from '../../../components/ui/icons';
import { IMESSAGE_FEATURE, type Bot, type ChannelPerson, type ChannelRequest, type MethodParams, type Messenger, type MessengerKind, type WhatsappMode } from '@appubot/protocol';
import { DISCORD_DEVELOPER_URL, slackCreateAppUrl, timeAgo } from '@appubot/chat-core';
import { Badge, Button, Icon, Input, SettingsSegmented, Spinner, StatusDot, Switch, cn } from '../../../components/ui';
import { call, confirm } from '../../../lib/actions';
import { native } from '../../../lib/native';
import { byId, setState, upsertBy, useStore } from '../../../lib/store';
import { DiscordMark, IMessageMark, SlackMark, WhatsAppMark } from '../brandLogos';
import { startImessageSignIn } from '../imessageSignIn';
import { serverHas } from '../../../lib/gateway';
import { GuideStep } from '../TailscaleGuide';
import { t, useT } from '../../../lib/i18n';
import { CHANNEL_NAMES as NAMES, PickField, PickHint } from './ChannelPick'; // LABIB: the channel, picked from a dropdown
import { keep, st } from '../settingsWords'; // LABIB
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingRow, SettingsCard, SettingsGroup } from './shared';
import { track } from '../../../lib/analytics';

const KINDS: MessengerKind[] = ['whatsapp', 'imessage', 'slack', 'discord'];
const SAVED = '••••••••••••';
const BODY = 'flex flex-col gap-4 ps-[61px] pe-[13px] pt-1 pb-3';
const FIELD = 'h-8 font-mono text-copy';
const QR_TILE = 'squircle flex size-[164px] shrink-0 items-center justify-center rounded-[14px] p-2 shadow-[inset_0_0_0_.5px_var(--ab-hairline)]';

function Mark({ kind, size = 36, bare }: { kind: MessengerKind; size?: number; bare?: boolean }) {
  if (kind === 'slack') return <SlackMark size={size} bare={bare} />;
  if (kind === 'discord') return <DiscordMark size={size} bare={bare} />;
  if (kind === 'whatsapp') return <WhatsAppMark size={size} bare={bare} />;
  return <IMessageMark size={size} bare={bare} />;
}

async function configureMessenger(params: MethodParams<'messengers.configure'>, success?: string): Promise<Messenger | undefined> {
  const res = await call('messengers.configure', params, { errorTitle: t('prefs.channels.updateFailed'), success });
  if (res) setState((s) => ({ messengers: upsertBy(s.messengers, res, byId) }));
  return res;
}

function MessengerBadge({ m }: { m: Messenger }) {
  const tr = useT();
  if (m.status === 'connecting') return <Badge tone="neutral">{tr('prefs.channels.connecting')}</Badge>;
  if (m.status === 'needs-sign-in') return <Badge tone="warning">{tr('prefs.channels.needsSignIn')}</Badge>;
  if (m.status === 'error') return <Badge tone="danger">{tr('prefs.channels.error')}</Badge>;
  return null;
}

function Requests({ pending, onAnswer }: { pending: ChannelRequest[]; onAnswer: (userId: string, allow: boolean) => Promise<unknown> }) {
  const tr = useT();
  const [busy, setBusy] = useState<string | null>(null);
  if (!pending.length) return null;
  const answer = async (id: string, allow: boolean) => { setBusy(id); await onAnswer(id, allow); setBusy(null); };
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className={cn(SETTINGS_ROW_TITLE, 'flex items-center gap-2')}>{tr('prefs.channels.requests')}<Badge tone="accent">{pending.length}</Badge></h3>
      {pending.map((r) => (
        <div key={r.id} className="flex items-center gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-baseline gap-2">
              <span className={cn(SETTINGS_ROW_TITLE, 'truncate')}>{r.name ?? r.id}</span>
              <span className="shrink-0 text-note text-muted">{timeAgo(r.at)}</span>
            </div>
            {r.text ? <p className={cn('selectable mt-0.5 line-clamp-2', SETTINGS_ROW_DESCRIPTION)}>“{r.text}”</p> : null}
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <Button size="sm" variant="ghost" disabled={busy === r.id} onClick={() => void answer(r.id, false)}>{tr('prefs.channels.turnAway')}</Button>
            <Button size="sm" variant="secondary" icon={Check} loading={busy === r.id} onClick={() => void answer(r.id, true)}>{tr('prefs.channels.letIn')}</Button>
          </div>
        </div>
      ))}
    </section>
  );
}

function Allowed({ people, placeholder, onChange, toId = (s) => s.trim().replace(/^@/, ''), label = (u) => u.name ?? u.id }: {
  people: ChannelPerson[]; placeholder: string; onChange: (next: ChannelPerson[]) => Promise<unknown>; toId?: (typed: string) => string; label?: (u: ChannelPerson) => string;
}) {
  const tr = useT();
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const add = async () => {
    const id = toId(draft);
    if (!id || people.some((p) => p.id === id)) { setDraft(''); return; }
    setBusy(true);
    const ok = await onChange([...people, { id }]);
    setBusy(false);
    if (ok) setDraft('');
  };
  return (
    <section className="flex flex-col gap-2.5">
      <h3 className={SETTINGS_ROW_TITLE}>{tr('prefs.channels.allowedUsers')}</h3>
      {people.length ? (
        <div className="flex flex-wrap gap-1.5">
          {people.map((u) => (
            <span key={u.id} title={u.name ? u.id : undefined} className="ab-pill squircle inline-flex h-7 items-center gap-1 rounded-control-sm bg-surface-2 pe-1 ps-2.5 text-ui text-fg shadow-[inset_0_0_0_.5px_var(--ab-hairline)]">
              <bdi>{label(u)}</bdi>
              <button
                type="button"
                aria-label={tr('prefs.channels.removeUser', { user: label(u) })}
                className="ab-pill squircle flex size-5 items-center justify-center rounded-[5px] text-muted outline-none hover:bg-[var(--st-hover)] hover:text-fg focus-visible:ring-2 focus-visible:ring-[var(--ab-ring)]"
                onClick={() => void onChange(people.filter((x) => x.id !== u.id))}
              >
                <Icon icon={X} size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : null}
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={placeholder} aria-label={placeholder} className="h-8 max-w-64 text-copy" spellCheck={false} dir={draft ? 'ltr' : 'auto'} />
        <Button type="submit" size="sm" variant="secondary" icon={Plus} loading={busy} disabled={!draft.trim()}>{tr('prefs.common.add')}</Button>
      </form>
    </section>
  );
}

function ChannelHeader({ kind, sub, error, live, badge, waiting, open, onToggle, bodyId, switchProps }: {
  kind: MessengerKind; sub?: string; error?: string; live?: boolean; badge: ReactNode; waiting: number; open: boolean; onToggle: () => void; bodyId: string;
  switchProps: { label: string; checked: boolean; disabled: boolean; onChange: (on: boolean) => void };
}) {
  const tr = useT();
  return (
    <div className={cn(SETTINGS_ROW, 'flex items-center gap-3')}>
      <button
        type="button" aria-expanded={open} aria-controls={bodyId} onClick={onToggle}
        className="flex min-w-0 flex-1 items-center gap-3 rounded-[10px] text-start outline-none focus-visible:ring-2 focus-visible:ring-[var(--ab-ring)] focus-visible:ring-offset-4 focus-visible:ring-offset-[var(--st-card)]"
      >
        <span className="relative shrink-0">
          <Mark kind={kind} />
          {live !== undefined ? <StatusDot tone={live ? 'online' : 'idle'} className="absolute -end-0.5 -bottom-0.5 size-2.5 ring-2 ring-[var(--st-card)]" /> : null}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-2">
            <span className={SETTINGS_ROW_TITLE}>{NAMES[kind]}</span>
            {waiting ? <span title={tr('prefs.channels.requests')}><Badge tone="accent">{waiting}</Badge></span> : null}
            {error ? null : badge}
          </span>
          {error ? <span className="selectable mt-0.5 block text-copy leading-5 text-danger">{error}</span> : sub ? <span className={cn('mt-0.5 block truncate', SETTINGS_ROW_DESCRIPTION)}><bdi>{sub}</bdi></span> : null}
        </span>
        <Icon icon={ChevronDown} size={14} className={cn('shrink-0 text-muted transition-transform duration-200', open && 'rotate-180')} />
      </button>
      <Switch {...switchProps} />
    </div>
  );
}

function Footer({ link, onRemove }: { link?: { label: string; url: string }; onRemove: () => void }) {
  const tr = useT();
  return (
    <div className="flex items-center justify-between gap-2">
      {link ? <Button size="sm" variant="secondary" icon={ExternalLink} onClick={() => void native().openExternal(link.url)}>{link.label}</Button> : <span />}
      <Button size="sm" variant="danger" onClick={onRemove}>{tr('prefs.channels.disconnect')}</Button>
    </div>
  );
}

function Steps({ children }: { children: ReactNode }) {
  return <ol className="space-y-3.5">{children}</ol>;
}

function TokenField({ id, label, value, onChange, placeholder, saved }: { id: string; label: string; value: string; onChange: (v: string) => void; placeholder: string; saved: boolean }) {
  return (
    <label htmlFor={id} className="flex flex-col gap-1">
      <span className="text-note text-muted">{label}</span>
      <Input id={id} type="password" value={value} onChange={(e) => onChange(e.target.value)} autoComplete="off" spellCheck={false} dir="ltr" placeholder={saved ? SAVED : placeholder} className={FIELD} />
    </label>
  );
}

function MessengerChannel({ bot, m, open, onToggle }: { bot: Bot; m: Messenger; open: boolean; onToggle: () => void }) {
  const tr = useT();
  const kind = m.kind as MessengerKind;
  const name = NAMES[kind];
  const [tokens, setTokens] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const bodyId = `channel-${m.id}`;
  const needs = kind === 'slack' ? ['bot', 'app'] : ['bot'];
  const filled = needs.filter((k) => tokens[k]?.trim());
  const ready = m.signedIn ? filled.length > 0 : filled.length === needs.length;

  const save = async () => {
    setSaving(true);
    const res = await configureMessenger({ id: m.id, tokens: Object.fromEntries(filled.map((k) => [k, tokens[k]!.trim()])) }, tr('prefs.channels.tokenSaved'));
    setSaving(false);
    if (res) setTokens({});
  };

  const remove = () =>
    confirm({
      title: tr('prefs.channels.disconnect.from', { name: bot.name, service: name }),
      body: tr('prefs.channels.disconnect.body'),
      confirmLabel: tr('prefs.channels.disconnect'),
      danger: true,
      onConfirm: async () => {
        const res = await call('messengers.remove', { id: m.id }, { errorTitle: tr('prefs.channels.removeFailed') });
        if (res) setState((s) => ({ messengers: s.messengers.filter((x) => x.id !== m.id) }));
      },
    });

  const answer = async (userId: string, allow: boolean) => {
    const res = await call('messengers.answer', { id: m.id, userId, allow }, { errorTitle: tr('prefs.channels.updateFailed') });
    if (res) setState((s) => ({ messengers: upsertBy(s.messengers, res, byId) }));
  };

  const sub = m.handle ? (m.place ? `${m.handle} · ${m.place}` : m.handle) : undefined;
  const open_ = (url: string) => void native().openExternal(url);
  const field = (k: string, label: string, placeholder: string) => (
    <TokenField key={k} id={`${bodyId}-${k}`} label={label} placeholder={placeholder} saved={m.signedIn} value={tokens[k] ?? ''} onChange={(v) => setTokens((s) => ({ ...s, [k]: v }))} />
  );
  const form = (
    <form className="flex flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); if (ready) void save(); }}>
      {kind === 'slack'
        ? [field('bot', tr('prefs.channels.slack.botToken'), 'xoxb-…'), field('app', `${tr('prefs.channels.slack.appToken')} · connections:write`, 'xapp-…')]
        : field('bot', tr('prefs.channels.botToken'), 'MTA…')}
      <div>
        <Button type="submit" size="sm" variant="secondary" loading={saving} disabled={!ready}>{m.signedIn ? tr('prefs.common.save') : tr('prefs.channels.connect')}</Button>
      </div>
    </form>
  );
  const step = (n: number, title: string, children?: ReactNode) => <GuideStep n={n} title={title}>{children}</GuideStep>;
  const linkButton = (label: string, url: string) => <Button className="mt-1.5" size="sm" variant="secondary" icon={ExternalLink} onClick={() => open_(url)}>{label}</Button>;
  const setup = m.signedIn ? form : kind === 'slack' ? (
    <Steps>
      {step(1, tr('prefs.channels.slack.step1'), linkButton(tr('prefs.channels.slack.create'), slackCreateAppUrl({ name: bot.name, job: bot.job, color: bot.color })))}
      {step(2, tr('prefs.channels.slack.step2'), <div className="mt-1.5">{form}</div>)}
    </Steps>
  ) : (
    <Steps>
      {step(1, tr('prefs.channels.discord.step1'), linkButton(tr('prefs.channels.discord.portal'), DISCORD_DEVELOPER_URL))}
      {step(2, tr('prefs.channels.discord.intent'))}
      {step(3, tr('prefs.channels.copyToken'), <div className="mt-1.5">{form}</div>)}
    </Steps>
  );

  return (
    <>
      <ChannelHeader
        kind={kind} sub={sub} bodyId={bodyId} open={open} onToggle={onToggle} badge={<MessengerBadge m={m} />} waiting={open ? 0 : m.pending.length}
        error={m.error && (m.status === 'error' || m.status === 'needs-sign-in') ? m.error : undefined}
        live={m.signedIn ? m.status === 'connected' : undefined}
        switchProps={{ label: tr('prefs.channels.answerOn', { name: bot.name, service: name }), checked: m.enabled, disabled: !m.signedIn && !m.enabled, onChange: (enabled) => void configureMessenger({ id: m.id, enabled }) }}
      />
      {open ? (
        <div id={bodyId} className={BODY}>
          {setup}
          <Requests pending={m.pending} onAnswer={answer} />
          <Allowed
            people={m.allowed}
            placeholder={kind === 'slack' ? tr('prefs.channels.slack.memberId') : tr('prefs.channels.discord.userId')}
            onChange={(allowed) => configureMessenger({ id: m.id, allowed })}
          />
          <Footer
            link={m.link ? { label: kind === 'slack' ? tr('prefs.channels.slack.openButton') : tr('prefs.channels.discord.inviteButton'), url: m.link } : undefined}
            onRemove={remove}
          />
        </div>
      ) : null}
    </>
  );
}

const whatsappId = (typed: string) => typed.replace(/\D/g, '');
const whatsappLabel = (u: ChannelPerson) => u.name ?? (/^\d+$/.test(u.id) ? `+${u.id}` : u.id);

function WhatsappQr({ text, alt }: { text?: string; alt?: string }) {
  const tr = useT();
  const [src, setSrc] = useState<string | null>(null);
  useEffect(() => {
    if (!text) { setSrc(null); return; }
    let alive = true;
    import('qrcode')
      .then(({ default: QRCode }) => QRCode.toDataURL(text, { margin: 1, width: 400, color: { dark: '#1f1f1f', light: '#ffffff' } }))
      .then((url) => { if (alive) setSrc(url); })
      .catch(() => { if (alive) setSrc(null); });
    return () => { alive = false; };
  }, [text]);
  return (
    <div className={cn(QR_TILE, 'bg-white')}>
      {src ? <img src={src} alt={alt ?? tr('prefs.channels.whatsapp.qrAlt')} width={148} height={148} className="size-[148px]" draggable={false} /> : <Spinner size={20} className="text-[#999]" />}
    </div>
  );
}

function WhatsappChannel({ bot, m, open, onToggle }: { bot: Bot; m: Messenger; open: boolean; onToggle: () => void }) {
  const tr = useT();
  const bodyId = `channel-${m.id}`;
  const mode: WhatsappMode = m.mode ?? 'dedicated';
  const [byPhone, setByPhone] = useState(false);
  const [phone, setPhone] = useState('');
  const [busy, setBusy] = useState(false);
  const signingIn = !m.signedIn && (!!m.qr || !!m.pairingCode || m.status === 'connecting');
  const asked = useRef(false);

  const signIn = async (next: { phone?: string } = {}, nextMode = mode) => {
    setBusy(true);
    await configureMessenger({ id: m.id, mode: nextMode, signIn: next });
    setBusy(false);
  };

  useEffect(() => {
    if (!open || m.signedIn || byPhone || signingIn || m.error || asked.current) return;
    asked.current = true;
    void signIn();
  }, [open, m.signedIn, byPhone, signingIn, m.error]);

  const setMode = (next: WhatsappMode) => {
    if (next === mode) return;
    if (!m.signedIn && signingIn) void signIn(byPhone && phone ? { phone } : {}, next);
    else void configureMessenger({ id: m.id, mode: next });
  };

  const remove = () =>
    confirm({
      title: m.handle ? tr('prefs.channels.disconnect.handle', { handle: m.handle }) : tr('prefs.channels.disconnect.from', { name: bot.name, service: 'WhatsApp' }),
      body: tr('prefs.channels.disconnect.body'),
      confirmLabel: tr('prefs.channels.disconnect'),
      danger: true,
      onConfirm: async () => {
        const res = await call('messengers.remove', { id: m.id }, { errorTitle: tr('prefs.channels.removeFailed') });
        if (res) setState((s) => ({ messengers: s.messengers.filter((x) => x.id !== m.id) }));
      },
    });

  const answer = async (userId: string, allow: boolean) => {
    const res = await call('messengers.answer', { id: m.id, userId, allow }, { errorTitle: tr('prefs.channels.updateFailed') });
    if (res) setState((s) => ({ messengers: upsertBy(s.messengers, res, byId) }));
  };

  const other = byPhone
    ? <Button size="sm" variant="secondary" onClick={() => { setByPhone(false); void signIn(); }}>{tr('prefs.channels.whatsapp.useQr')}</Button>
    : <Button size="sm" variant="secondary" onClick={() => setByPhone(true)}>{tr('prefs.channels.whatsapp.usePhone')}</Button>;

  const setup = byPhone ? (
    <section className="flex flex-col items-start gap-2.5">
      <h3 className={SETTINGS_ROW_TITLE}>{m.pairingCode ? tr('prefs.channels.whatsapp.enterCode') : tr('prefs.channels.whatsapp.phone')}</h3>
      {m.pairingCode ? (
        <span className="selectable ab-pill squircle rounded-control-sm bg-surface-2 px-3 py-1.5 font-mono text-[18px] tracking-[0.12em] text-fg shadow-[inset_0_0_0_.5px_var(--ab-hairline)]">
          {m.pairingCode.length === 8 ? `${m.pairingCode.slice(0, 4)}-${m.pairingCode.slice(4)}` : m.pairingCode}
        </span>
      ) : (
        <form className="flex w-full items-center gap-2" onSubmit={(e) => { e.preventDefault(); if (whatsappId(phone).length >= 7) void signIn({ phone: whatsappId(phone) }); }}>
          <Input value={phone} onChange={(e) => setPhone(e.target.value)} type="tel" inputMode="tel" autoComplete="tel" dir="ltr" placeholder="+966 55 123 4567" aria-label={tr('prefs.channels.whatsapp.phone')} className="h-8 max-w-60 font-mono text-copy" autoFocus />
          <Button type="submit" size="sm" variant="secondary" loading={busy} disabled={whatsappId(phone).length < 7}>{tr('prefs.channels.whatsapp.getCode')}</Button>
        </form>
      )}
      {other}
    </section>
  ) : (
    <div className="flex items-center gap-5">
      {m.error && !m.qr ? (
        <div className={cn(QR_TILE, 'bg-surface-2')}>
          <Button size="sm" variant="secondary" loading={busy} onClick={() => void signIn()}>{tr('prefs.channels.whatsapp.tryAgain')}</Button>
        </div>
      ) : <WhatsappQr text={m.qr} />}
      <div className="flex min-w-0 flex-col items-start gap-2.5">
        <h3 className={SETTINGS_ROW_TITLE}>{tr('prefs.channels.whatsapp.scan')}</h3>
        {other}
      </div>
    </div>
  );

  return (
    <>
      <ChannelHeader
        kind="whatsapp" sub={m.handle} bodyId={bodyId} open={open} onToggle={onToggle}
        error={m.error && (m.status === 'error' || m.status === 'needs-sign-in') ? m.error : undefined}
        live={m.signedIn ? m.status === 'connected' : undefined}
        badge={signingIn ? null : <MessengerBadge m={m} />} waiting={open || mode === 'personal' ? 0 : m.pending.length}
        switchProps={{ label: tr('prefs.channels.answerOn', { name: bot.name, service: 'WhatsApp' }), checked: m.enabled && m.signedIn, disabled: !m.signedIn, onChange: (enabled) => void configureMessenger({ id: m.id, enabled }) }}
      />
      {open ? (
        <div id={bodyId} className={BODY}>
          <p className="text-copy leading-5 text-warning">{tr('prefs.channels.whatsapp.unofficial')}</p>
          <div className="flex items-center gap-3">
            <h3 className={cn(SETTINGS_ROW_TITLE, 'min-w-0 flex-1')}>{tr('prefs.channels.whatsapp.number')}</h3>
            <SettingsSegmented
              label={tr('prefs.channels.whatsapp.number')} value={mode} onChange={setMode}
              options={[{ value: 'dedicated', label: tr('prefs.channels.whatsapp.dedicated') }, { value: 'personal', label: tr('prefs.channels.whatsapp.personal') }]}
            />
          </div>
          {m.signedIn ? null : setup}
          {m.signedIn && mode === 'dedicated' ? (
            <>
              <Requests pending={m.pending} onAnswer={answer} />
              <Allowed people={m.allowed} placeholder={tr('prefs.channels.whatsapp.phone')} toId={whatsappId} label={whatsappLabel} onChange={(allowed) => configureMessenger({ id: m.id, allowed })} />
            </>
          ) : null}
          <Footer link={m.signedIn && m.link ? { label: tr('prefs.channels.whatsapp.openChat'), url: m.link } : undefined} onRemove={remove} />
        </div>
      ) : null}
    </>
  );
}

function ImessageChannel({ bot, m, open, onToggle }: { bot: Bot; m: Messenger; open: boolean; onToggle: () => void }) {
  const tr = useT();
  const bodyId = `channel-${m.id}`;
  const [handle, setHandle] = useState('');
  const [busy, setBusy] = useState(false);
  const [opening, setOpening] = useState(false);
  const awaiting = m.awaiting === 'handle';
  const number = m.link?.replace(/^sms:/, '');

  const connect = async () => {
    setOpening(true);
    await startImessageSignIn(m.id);
    setTimeout(() => setOpening(false), 2500);
  };

  const assign = async () => {
    setBusy(true);
    const res = await configureMessenger({ id: m.id, handle: handle.trim() });
    setBusy(false);
    if (res) setHandle('');
  };

  const remove = () =>
    confirm({
      title: m.handle ? tr('prefs.channels.disconnect.handle', { handle: m.handle }) : tr('prefs.channels.disconnect.from', { name: bot.name, service: 'iMessage' }),
      body: tr('prefs.channels.imessage.disconnectBody'),
      confirmLabel: tr('prefs.channels.disconnect'),
      danger: true,
      onConfirm: async () => {
        const res = await call('messengers.remove', { id: m.id }, { errorTitle: tr('prefs.channels.removeFailed') });
        if (res) setState((s) => ({ messengers: s.messengers.filter((x) => x.id !== m.id) }));
      },
    });

  const setup = awaiting ? (
    <form className="flex flex-col gap-2.5" onSubmit={(e) => { e.preventDefault(); if (handle.trim()) void assign(); }}>
      <h3 className={SETTINGS_ROW_TITLE}>{tr('prefs.channels.imessage.handle')}</h3>
      <div className="flex items-center gap-2">
        <Input
          value={handle} onChange={(e) => setHandle(e.target.value)} autoComplete="tel" spellCheck={false} dir="ltr" autoFocus
          placeholder="+1 415 555 0123" aria-label={tr('prefs.channels.imessage.handle')} className="h-8 max-w-64 text-copy"
        />
        <Button type="submit" size="sm" variant="secondary" loading={busy} disabled={!handle.trim()}>{tr('prefs.common.add')}</Button>
      </div>
    </form>
  ) : !m.signedIn || m.status === 'needs-sign-in' ? (
    <div>
      <Button size="sm" variant="secondary" loading={opening} onClick={() => void connect()}>
        {m.signedIn ? tr('prefs.channels.imessage.signInAgain') : tr('prefs.channels.imessage.connect')}
      </Button>
    </div>
  ) : number ? (
    <div className="flex items-center gap-5">
      <WhatsappQr text={m.link} alt={tr('prefs.channels.imessage.qrAlt')} />
      <div className="flex min-w-0 flex-col items-start gap-1">
        <h3 className={SETTINGS_ROW_TITLE}>{tr('prefs.channels.imessage.text')}</h3>
        <span className="selectable text-[18px] leading-7 font-medium tabular-nums text-fg" dir="ltr">{m.handle ?? number}</span>
      </div>
    </div>
  ) : null;

  return (
    <>
      <ChannelHeader
        kind="imessage" sub={m.signedIn ? m.handle : undefined} bodyId={bodyId} open={open} onToggle={onToggle}
        error={m.error && (m.status === 'error' || m.status === 'needs-sign-in' || awaiting || !m.signedIn) ? m.error : undefined}
        live={m.signedIn ? m.status === 'connected' : undefined}
        badge={awaiting || !m.signedIn ? null : <MessengerBadge m={m} />} waiting={0}
        switchProps={{ label: tr('prefs.channels.answerOn', { name: bot.name, service: 'iMessage' }), checked: m.enabled && m.signedIn, disabled: !m.signedIn, onChange: (enabled) => void configureMessenger({ id: m.id, enabled }) }}
      />
      {open ? (
        <div id={bodyId} className={BODY}>
          {setup}
          {m.signedIn && !awaiting && m.contactCard !== undefined ? (
            <div className="flex items-center gap-3">
              <h3 className={cn(SETTINGS_ROW_TITLE, 'min-w-0 flex-1')}>{tr('prefs.channels.imessage.contactCard')}</h3>
              <Switch label={tr('prefs.channels.imessage.contactCard')} checked={m.contactCard} onChange={(contactCard) => void configureMessenger({ id: m.id, contactCard })} />
            </div>
          ) : null}
          <Footer link={m.signedIn && m.link ? { label: tr('prefs.channels.imessage.openMessages'), url: m.link } : undefined} onRemove={remove} />
        </div>
      ) : null}
    </>
  );
}

function BotMessengers({ bot, messengers, open, toggle }: { bot: Bot; messengers: Messenger[]; open: Set<string>; toggle: (id: string) => void }) {
  const tr = useT();
  const has = (k: MessengerKind) => messengers.some((m) => m.kind === k);
  // LABIB: every channel, the connected ones too: picking one of those opens it
  const offered = KINDS.filter((k) => has(k) || k !== 'imessage' || serverHas(IMESSAGE_FEATURE));
  const [picked, setPicked] = useState<MessengerKind | null>(null);
  const shown = picked && has(picked) ? picked : null;

  const add = async (kind: MessengerKind) => {
    const made = await call('messengers.add', { kind, botId: bot.id }, { errorTitle: tr('prefs.channels.connectFailed') });
    if (made) { setState((s) => ({ messengers: upsertBy(s.messengers, made, byId) })); if (!open.has(made.id)) toggle(made.id); track('channel_added', { channel: kind }); }
    if (made && kind === 'imessage') void startImessageSignIn(made.id);
  };
  const pick = (kind: MessengerKind) => {
    setPicked(kind);
    const m = messengers.find((x) => x.kind === kind);
    if (!m) void add(kind);
    else if (!open.has(m.id)) toggle(m.id);
  };

  return (
    <SettingsGroup
      // LABIB: one group for the agent picked at the top, its channels chosen from a dropdown
      title="Other channels"
      bare
    >
      <SettingsCard>
        <SettingRow title={st('ch.channel')} description={st('ch.channelDesc', { name: keep(bot.name) })}>
          <PickField
            label={st('ch.channel')} placeholder={st('ch.pick')} value={shown ? NAMES[shown] : undefined} leading={shown ? <Mark kind={shown} size={18} bare /> : undefined}
            items={offered.map((k) => ({ label: NAMES[k], leading: <Mark kind={k} size={16} bare />, checked: shown === k, current: shown === k, hint: has(k) ? <PickHint>{st('ch.on')}</PickHint> : undefined, onSelect: () => pick(k) }))}
          />
        </SettingRow>
      </SettingsCard>
      {messengers.length ? (
        <SettingsCard>
          {messengers.map((m) => (m.kind === 'whatsapp'
            ? <WhatsappChannel key={m.id} bot={bot} m={m} open={open.has(m.id)} onToggle={() => toggle(m.id)} />
            : m.kind === 'imessage'
              ? <ImessageChannel key={m.id} bot={bot} m={m} open={open.has(m.id)} onToggle={() => toggle(m.id)} />
              : <MessengerChannel key={m.id} bot={bot} m={m} open={open.has(m.id)} onToggle={() => toggle(m.id)} />))}
        </SettingsCard>
      ) : null}
    </SettingsGroup>
  );
}

/** LABIB: the channels of the agent picked at the top of the page */
export function MessengersPanel({ bot }: { bot: Bot }) {
  const messengers = useStore((s) => s.messengers);
  const [open, setOpen] = useState<Set<string>>(() => new Set());
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const known = new Set<string>(KINDS);
  return <BotMessengers bot={bot} open={open} toggle={toggle} messengers={messengers.filter((m) => m.botId === bot.id && known.has(m.kind))} />;
}
