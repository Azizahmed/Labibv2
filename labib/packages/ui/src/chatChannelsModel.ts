/**
 * What Settings › Channels shows for each platform beside Telegram (ChatChannels.tsx draws it): its fields, whether it
 * needs a public address, its tile, and the Slack app manifest to start from. The checks themselves are the host's
 * (labib/packages/channels); these only say what to type where.
 */
import type { ChatChannel, ChatPlatform } from '@appubot/protocol';

export interface ChannelField {
  key: string;
  secret: boolean;
  required: boolean;
  placeholder: string;
}

export interface ChannelPlatformUi {
  platform: ChatPlatform;
  /** the name, as each platform spells itself (not translated) */
  name: string;
  /** it delivers to a webhook: only a computer with a public address can take it */
  webhook: boolean;
  color: string;
  letter: string;
  fields: ChannelField[];
  /** how a person writes the pairing line there */
  pairCommand: string;
}

export const CHANNEL_PLATFORMS: ChannelPlatformUi[] = [
  {
    platform: 'slack', name: 'Slack', webhook: false, color: '#4A154B', letter: 'S', pairCommand: 'pair',
    fields: [
      { key: 'appToken', secret: true, required: true, placeholder: 'xapp-1-…' },
      { key: 'botToken', secret: true, required: true, placeholder: 'xoxb-…' },
    ],
  },
  {
    platform: 'discord', name: 'Discord', webhook: false, color: '#5865F2', letter: 'D', pairCommand: 'pair',
    fields: [{ key: 'botToken', secret: true, required: true, placeholder: 'MTA…' }],
  },
  {
    platform: 'whatsapp', name: 'WhatsApp', webhook: true, color: '#25D366', letter: 'W', pairCommand: 'pair',
    fields: [
      { key: 'phoneNumberId', secret: false, required: true, placeholder: '106540352242922' },
      { key: 'accessToken', secret: true, required: true, placeholder: 'EAA…' },
      { key: 'appSecret', secret: true, required: true, placeholder: '0123456789abcdef…' },
    ],
  },
  {
    platform: 'teams', name: 'Microsoft Teams', webhook: true, color: '#5059C9', letter: 'T', pairCommand: 'pair',
    fields: [
      { key: 'appId', secret: false, required: true, placeholder: '00000000-0000-0000-0000-000000000000' },
      { key: 'appPassword', secret: true, required: true, placeholder: '••••••••' },
      { key: 'tenantId', secret: false, required: false, placeholder: '00000000-0000-0000-0000-000000000000' },
    ],
  },
];

export const platformUi = (p: ChatPlatform): ChannelPlatformUi => CHANNEL_PLATFORMS.find((x) => x.platform === p)!;

/** The bot a channel answers as: its own pick, else the first bot (the host's rule too). */
export function answersAs(c: Pick<ChatChannel, 'botId'>, botIds: string[]): string | undefined {
  return c.botId && botIds.includes(c.botId) ? c.botId : botIds[0];
}

/** The fields filled in a draft that differ from nothing: what a save sends ('' clears a saved one only when asked). */
export function draftCredentials(draft: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(draft).map(([k, v]) => [k, v.trim()]).filter(([, v]) => v !== ''));
}

/** Whether every required field is saved or typed in now. */
export function credentialsComplete(ui: ChannelPlatformUi, saved: string[], draft: Record<string, string>): boolean {
  return ui.fields.every((f) => !f.required || saved.includes(f.key) || !!draft[f.key]?.trim());
}

/**
 * A Slack app manifest for one bot: Socket Mode on, the events it answers (DMs, @mentions) and the scopes it needs
 * (reading and writing messages and files, people's names). Pasted at api.slack.com/apps → Create New App → From a
 * manifest.
 */
export function slackManifest(botName: string): string {
  const name = (botName.trim() || 'Labib').slice(0, 35);
  return JSON.stringify({
    display_information: { name, description: `${name}, on Labib`.slice(0, 140) },
    features: {
      app_home: { home_tab_enabled: false, messages_tab_enabled: true, messages_tab_read_only_enabled: false },
      bot_user: { display_name: name.toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 80) || 'labib', always_online: true },
    },
    oauth_config: { scopes: { bot: ['app_mentions:read', 'chat:write', 'files:read', 'files:write', 'im:history', 'im:read', 'im:write', 'users:read'] } },
    settings: { event_subscriptions: { bot_events: ['app_mention', 'message.im'] }, interactivity: { is_enabled: false }, org_deploy_enabled: false, socket_mode_enabled: true, token_rotation_enabled: false },
  }, null, 2);
}
