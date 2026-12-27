// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
// Settings › Connectivity's dropdowns: which agent the page is about, and which channel to connect or open. One agent at
// a time in place of a card for every agent, which was a long page once there were a few.
import type { ReactNode } from 'react';
import type { Bot, Channel, Messenger, MessengerKind } from '@appubot/protocol';
import { BotAvatar, Icon, Menu, cn, type MenuItem } from '../../../components/ui';
import { ChevronDown } from '../../../components/ui/icons';
import { st } from '../settingsWords';

export const CHANNEL_NAMES: Record<MessengerKind, string> = { slack: 'Slack', discord: 'Discord', whatsapp: 'WhatsApp', imessage: 'iMessage' };

/** the Telegram channel that answers as this agent (one without a pick answers as the first agent) */
export const telegramOf = (bots: readonly Bot[], channels: readonly Channel[], botId: string): Channel | undefined =>
  channels.find((c) => (c.botId && bots.some((b) => b.id === c.botId) ? c.botId : bots[0]?.id) === botId);

/** what an agent is on already, by name: Telegram once it has a bot there, then its other channels */
export function channelsOf(bots: readonly Bot[], channels: readonly Channel[], messengers: readonly Messenger[], botId: string): string[] {
  const names = messengers.filter((m) => m.botId === botId).map((m) => CHANNEL_NAMES[m.kind as MessengerKind]).filter(Boolean);
  return [...(telegramOf(bots, channels, botId)?.botUsername ? ['Telegram'] : []), ...new Set(names)];
}

/** the agent the page opens on: the first that is on a channel, else the first */
export const firstAgent = (bots: readonly Bot[], channels: readonly Channel[], messengers: readonly Messenger[]): string | undefined =>
  (bots.find((b) => channelsOf(bots, channels, messengers, b.id).length) ?? bots[0])?.id;

/** a dropdown that shows a picture beside each choice, which a plain select can't */
export function PickField({ label, leading, value, placeholder, items }: { label: string; leading?: ReactNode; value?: string; placeholder?: string; items: MenuItem[] }) {
  return (
    <Menu
      label={label} matchWidth align="end" anchorClassName="w-full sm:w-auto" className="min-w-[220px]"
      trigger={(p) => (
        <button
          {...p} type="button" aria-label={value ? `${label}: ${value}` : label}
          className="squircle flex h-9 w-full min-w-0 items-center gap-2 rounded-control bg-surface-2 px-3 text-start text-copy text-fg outline-none focus-visible:ring-2 focus-visible:ring-[var(--ab-ring)] sm:w-60"
        >
          {leading}
          <bdi className={cn('min-w-0 flex-1 truncate', !value && 'text-muted')}>{value ?? placeholder}</bdi>
          <Icon icon={ChevronDown} size={14} className="shrink-0 text-muted" />
        </button>
      )}
      items={items}
    />
  );
}

/** a quiet word at a choice's end */
export const PickHint = ({ children }: { children: ReactNode }) => <span className="ms-4 max-w-40 shrink-0 truncate text-note text-muted">{children}</span>;

/** the agent, by its picture and name; each one's channels at the row's end */
export function AgentPick({ bots, channels, messengers, value, onPick }: { bots: Bot[]; channels: Channel[]; messengers: Messenger[]; value: string; onPick: (id: string) => void }) {
  const bot = bots.find((b) => b.id === value);
  return (
    <PickField
      label={st('ch.agent')} value={bot?.name} leading={bot ? <BotAvatar bot={bot} size={20} still /> : undefined}
      items={bots.map((b) => ({
        label: b.name, leading: <BotAvatar bot={b} size={16} still />, current: b.id === value, checked: b.id === value,
        hint: <PickHint>{channelsOf(bots, channels, messengers, b.id).join(' · ')}</PickHint>, onSelect: () => onPick(b.id),
      }))}
    />
  );
}
