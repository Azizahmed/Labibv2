/**
 * Print the public key that checks relay passes, from the backend's secret: the value for the relay's
 * CONNECT_TICKET_PUBLIC_KEY_HEX.
 *
 *   CONNECT_TICKET_SECRET_HEX=<64 hex> pnpm --filter @labib/relay public-key
 *
 * The secret is read from the environment (or the first argument), never printed.
 */
import { connectTicketPublicKey } from '@appubot/protocol';

const hex = (process.argv[2] ?? process.env.CONNECT_TICKET_SECRET_HEX ?? '').trim();
if (!/^[0-9a-fA-F]{64}$/.test(hex)) {
  console.error('Give the backend\'s CONNECT_TICKET_SECRET_HEX (64 hex characters) as the environment variable or the first argument.');
  process.exit(1);
}
console.log(Buffer.from(connectTicketPublicKey(Uint8Array.from(Buffer.from(hex, 'hex')))).toString('hex'));
