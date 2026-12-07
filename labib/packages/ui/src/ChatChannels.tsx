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

function Mark({ ui, bot }: { ui: ChannelPlatformUi; bot?: Bot }) {
  return (
    <span className="relative shrink-0">
      <span aria-hidden style={{ width: 36, height: 36, borderRadius: 10, background: ui.color, color: '#fff', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', fontWeight: 700, fontSize: 17 }}>{ui.letter}</span>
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
        <kit.Input dir="ltr" value={draft} onChange={(e: { target: { value: string } }) => setDraft(e.target.value)} placeholder={t('labib.channels.addUser')} className="max-w-72" spellCheck={false} />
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
                    <kit.Input id={`${bodyId}-${f.key}`} dir="ltr" type={f.secret ? 'password' : 'text'} autoComplete="off" spellCheck={false} className="font-mono text-copy"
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
