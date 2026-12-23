/**
 * Settings › Connectivity (the tab that was Telegram), beside Telegram: Slack, Discord, WhatsApp and Microsoft Teams, a group each, a card per bot of
 * the person's own there (connect, switch off, pair, allowed users, disconnect). It draws with the app's own settings
 * parts (`kit`, from apps/desktop's Channels.tsx) so it reads like Telegram's cards, and reaches the computer through
 * `bridge` (`chatChannels.*`). WhatsApp and Teams need a public address to deliver to: on a computer without one their
 * group says so plainly and offers nothing to connect.
 */
import { useCallback, useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import type { Bot, ChatChannel, ChatPlatform, MethodParams, MethodResult } from '@appubot/protocol';
import { BotAvatar } from './BotAvatar';
import { CHANNEL_PLATFORMS, answersAs, credentialsComplete, draftCredentials, platformUi, slackManifest, type ChannelPlatformUi } from './chatChannelsModel';
import { useLang } from './lang';

type ChatMethod = 'chatChannels.list' | 'chatChannels.configure' | 'chatChannels.remove';

export interface ChatChannelsBridge {
  /** a call with the app's error toast (undefined when it failed) */
  call<M extends ChatMethod>(method: M, params: MethodParams<M>, opts?: { errorTitle?: string; success?: string }): Promise<MethodResult<M> | undefined>;
  /** the list, quietly (a computer from before has no such method) */
  list(): Promise<MethodResult<'chatChannels.list'> | undefined>;
  confirm(o: { title: string; body: string; confirmLabel: string; danger?: boolean; onConfirm: () => void | Promise<void> }): void;
}

/* eslint-disable @typescript-eslint/no-explicit-any -- the app's own components, whose prop types live there */
export interface ChatChannelsKit {
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; bare?: boolean; children: ReactNode }>;
  SettingsCard: ComponentType<{ children: ReactNode }>;
  Button: ComponentType<any>;
  Input: ComponentType<any>;
  Switch: ComponentType<{ checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label: string }>;
  Badge: ComponentType<{ tone?: 'neutral' | 'success' | 'danger'; children: ReactNode }>;
  Icon: ComponentType<{ icon: any; size?: number; className?: string }>;
  icons: { plus: any; trash: any; key: any; copy: any; chevron: any; x: any };
  row: string;
  rowTitle: string;
  rowDescription: string;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const cx = (...c: (string | false | undefined)[]): string => c.filter(Boolean).join(' ');
const POLL_MS = 3000;

function PlatformLogo({ platform }: { platform: ChatPlatform }) {
  switch (platform) {
    case 'slack':
      return (
        <svg viewBox="0 0 24 24" width="21" height="21" fill="none" aria-hidden="true">
          <path d="M6.042 15.164a2.12 2.12 0 1 1-2.12-2.12h2.12v2.12Zm1.068 0a2.12 2.12 0 1 1 4.24 0v5.316a2.12 2.12 0 1 1-4.24 0v-5.316Z" fill="#E01E5A" />
          <path d="M9.23 6.042a2.12 2.12 0 1 1 2.12-2.12v2.12H9.23Zm0 1.068a2.12 2.12 0 1 1 0 4.24H3.914a2.12 2.12 0 1 1 0-4.24H9.23Z" fill="#36C5F0" />
          <path d="M18.352 9.23a2.12 2.12 0 1 1 2.12 2.12h-2.12V9.23Zm-1.068 0a2.12 2.12 0 1 1-4.24 0V3.914a2.12 2.12 0 1 1 4.24 0V9.23Z" fill="#2EB67D" />
          <path d="M15.164 18.352a2.12 2.12 0 1 1-2.12 2.12v-2.12h2.12Zm0-1.068a2.12 2.12 0 1 1 0-4.24h5.316a2.12 2.12 0 1 1 0 4.24h-5.316Z" fill="#ECB22E" />
        </svg>
      );
    case 'discord':
      return (
        <svg viewBox="0 0 24 24" width="21" height="21" fill="#FFFFFF" aria-hidden="true">
          <path d="M19.73 4.87A18.2 18.2 0 0 0 15.24 3.5c-.2.35-.42.82-.58 1.2a16.8 16.8 0 0 0-5.32 0c-.16-.38-.38-.85-.58-1.2a18.1 18.1 0 0 0-4.5 1.37C1.42 9.15.65 13.32 1.04 17.43a18.4 18.4 0 0 0 5.52 2.79c.45-.61.85-1.26 1.19-1.95-.65-.24-1.27-.55-1.85-.9.15-.11.3-.23.44-.35 3.57 1.65 7.45 1.65 10.98 0 .14.12.29.24.44.35-.58.35-1.2.66-1.85.9.34.69.74 1.34 1.19 1.95a18.3 18.3 0 0 0 5.53-2.79c.46-4.76-.78-8.89-2.86-12.56ZM8.35 14.9c-1.07 0-1.95-.98-1.95-2.19s.86-2.19 1.95-2.19c1.1 0 1.97.99 1.95 2.19 0 1.21-.86 2.19-1.95 2.19Zm7.3 0c-1.07 0-1.95-.98-1.95-2.19s.86-2.19 1.95-2.19c1.1 0 1.97.99 1.95 2.19 0 1.21-.85 2.19-1.95 2.19Z" />
        </svg>
      );
    case 'whatsapp':
      return (
        <svg viewBox="0 0 24 24" width="21" height="21" fill="#FFFFFF" aria-hidden="true">
          <path d="M12.04 2C6.54 2 2.08 6.46 2.08 11.96c0 1.76.46 3.48 1.33 4.99L2 22l5.18-1.36a9.92 9.92 0 0 0 4.86 1.24h.01c5.49 0 9.95-4.46 9.95-9.96 0-2.66-1.04-5.16-2.92-7.04A9.89 9.89 0 0 0 12.04 2Zm5.8 14.12c-.24.68-1.42 1.3-1.96 1.38-.5.08-1.13.11-1.82-.11-.42-.14-.96-.32-1.66-.62-2.92-1.26-4.82-4.2-4.96-4.4-.15-.19-1.18-1.57-1.18-3 0-1.42.75-2.12 1.01-2.41.27-.29.58-.36.78-.36.19 0 .39 0 .56.01.18.01.42-.07.66.5.24.58.83 2.01.9 2.16.07.15.12.32.02.51-.1.19-.15.31-.29.48-.15.17-.31.38-.44.51-.15.15-.3.31-.13.6.17.29.76 1.25 1.63 2.02 1.12 1 2.06 1.31 2.35 1.46.29.15.46.12.63-.07.17-.19.73-.85.92-1.14.19-.29.39-.24.66-.15.27.1 1.7.8 1.99.95.29.15.49.22.56.34.07.12.07.7-.17 1.38Z" />
        </svg>
      );
    case 'teams':
      return (
        <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
          <circle cx="17.5" cy="7.5" r="2.2" fill="#C7D2FE" />
          <path d="M15.6 10.6h4.2c.88 0 1.6.72 1.6 1.6v3.3a3 3 0 0 1-3 3h-1.2a2.6 2.6 0 0 1-1.6-.55v-7.35Z" fill="#A5B4FC" />
          <circle cx="12.6" cy="6.2" r="2.7" fill="#FFFFFF" />
          <path d="M9.6 9.8h6.2c1.1 0 2 .9 2 2v4.4a4.2 4.2 0 0 1-4.2 4.2h-1.4a4.2 4.2 0 0 1-2.6-.9V9.8Z" fill="#E0E7FF" />
          <rect x="2.6" y="7.4" width="9.8" height="9.8" rx="2.1" fill="#464EB8" stroke="#FFFFFF" strokeWidth="0.9" />
          <path d="M5.4 10.2h4.2v1.2H8.15v3.4H6.85v-3.4H5.4v-1.2Z" fill="#FFFFFF" />
        </svg>
      );
  }
}

function Mark({ ui, bot }: { ui: ChannelPlatformUi; bot?: Bot }) {
  const isSlack = ui.platform === 'slack';
  return (
    <span className="relative shrink-0">
      <span
        aria-hidden
        style={{
          width: 36,
          height: 36,
          borderRadius: 10,
          background: isSlack ? '#FFFFFF' : ui.color,
          boxShadow: isSlack ? 'inset 0 0 0 1px rgba(0,0,0,0.12)' : 'none',
          color: '#fff',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
        }}
      >
        <PlatformLogo platform={ui.platform} />
      </span>
      {bot ? <span className="absolute -end-1 -bottom-1 rounded-full bg-surface p-px"><BotAvatar bot={bot} size={16} still /></span> : null}
    </span>
  );
}

function CopyRow({ kit, label, value }: { kit: ChatChannelsKit; label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = () => { void navigator.clipboard?.writeText(value).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined); };
  return (
    <div className={cx(kit.row, 'flex items-center gap-2')}>
      <div className="min-w-0 flex-1 space-y-0.5">
        <h3 className={kit.rowTitle}>{label}</h3>
        <div dir="ltr" className="selectable font-mono text-fg-2" style={{ wordBreak: 'break-all', textAlign: 'start' }}>{value}</div>
      </div>
      <kit.Button size="sm" variant="secondary" icon={kit.icons.copy} onClick={copy}>{copied ? t('labib.channels.copied') : t('labib.channels.copy')}</kit.Button>
    </div>
  );
}

function AllowedUsers({ kit, channel, ui, save }: { kit: ChatChannelsKit; channel: ChatChannel; ui: ChannelPlatformUi; save: (p: Partial<MethodParams<'chatChannels.configure'>>) => Promise<unknown> }) {
  const [draft, setDraft] = useState('');
  const add = async () => {
    const user = draft.trim();
    if (!user || channel.allowedUsers.includes(user)) { setDraft(''); return; }
    await save({ allowedUsers: [...channel.allowedUsers, user] });
    setDraft('');
  };
  return (
    <div className={cx(kit.row, 'flex flex-col gap-2')}>
      <div className="space-y-0.5">
        <h3 className={kit.rowTitle}>{t('labib.channels.allowed')}</h3>
        <p className={kit.rowDescription}>{t('labib.channels.allowedBody', { platform: ui.name })}</p>
      </div>
      {channel.allowedUsers.length ? (
        <div className="flex flex-wrap gap-1.5">
          {channel.allowedUsers.map((u) => (
            <span key={u} dir="ltr" className="ab-pill squircle inline-flex items-center gap-1 rounded-control-sm bg-surface-2 py-1 pe-1 ps-2.5 font-mono text-ui text-fg">
              {u}
              <button type="button" aria-label={t('labib.channels.removeUser', { user: u })} className="ab-pill flex size-5 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"
                onClick={() => void save({ allowedUsers: channel.allowedUsers.filter((x) => x !== u) })}>
                <kit.Icon icon={kit.icons.x} size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : <p className="text-copy text-muted">{t('labib.channels.nobody')}</p>}
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        <kit.Input dir={draft ? 'ltr' : 'auto'} value={draft} onChange={(e: { target: { value: string } }) => setDraft(e.target.value)} placeholder={t('labib.channels.addUser')} className="max-w-72" spellCheck={false} />
        <kit.Button type="submit" size="sm" variant="secondary" icon={kit.icons.plus} disabled={!draft.trim()}>{t('labib.channels.addUserButton')}</kit.Button>
      </form>
    </div>
  );
}

function ChannelCard({ kit, bridge, channel, bots, computerName, open, onToggle, refresh }: {
  kit: ChatChannelsKit; bridge: ChatChannelsBridge; channel: ChatChannel; bots: Bot[]; computerName: string;
  open: boolean; onToggle: () => void; refresh: () => void;
}) {
  const ui = platformUi(channel.platform);
  const botId = answersAs(channel, bots.map((b) => b.id));
  const bot = bots.find((b) => b.id === botId);
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const errorTitle = t('labib.channels.error', { platform: ui.name });
  const save = async (p: Partial<MethodParams<'chatChannels.configure'>>, success?: string) => {
    const res = await bridge.call('chatChannels.configure', { id: channel.id, ...p }, { errorTitle, ...(success ? { success } : {}) });
    refresh();
    return res;
  };
  const connect = async () => {
    setSaving(true);
    const res = await save({ credentials: draftCredentials(draft), enabled: true }, t('labib.channels.savedToast', { platform: ui.name }));
    setSaving(false);
    if (res) setDraft({});
  };
  const remove = () => bridge.confirm({
    title: t('labib.channels.disconnectTitle', { bot: bot?.name ?? ui.name, platform: ui.name }),
    body: t('labib.channels.disconnectBody'),
    confirmLabel: t('labib.channels.disconnect'),
    danger: true,
    onConfirm: async () => { await bridge.call('chatChannels.remove', { id: channel.id }, { errorTitle }); refresh(); },
  });
  const status = channel.status === 'running' ? <kit.Badge tone="success">{t('labib.channels.status.running')}</kit.Badge>
    : channel.status === 'error' ? <kit.Badge tone="danger">{t('labib.channels.status.error')}</kit.Badge>
      : <kit.Badge tone="neutral">{channel.handle ? t('labib.channels.status.stopped') : t('labib.channels.status.setup')}</kit.Badge>;
  const bodyId = `chat-channel-${channel.id}`;
  const ready = credentialsComplete(ui, channel.saved, draft);

  return (
    <kit.SettingsCard>
      <div className={cx(kit.row, 'flex items-center gap-2')}>
        <button type="button" className="flex min-w-0 flex-1 items-center gap-3" style={{ textAlign: 'start' }} aria-expanded={open} aria-controls={bodyId} onClick={onToggle}>
          <Mark ui={ui} {...(bot ? { bot } : {})} />
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className={cx(kit.rowTitle, 'truncate')}>{bot?.name ?? ui.name}</span>
              {status}
            </span>
            <span dir="auto" className={cx('mt-0.5 block truncate', kit.rowDescription)}>{channel.handle ?? t('labib.channels.notConnected')}</span>
          </span>
          <kit.Icon icon={kit.icons.chevron} size={14} className={cx('shrink-0 text-muted transition-transform', open && 'rotate-180')} />
        </button>
        <kit.Switch label={t('labib.channels.answerAs', { platform: ui.name, bot: bot?.name ?? '' })} checked={channel.enabled}
          disabled={!channel.saved.length && !channel.enabled} onChange={(enabled) => void save({ enabled })} />
      </div>

      {channel.locked || (channel.status === 'error' && channel.error)
        ? <div dir="auto" className="selectable bg-danger-soft px-3 py-2.5 text-copy leading-snug text-danger">{channel.locked ? t('labib.channels.locked', { platform: ui.name }) : channel.error}</div>
        : null}

      {open ? (
        <div id={bodyId} className="contents">
          {bots.length > 1 ? (
            <div className={cx(kit.row, 'flex items-center gap-2')}>
              <label htmlFor={`${bodyId}-bot`} className={cx('flex-1', kit.rowTitle)}>{t('labib.channels.answersAs')}</label>
              <select id={`${bodyId}-bot`} value={botId ?? ''} onChange={(e) => void save({ botId: e.target.value })}
                style={{ background: 'var(--ab-surface-2, transparent)', color: 'inherit', borderRadius: 8, padding: '4px 8px', border: '1px solid var(--ab-hairline, #8884)' }}>
                {bots.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </div>
          ) : null}

          <div className={kit.row}>
            <form className="flex flex-col gap-2" onSubmit={(e) => { e.preventDefault(); void connect(); }}>
              {ui.fields.map((f) => {
                const saved = channel.saved.includes(f.key);
                return (
                  <div key={f.key} className="flex flex-col gap-1.5">
                    <label htmlFor={`${bodyId}-${f.key}`} className={kit.rowTitle}>{t(`labib.channels.${ui.platform}.${f.key}`)}</label>
                    <kit.Input id={`${bodyId}-${f.key}`} dir={saved && !draft[f.key] ? 'auto' : 'ltr'} type={f.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} className="font-mono text-copy"
                      value={draft[f.key] ?? ''} onChange={(e: { target: { value: string } }) => setDraft((d) => ({ ...d, [f.key]: e.target.value }))}
                      placeholder={saved ? t('labib.channels.saved') : f.placeholder} />
                    <span className={kit.rowDescription}>{t(`labib.channels.${ui.platform}.${f.key}Hint`)}</span>
                  </div>
                );
              })}
              <div className="flex items-center gap-2">
                <span className={cx('min-w-0 flex-1', kit.rowDescription)}>{t('labib.channels.stays', { computer: computerName })}</span>
                <kit.Button type="submit" variant="primary" icon={kit.icons.key} loading={saving} disabled={!ready || (!Object.keys(draftCredentials(draft)).length && channel.enabled)}>{t('labib.channels.save')}</kit.Button>
              </div>
            </form>
          </div>

          {channel.platform === 'whatsapp' && channel.webhookUrl ? <CopyRow kit={kit} label={t('labib.channels.whatsapp.callback')} value={channel.webhookUrl} /> : null}
          {channel.platform === 'whatsapp' && channel.webhookUrl && channel.verifyToken ? <CopyRow kit={kit} label={t('labib.channels.whatsapp.verifyToken')} value={channel.verifyToken} /> : null}
          {channel.platform === 'teams' && channel.webhookUrl ? <CopyRow kit={kit} label={t('labib.channels.teams.endpoint')} value={channel.webhookUrl} /> : null}

          {channel.pairingCode ? (
            <div className={cx(kit.row, 'flex items-center gap-2')}>
              <div className="min-w-0 flex-1 space-y-0.5">
                <h3 className={kit.rowTitle}>{t('labib.channels.pairTitle', { platform: ui.name })}</h3>
                <div className={kit.rowDescription}>{t('labib.channels.pairBody', { command: `${ui.pairCommand} ${channel.pairingCode}` })}</div>
              </div>
              <span dir="ltr" className="selectable ab-pill squircle rounded-control bg-surface-2 px-3.5 py-1.5 font-mono text-[20px] font-medium tracking-[0.25em] text-fg">{channel.pairingCode}</span>
            </div>
          ) : null}

          <AllowedUsers kit={kit} channel={channel} ui={ui} save={save} />

          <div className={cx(kit.row, 'flex items-center gap-2')}>
            <span className="min-w-0 flex-1" />
            <kit.Button size="sm" variant="ghost" icon={kit.icons.trash} onClick={remove}>{t('labib.channels.disconnect')}</kit.Button>
          </div>
        </div>
      ) : null}
    </kit.SettingsCard>
  );
}

function PlatformGroup({ kit, bridge, ui, channels, bots, computerName, publicUrl, open, toggle, refresh }: {
  kit: ChatChannelsKit; bridge: ChatChannelsBridge; ui: ChannelPlatformUi; channels: ChatChannel[]; bots: Bot[]; computerName: string;
  publicUrl: string | null; open: Set<string>; toggle: (id: string) => void; refresh: () => void;
}) {
  const [adding, setAdding] = useState(false);
  const blocked = ui.webhook && !publicUrl;
  const add = async () => {
    setAdding(true);
    const taken = new Set(channels.map((c) => answersAs(c, bots.map((b) => b.id))));
    const botId = bots.find((b) => !taken.has(b.id))?.id ?? bots[0]?.id;
    const made = await bridge.call('chatChannels.configure', { platform: ui.platform, ...(botId ? { botId } : {}) }, { errorTitle: t('labib.channels.error', { platform: ui.name }) });
    setAdding(false);
    if (made) { toggle(made.id); refresh(); }
  };
  const [copied, setCopied] = useState(false);
  const copyManifest = () => {
    const name = bots.find((b) => !channels.some((c) => c.botId === b.id))?.name ?? bots[0]?.name ?? 'Labib';
    void navigator.clipboard?.writeText(slackManifest(name)).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => undefined);
  };
  return (
    <kit.SettingsGroup title={t(`labib.channels.${ui.platform}.title`)} description={t(`labib.channels.${ui.platform}.about`)} bare>
      <div className="flex flex-col gap-2">
        {channels.map((c) => <ChannelCard key={c.id} kit={kit} bridge={bridge} channel={c} bots={bots} computerName={computerName} open={open.has(c.id)} onToggle={() => toggle(c.id)} refresh={refresh} />)}
        <kit.SettingsCard>
          <div className={cx(kit.row, 'flex items-center gap-3')}>
            <Mark ui={ui} />
            <div className="min-w-0 flex-1 space-y-0.5">
              <p dir="auto" className={kit.rowDescription}>
                {blocked ? t('labib.channels.noPublicUrl', { platform: ui.name }) : !bots.length ? t('labib.channels.noBots', { platform: ui.name }) : t(`labib.channels.${ui.platform}.steps`)}
              </p>
            </div>
          </div>
          {!blocked && bots.length ? (
            <div className={cx(kit.row, 'flex items-center gap-2')}>
              <span className="min-w-0 flex-1" />
              {ui.platform === 'slack' ? <kit.Button size="sm" variant="secondary" icon={kit.icons.copy} onClick={copyManifest}>{copied ? t('labib.channels.copied') : t('labib.channels.slack.manifest')}</kit.Button> : null}
              <kit.Button size="sm" variant="secondary" icon={kit.icons.plus} loading={adding} onClick={() => void add()}>{t('labib.channels.add', { platform: ui.name })}</kit.Button>
            </div>
          ) : null}
        </kit.SettingsCard>
      </div>
    </kit.SettingsGroup>
  );
}

export function ChatChannelsSettings({ kit, bridge, bots, computerName, initial, initialOpen }: {
  kit: ChatChannelsKit; bridge: ChatChannelsBridge; bots: Bot[]; computerName: string;
  /** what to show before the first list comes (tests) */
  initial?: MethodResult<'chatChannels.list'>;
  initialOpen?: string[];
}) {
  useLang(); // draws again in the other language
  const [state, setState] = useState<MethodResult<'chatChannels.list'> | null>(initial ?? null);
  const [open, setOpen] = useState<Set<string>>(() => new Set(initialOpen));
  const refresh = useCallback(() => { void bridge.list().then((r) => { if (r) setState(r); }); }, [bridge]);
  useEffect(() => {
    refresh();
    const timer = setInterval(() => { if (typeof document === 'undefined' || document.visibilityState === 'visible') refresh(); }, POLL_MS);
    return () => clearInterval(timer);
  }, [refresh]);
  const toggle = (id: string) => setOpen((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  // a computer whose core has no chat channels (one from before them): nothing to show
  if (!state) return null;
  return (
    <>
      {CHANNEL_PLATFORMS.map((ui) => (
        <PlatformGroup key={ui.platform} kit={kit} bridge={bridge} ui={ui} channels={state.channels.filter((c) => c.platform === ui.platform)}
          bots={bots} computerName={computerName} publicUrl={state.publicUrl} open={open} toggle={toggle} refresh={refresh} />
      ))}
    </>
  );
}

export type { ChatPlatform };
