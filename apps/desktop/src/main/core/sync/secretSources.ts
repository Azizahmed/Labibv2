/**
 * LABIB: every service whose secrets sync (docs/SYNC-PLAN.md, Phase 4), and what of each stays on its own computer. How
 * each keeps them (its file, its own sealing) is that service's `synced`.
 *
 * Not here, so not synced: agents' own sign-ins (their folders in the home folder), GitHub's, the backup repository's
 * password, this computer's API key and pairings, and the agents a person added by command.
 */
import type { JsonFile } from '../store';
import type { CoreCtx } from '../context';
import type { SecretRecord, SecretSource, SecretSpec } from './secretSource';

/** A list of records kept as they are in a store file (readable by this user only). */
function listSource<T extends { id: string }>(file: JsonFile<T[]>): SecretSource {
  const source: SecretSource = {
    onWrite: null,
    flush: () => file.flush(),
    read: () => file.get().map(({ id, ...fields }) => ({ id, fields })),
    write: (records) => { file.set(records.map((r) => ({ ...r.fields, id: r.id }) as unknown as T)); file.flush(); },
  };
  file.onWrite = () => source.onWrite?.();
  return source;
}

/** an address only this computer reaches */
function loopback(url: unknown): boolean {
  try {
    const h = new URL(String(url)).hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return h === 'localhost' || h.endsWith('.localhost') || h === '::1' || h === '0.0.0.0' || h.startsWith('127.');
  } catch { return false; }
}

export function secretSpecs(ctx: CoreCtx): SecretSpec[] {
  const { s, store } = ctx;
  return [
    { c: 'vault', source: s.vault.synced },
    { c: 'passwordManagers', source: s.passwordManagers.synced },
    { c: 'agentKeys', source: s.providers.syncedKeys },
    { c: 'endpoints', source: s.endpoints.synced, mine: (r) => loopback(r.fields.baseUrl) },
    { c: 'connectors', source: s.connectors.synced, local: ['tools', 'server'], defaults: { tools: [] }, mine: (r) => loopback(r.fields.url) },
    { c: 'apps', source: s.composio.synced },
    // the status is each copy's own: one listens, the other rests
    { c: 'channels', source: listSource(store.channels), local: ['status', 'error'], defaults: { status: 'stopped', allowedUsers: [], enabled: false } },
    {
      c: 'messengers', source: listSource(store.messengers), local: ['status', 'error', 'qr'], defaults: { status: 'stopped', allowed: [], pending: [], enabled: false },
      // a phone linked to this computer: its sign-in is a folder here, and WhatsApp takes one computer per link
      mine: (r: SecretRecord) => r.fields.kind === 'whatsapp',
    },
    ...(s.chatChannels?.synced ? [{ c: 'chatChannels', source: s.chatChannels.synced, local: ['status', 'error'], defaults: { status: 'stopped', allowedUsers: [], enabled: false } }] : []),
  ];
}
