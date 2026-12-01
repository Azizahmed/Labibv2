/**
 * The client's address for the rate limits, read the way the relay reads it (labib/relay/src/relay.ts, `addressOf`):
 * each proxy in front of the server appends the address it saw to X-Forwarded-For, so with `hops` trusted proxies the
 * client is the `hops`-th entry from the right. Anything further left was written by the client and is ignored; with no
 * trusted proxy (or no header) it is the socket's own address.
 */
export function clientAddress(forwardedFor: string | undefined, socketAddress: string | undefined, hops: number): string {
  let ip = socketAddress || 'unknown';
  if (hops > 0) {
    const list = (forwardedFor ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    if (list.length > 0) ip = list[Math.max(0, list.length - hops)]!;
  }
  return ip.replace(/^::ffff:/i, '');
}
