import { useState } from 'react';
import { ChevronDown, ExternalLink, KeyRound, Plus, Trash2, X } from '../../../components/ui/icons';
import type { Bot, Channel, MethodParams } from '@appubot/protocol';
import { Badge, BotAvatar, Button, Icon, Input, Switch, cn } from '../../../components/ui';
import { call, confirm } from '../../../lib/actions';
import { native } from '../../../lib/native';
import { useThisComputer } from '../../cloud/thisComputer';
import { byId, setState, upsertBy, useStore } from '../../../lib/store';
import { optimisticCall } from '../../../lib/optimistic';
import { TelegramMark } from '../brandLogos';
import { settingAnchorId } from '../nav';
import { SETTINGS_ROW, SETTINGS_ROW_DESCRIPTION, SETTINGS_ROW_TITLE, SettingRow, SettingsCard, SettingsGroup } from './shared';
import { MessengersPanel } from './MessengersPanel';
import { AgentPick, firstAgent, telegramOf } from './ChannelPick'; // LABIB: one agent at a time, picked from a dropdown
// LABIB: Slack, Discord, WhatsApp and Teams below Telegram (labib/packages/ui), drawn with these same settings parts
import { ChatChannelsSettings, type ChatChannelsBridge, type ChatChannelsKit } from '@labib/ui/ChatChannels';
import { Copy } from '../../../components/ui/icons';
import { rpc } from '../../../lib/gateway';
// LABIB: the page in the interface's language (labib.set.tg.*, العربية 6)
import { computerName, keep, rich, st, titleWords } from '../settingsWords';

// LABIB: what Labib's chat channels' sections draw with, and how they reach the computer
const LABIB_KIT: ChatChannelsKit = {
  SettingsGroup, SettingsCard, Button, Input, Switch, Badge, Icon,
  icons: { plus: Plus, trash: Trash2, key: KeyRound, copy: Copy, chevron: ChevronDown, x: X },
  row: SETTINGS_ROW, rowTitle: SETTINGS_ROW_TITLE, rowDescription: SETTINGS_ROW_DESCRIPTION,
};
const LABIB_BRIDGE: ChatChannelsBridge = { call, confirm, list: () => rpc('chatChannels.list', {}).catch(() => undefined) };

/** Change a Telegram bot's setup: its switch and allowed users show at once (the token never shows, so it waits). */
async function configure(params: MethodParams<'channels.configure'>, success?: string): Promise<Channel | undefined> {
  if (params.token === undefined) {
    const { id, ...fields } = params;
    return optimisticCall('channels.configure', params, [{ kind: 'patch', coll: 'channels', id, fields }], {
      errorTitle: st('tg.couldNotUpdate'), answered /* LABIB: in the interface's language */: (c) => ({ coll: 'channels', entity: c }),
    });
  }
  const res = await call('channels.configure', params, { errorTitle: st('tg.couldNotUpdate'), success }); // LABIB: in the interface's language
  if (res) setState((s) => ({ channels: upsertBy(s.channels, res, byId) }));
  return res;
}

function StatusBadge({ channel }: { channel: Channel }) {
  // LABIB: in the interface's language
  if (channel.status === 'running') return <Badge tone="success">{st('running')}</Badge>;
  if (channel.status === 'error') return <Badge tone="danger">{st('error')}</Badge>;
  if (!channel.botUsername) return <Badge tone="neutral">{st('tg.notSetUp')}</Badge>;
  return <Badge tone="neutral">{st('stopped')}</Badge>;
}

