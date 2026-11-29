/**
 * Settings › Channels' Slack, Discord, WhatsApp and Teams sections, drawn with a stand-in for the app's settings parts:
 * what a computer without a public address offers (and says plainly it can't), what a cloud computer shows for
 * WhatsApp (the callback URL and verify token to give Meta), the pairing code, and the same in Arabic. Then the
 * model: the Slack manifest, what a save sends.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { Bot, ChatChannel } from '@appubot/protocol';
import { ChatChannelsSettings, type ChatChannelsBridge, type ChatChannelsKit } from '../src/ChatChannels';
import { CHANNEL_PLATFORMS, credentialsComplete, draftCredentials, platformUi, slackManifest } from '../src/chatChannelsModel';
import { installTranslations } from '../src/i18n';

const h = createElement;
const kit: ChatChannelsKit = {
  SettingsGroup: ({ title, description, children }: { title?: string; description?: ReactNode; children: ReactNode }) => h('section', null, h('h2', null, title), h('p', null, description), children),
  SettingsCard: ({ children }: { children: ReactNode }) => h('div', { className: 'card' }, children),
  Button: ({ children, loading: _l, icon: _i, variant: _v, size: _s, ...rest }: Record<string, unknown>) => h('button', rest, children as ReactNode),
  Input: (p: Record<string, unknown>) => h('input', p),
  Switch: ({ checked, label }: { checked: boolean; label: string }) => h('input', { type: 'checkbox', 'aria-label': label, defaultChecked: checked }),
  Badge: ({ children }: { children: ReactNode }) => h('em', null, children),
  Icon: () => null,
  icons: { plus: null, trash: null, key: null, copy: null, chevron: null, x: null },
  row: 'row', rowTitle: 'title', rowDescription: 'desc',
};
const bridge: ChatChannelsBridge = {
  call: async () => { throw new Error('not called while rendering'); },
  list: async () => undefined,
  confirm: () => undefined,
};
const bot = { id: 'bot_1', name: 'Ledger', shape: 'circle', color: '#336699' } as unknown as Bot;
const whatsapp: ChatChannel = {
  id: 'whatsapp-1', platform: 'whatsapp', botId: 'bot_1', enabled: true, status: 'running', allowedUsers: ['966500000001'], pairingCode: '424242',
  handle: 'Ledger (+1 555 010 0000)', saved: ['phoneNumberId', 'accessToken', 'appSecret'],
  webhookUrl: 'https://ab12cd.c.labib.bot/hooks/whatsapp/whatsapp-1', verifyToken: 'verify-me-0123456789',
};
const render = (o: { channels?: ChatChannel[]; publicUrl?: string | null; open?: string[] } = {}) =>
  renderToStaticMarkup(h(ChatChannelsSettings, { kit, bridge, bots: [bot], computerName: 'Mac mini', initial: { channels: o.channels ?? [], publicUrl: o.publicUrl ?? null }, initialOpen: o.open ?? [] }));

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

describe('the chat channels’ settings', () => {
  it('offers Slack and Discord on a computer without a public address, and says WhatsApp and Teams can’t work there', () => {
    setLocale('en');
    const out = render();
    expect(out).toContain('Add a Slack bot');
    expect(out).toContain('Copy app manifest');
    expect(out).toContain('Add a Discord bot');
    expect(out).not.toContain('Add a WhatsApp bot');
    expect(out).not.toContain('Add a Microsoft Teams bot');
    expect(out).toContain('This computer has no public web address, so WhatsApp can’t deliver messages to it.');
    expect(out).toContain('so Microsoft Teams can’t deliver messages to it');
  });

  it('shows a cloud computer’s WhatsApp bot: Meta’s callback URL and verify token, the pairing code, the allowed numbers', () => {
    setLocale('en');
    const out = render({ channels: [whatsapp], publicUrl: 'https://ab12cd.c.labib.bot', open: ['whatsapp-1'] });
    expect(out).toContain('Add a WhatsApp bot');
    expect(out).toContain('Ledger (+1 555 010 0000)');
    expect(out).toContain('Running');
    expect(out).toContain('Callback URL');
    expect(out).toContain('https://ab12cd.c.labib.bot/hooks/whatsapp/whatsapp-1');
    expect(out).toContain('verify-me-0123456789');
    expect(out).toContain('Send pair 424242 to the bot');
    expect(out).toContain('966500000001');
    expect(out).toContain('Saved. Paste a new one to replace it');
    // credentials are never shown, only that they are saved
    expect(out).not.toContain('EAA');
  });

  it('draws in Arabic, codes and addresses left to right', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = render({ channels: [whatsapp], publicUrl: 'https://ab12cd.c.labib.bot', open: ['whatsapp-1'] });
    expect(out).toContain('أضف بوت Slack');
    expect(out).toContain('عنوان الاستدعاء');
    expect(out).toContain('اقرن حسابك في WhatsApp');
    expect(out).toContain('<span dir="ltr" class="selectable ab-pill squircle rounded-control bg-surface-2');
    expect(out).toContain('dir="ltr"');
    const desk = render();
    expect(desk).toContain('ليس لهذا الكمبيوتر عنوان ويب عام');
    setLocale('en');
  });
});

describe('the chat channels’ model', () => {
  it('has the four platforms, and only WhatsApp and Teams need a public address', () => {
    expect(CHANNEL_PLATFORMS.map((p) => p.platform)).toEqual(['slack', 'discord', 'whatsapp', 'teams']);
    expect(CHANNEL_PLATFORMS.filter((p) => p.webhook).map((p) => p.platform)).toEqual(['whatsapp', 'teams']);
  });

  it('makes a Slack manifest with Socket Mode, the DM and mention events and the scopes they need', () => {
    const m = JSON.parse(slackManifest('Ledger')) as { display_information: { name: string }; settings: { socket_mode_enabled: boolean; event_subscriptions: { bot_events: string[] } }; oauth_config: { scopes: { bot: string[] } }; features: { app_home: { messages_tab_enabled: boolean } } };
    expect(m.display_information.name).toBe('Ledger');
    expect(m.settings.socket_mode_enabled).toBe(true);
    expect(m.settings.event_subscriptions.bot_events).toEqual(['app_mention', 'message.im']);
    expect(m.oauth_config.scopes.bot).toEqual(expect.arrayContaining(['app_mentions:read', 'chat:write', 'im:history', 'files:write']));
    expect(m.features.app_home.messages_tab_enabled).toBe(true);
  });

  it('sends only what was typed, and knows when every required field is there', () => {
    expect(draftCredentials({ appToken: ' xapp-1 ', botToken: '' })).toEqual({ appToken: 'xapp-1' });
    const teams = platformUi('teams');
    expect(credentialsComplete(teams, [], { appId: 'x' })).toBe(false);
    expect(credentialsComplete(teams, ['appPassword'], { appId: 'x' })).toBe(true);
  });
});
