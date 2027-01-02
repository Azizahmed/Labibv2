/**
 * LABIB: which chats read so far still hold after a (re)connect (10x Win Hunt). The window used to read every chat again
 * each time its line came back. It needn't when the store has followed this very computer since its last hello and the
 * computer says nothing was missed (`GatewayClient.caughtUp`): the events it kept for this window, which come before that
 * hello, brought the chats up to date, as they do while connected. In every other case they are marked for reading again,
 * as before.
 */
import type { Snapshot } from '@appubot/protocol';
import { getState, setState } from './store';

/** the client whose every event went into the store since its last hello there */
let followed: object | null = null;

/** The store now shows another computer, or a saved copy: the next hello starts over. */
export function storeSwapped(): void { followed = null; }

/** A hello is about to go into the store (`applyEvent`): before it does. */
export function helloChats(client: { caughtUp?: boolean }, snap: Snapshot): void {
  const keep = followed === client && client.caughtUp === true;
  followed = client;
  const s = getState();
  const chats = new Set(snap.threads.map((t) => t.id));
  // a chat of an agent this person no longer reaches: its messages go too, not only its row
  const agents = new Set(snap.bots.map((b) => b.id));
  const lost = new Set(keep ? s.threads.filter((t) => !t.botId.startsWith('local:') && !agents.has(t.botId)).map((t) => t.id) : []);
  setState({
    convo: Object.fromEntries(Object.entries(s.convo).filter(([id]) => !lost.has(id)).map(([id, c]) => {
      // one past the snapshot's list (the newest 200) is read again when it's opened
      const loaded = c.loaded && keep && (chats.has(id) || id.startsWith('local:'));
      return [id, loaded === c.loaded && !c.loading ? c : { ...c, loaded, loading: false }];
    })),
  });
}