function AllowedUsers({ channel, first }: { channel: Channel; first: boolean }) {
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);

  const add = async () => {
    const user = draft.trim().replace(/^@/, '');
    if (!user || channel.allowedUsers.includes(user)) { setDraft(''); return; }
    setBusy(true);
    const res = await configure({ id: channel.id, allowedUsers: [...channel.allowedUsers, user] });
    setBusy(false);
    if (res) setDraft('');
  };

  return (
    <div id={first ? settingAnchorId('Allowed users') : undefined} className={cn(SETTINGS_ROW, 'flex scroll-mt-24 flex-col gap-3')}>
      <div className="space-y-0.5">
        {/* LABIB: in the interface's language */}
        <h3 className={SETTINGS_ROW_TITLE}>{titleWords('Allowed users')}</h3>
        <p className={SETTINGS_ROW_DESCRIPTION}>{st('tg.allowedDesc')}</p>
      </div>
      {channel.allowedUsers.length ? (
        <div className="flex flex-wrap gap-1.5">
          {channel.allowedUsers.map((u) => (
            // LABIB: the chip's padding on logical sides, its name kept whole
            <span key={u} className="ab-pill squircle inline-flex items-center gap-1 rounded-control-sm bg-surface-2 py-1 pe-1 ps-2.5 font-mono text-ui text-fg">
              <bdi>{u}</bdi>
              <button
                type="button"
                // LABIB: in the interface's language (العربية 6)
                aria-label={st('removeName', { name: keep(u) })}
                className="ab-pill flex size-5 items-center justify-center rounded-md text-muted hover:bg-surface-2 hover:text-fg"
                onClick={() => void configure({ id: channel.id, allowedUsers: channel.allowedUsers.filter((x) => x !== u) })}
              >
                <Icon icon={X} size={12} />
              </button>
            </span>
          ))}
        </div>
      ) : (
        <p className="text-copy text-muted">{st('tg.nobody') /* LABIB: in the interface's language */}</p>
      )}
      <form className="flex items-center gap-2" onSubmit={(e) => { e.preventDefault(); void add(); }}>
        {/* LABIB: in the interface's language; a username is typed left to right, and the hint reads as the page does */}
        <Input value={draft} onChange={(e) => setDraft(e.target.value)} placeholder={st('tg.userPlaceholder')} className="max-w-72" spellCheck={false} dir={draft ? 'ltr' : 'auto'} />
        <Button type="submit" size="sm" variant="secondary" icon={Plus} loading={busy} disabled={!draft.trim()}>{st('add')}</Button>
      </form>
    </div>
  );
}

/** A bot not on Telegram yet: its card shows this until a token is saved. */
const NOT_CONNECTED: Channel = { id: '', enabled: false, status: 'stopped', allowedUsers: [] };

/**
 * One of your bots on Telegram: a header row, its setup below when opened. A bot without a
 * Telegram bot yet gets one (`channels.add`) when its token is first saved.
 */
