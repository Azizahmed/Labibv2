/**
 * @labib/channels: Slack, Discord, WhatsApp and Microsoft Teams beside AppuBot's Telegram (host.ts says how).
 * `createChatChannels(ctx)` is what `CoreDeps.chatChannels` takes (apps/desktop/src/main/core/context.ts); the desktop
 * app gives it through `@labib/wiring/main`, the cloud computer through apps/headless/src/deps.ts.
 */
export { ChatChannelsService, HostError, CREDENTIALS_LOCKED, HOOKS_PATH, NO_PUBLIC_URL, PLATFORMS, START_RETRY_DELAYS_MS, createChatChannels, newCode, wsSocket, type ChatChannelsOptions } from './host';
export type { ChannelsCore, ChannelsLog, TurnDone } from './core';
export { ChatStore, STORE_FILE, type StoredChat } from './store';
export { LIMITS, chunk, fromSlack, fromTeamsHtml, platformChunks, toPlatform, type Flavor } from './format';
export { langOf, say, type Lang } from './texts';
export { ChannelError, isTransient, type Connector, type ConnectorEnv, type CredentialSpec, type Incoming, type IncomingFile, type OutFile, type PlatformSpec, type Socket, type SocketFactory, type SocketHandlers, type Target } from './types';
export { SLACK, SlackConnector } from './slack';
export { DISCORD, DISCORD_INTENTS, DiscordConnector } from './discord';
export { GRAPH, WHATSAPP, WhatsAppConnector, validSignature } from './whatsapp';
export { TEAMS, TeamsConnector } from './teams';
export { BOT_FRAMEWORK_ISSUER, BOT_FRAMEWORK_OPENID, BotFrameworkKeys, verifyBotToken, type BotClaims, type Jwk } from './jwt';