function TelegramCard({ bot: linkedBot, channel: linked, first, open, focus, onToggle }: { bot: Bot; channel?: Channel; first: boolean; open: boolean; /** LABIB: opened by a press, so the token field takes the keyboard */ focus: boolean; onToggle: () => void }) {
  const computer = useThisComputer();
  const channel = linked ?? NOT_CONNECTED;
  const [token, setToken] = useState('');
  const [saving, setSaving] = useState(false);
  const bodyId = `telegram-${linkedBot.id}`;

  const saveToken = async () => {
    if (!token.trim()) return;
    setSaving(true);
    let id = linked?.id;
    if (!id) {
      const made = await call('channels.add', { botId: linkedBot.id }, { errorTitle: st('tg.couldNotConnect') }); // LABIB: in the interface's language
      if (made) { setState((s) => ({ channels: upsertBy(s.channels, made, byId) })); id = made.id; }
    }
    // a new token starts the bot too: that is what saving it is for
    const res = id ? await configure({ id, token: token.trim(), ...(channel.botUsername ? {} : { enabled: true }) }, st('tg.tokenSaved') /* LABIB: in the interface's language */) : undefined;
    setSaving(false);
    if (res) setToken('');
  };

  const remove = () =>
    confirm({
      // LABIB: in the interface's language
      title: channel.botUsername ? st('tg.disconnectHandle', { handle: keep(`@${channel.botUsername}`) }) : st('tg.disconnectBot', { name: keep(linkedBot.name) }),
      body: st('tg.disconnectBody'),
      confirmLabel: st('tg.disconnect'),
      danger: true,
      onConfirm: async () => {
        // LABIB: in the interface's language (العربية 6)
        const res = await call('channels.remove', { id: channel.id }, { errorTitle: st('tg.couldNotRemove') });
        if (res) setState((s) => ({ channels: s.channels.filter((c) => c.id !== channel.id) }));
      },
    });

  return (
    <SettingsCard>
      <div id={first ? settingAnchorId('Telegram bot') : undefined} className={cn(SETTINGS_ROW, 'flex scroll-mt-24 items-center gap-3')}>
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-3 text-start" /* LABIB: in the interface's language */
          aria-expanded={open}
          aria-controls={bodyId}
          onClick={onToggle}
        >
          <span className="relative shrink-0">
            <TelegramMark />
            {linkedBot ? (
              <span className="absolute -end-1 -bottom-1 rounded-full bg-surface p-px">{/* LABIB: logical corner */}
                <BotAvatar bot={linkedBot} size={16} still />
              </span>
            ) : null}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-center gap-2">
              <span className={cn(SETTINGS_ROW_TITLE, 'truncate')}>{linkedBot?.name ?? titleWords('Telegram bot') /* LABIB: in the interface's language */}</span>
              <StatusBadge channel={channel} />
            </span>
            <span className={cn('mt-0.5 block truncate', SETTINGS_ROW_DESCRIPTION)}>
              {channel.botUsername ? <bdi>@{channel.botUsername}</bdi> : st('tg.notConnected') /* LABIB: in the interface's language */}
            </span>
          </span>
          <Icon icon={ChevronDown} size={14} className={cn('shrink-0 text-muted transition-transform', open && 'rotate-180')} />
        </button>
        <Switch
          label={st('tg.answerAs', { name: linkedBot?.name ? keep(linkedBot.name) : st('tg.thisBot') }) /* LABIB: in the interface's language */}
          checked={channel.enabled}
          disabled={!channel.botUsername && !channel.enabled}
          onChange={(enabled) => { if (linked) void configure({ id: linked.id, enabled }); }}
        />
      </div>

      {channel.status === 'error' && channel.error ? (
        <div className="selectable bg-danger-soft px-3 py-2.5 text-copy leading-snug text-danger">{channel.error}</div>
      ) : null}

      {open ? (
        <div id={bodyId} className="contents">
          {channel.botUsername ? (
            <div className={cn(SETTINGS_ROW, 'flex items-center gap-2')}>
              <span className={cn('flex-1', SETTINGS_ROW_DESCRIPTION)}>{st('tg.openChat') /* LABIB: in the interface's language */}</span>
              <button
                type="button"
                className="inline-flex items-center gap-1 text-copy text-link hover:underline"
                onClick={() => void native().openExternal(`https://t.me/${channel.botUsername}`)}
              >
                <bdi>@{channel.botUsername}</bdi>{/* LABIB: kept whole */}
                <Icon icon={ExternalLink} size={12} />
              </button>
            </div>
          ) : null}

          <div id={first ? settingAnchorId('Bot token') : undefined} className={cn(SETTINGS_ROW, 'scroll-mt-24')}>
            <form className="flex flex-col gap-1.5" onSubmit={(e) => { e.preventDefault(); void saveToken(); }}>
              <label htmlFor={`${bodyId}-token`} className={SETTINGS_ROW_TITLE}>{titleWords('Bot token') /* LABIB: in the interface's language */}</label>
              <div className="flex items-center gap-2">
                <Input
                  id={`${bodyId}-token`} type="password" value={token} onChange={(e) => setToken(e.target.value)} autoComplete="off" spellCheck={false}
                  placeholder={channel.botUsername ? st('tg.tokenPlaceholder') : '123456789:AA...' /* LABIB: in the interface's language */}
                  className="font-mono text-copy"
                  autoFocus={focus && !channel.botUsername}
                />
                {/* LABIB: in the interface's language */}
                <Button type="submit" variant="primary" icon={KeyRound} loading={saving} disabled={!token.trim()}>{st('save')}</Button>
              </div>
              <span className={SETTINGS_ROW_DESCRIPTION}>
                {/* LABIB: in the interface's language (العربية 6) */}
                {rich('tg.tokenHelp', { botfather: <bdi className="font-mono">@BotFather</bdi> }, { computer: computerName(computer) })}
              </span>
            </form>
          </div>

          {channel.pairingCode ? (
            <div className={cn(SETTINGS_ROW, 'flex items-center gap-5')}>
              <div className="min-w-0 flex-1 space-y-0.5">
                {/* LABIB: in the interface's language; the command and the handle kept whole */}
                <h3 className={SETTINGS_ROW_TITLE}>{st('tg.pairTitle')}</h3>
                <div className={SETTINGS_ROW_DESCRIPTION}>
                  {rich('tg.pairBody', {
                    command: <bdi className="selectable font-mono text-fg-2">/pair {channel.pairingCode}</bdi>,
                    who: channel.botUsername ? <bdi>@{channel.botUsername}</bdi> : st('tg.thisBot'),
                  })}
                </div>
              </div>
              <span className="selectable ab-pill squircle rounded-control bg-surface-2 px-3.5 py-1.5 font-mono text-[20px] font-medium tracking-[0.25em] text-fg">
                {channel.pairingCode}
              </span>
            </div>
          ) : null}

          {linked ? <AllowedUsers channel={channel} first={first} /> : null}

          {linked ? (
            <div className={cn(SETTINGS_ROW, 'flex justify-end')}>
              <Button size="sm" variant="ghost" icon={Trash2} onClick={remove}>{st('tg.disconnect') /* LABIB: in the interface's language */}</Button>
            </div>
          ) : null}
        </div>
      ) : null}
    </SettingsCard>
  );
}

export function ChannelsSection() {
  const computer = useThisComputer(); // LABIB: its name, for the chat channels' sections
  const channels = useStore((s) => s.channels);
  const bots = useStore((s) => s.bots);
  const messengers = useStore((s) => s.messengers);
  // LABIB: one agent at a time, picked from a dropdown; its Telegram setup is open until folded
  const [picked, setPicked] = useState<string | null>(null);
  const [fold, setFold] = useState<{ open: boolean; pressed: boolean }>({ open: true, pressed: false });
  // the agent it opens on stays while channels come and go
  const [opensOn, setOpensOn] = useState<string | undefined>(undefined);
  const first = bots.some((b) => b.id === opensOn) ? opensOn : firstAgent(bots, channels, messengers);
  if (first !== opensOn) setOpensOn(first);
  const bot = bots.find((b) => b.id === picked) ?? bots.find((b) => b.id === first);
  const pick = (id: string) => { setPicked(id); setFold({ open: true, pressed: false }); };

  return (
    <div className="space-y-6">
      {bot ? (
        <SettingsCard>
          <SettingRow title={st('ch.agent')} description={st('ch.agentDesc')}>
            <AgentPick bots={bots} channels={channels} messengers={messengers} value={bot.id} onPick={pick} />
          </SettingRow>
        </SettingsCard>
      ) : null}
      <SettingsGroup
        title="Telegram"
        description={rich('tg.desc', { botfather: <bdi>@BotFather</bdi> }) /* LABIB: in the interface's language */}
        bare
      >
        {bot ? (
          <TelegramCard key={bot.id} bot={bot} channel={telegramOf(bots, channels, bot.id)} first open={fold.open} focus={fold.pressed} onToggle={() => setFold((f) => ({ open: !f.open, pressed: true }))} />
        ) : (
          <SettingsCard>
            <div id={settingAnchorId('Telegram bot')} className={cn(SETTINGS_ROW, 'flex scroll-mt-24 items-center gap-3')}>
              <TelegramMark />
              <div className="min-w-0 flex-1">
                {/* LABIB: in the interface's language */}
                <h3 className={SETTINGS_ROW_TITLE}>{st('tg.noBots')}</h3>
                <p className={SETTINGS_ROW_DESCRIPTION}>{st('tg.noBotsBody')}</p>
              </div>
            </div>
          </SettingsCard>
        )}
      </SettingsGroup>
      {/* Direct linked messengers (WhatsApp QR/pairing, iMessage Photon + vCard, Slack Socket Mode, Discord) */}
      {bot ? <MessengersPanel key={bot.id} bot={bot} /> : null}
      {/* LABIB: Slack, Discord, WhatsApp and Teams beside Telegram (@labib/ui) */}
      <ChatChannelsSettings kit={LABIB_KIT} bridge={LABIB_BRIDGE} bots={bots} computerName={computerName(computer)} /* LABIB: in the interface's language */ />
    </div>
  );
}
