/**
 * LABIB: the link a person's phone scans to pair with their CLOUD computer (Settings › Devices › Pair a phone while a
 * cloud computer is on screen). The phone has no account sign-in: it pairs the way it does on the Wi-Fi, from a QR, with
 * the cloud computer's public address in place of a local one. The backend makes the pairing as it does for this
 * computer (`cloudAccount.pair`: the computer's control API gives a one-time code and its public key); this builds the
 * link out of it. The link is the same shape as any other pairing link (`buildPairUrl`) plus `d`, the id the phone pairs
 * as: the backend knows a device by the id it paired as, and the phone must pair as the same one for the backend's list
 * (and the "most devices" rule) to name it. The code expires in minutes, as on the Wi-Fi; the key is the computer's
 * public key; no token is in it.
 */
import { buildPairUrl, type CloudPairResponse } from '@appubot/protocol';

/** the id a phone is asked to pair as: letters, digits, `_` and `-` only (what a link and the computer's records carry safely) */
export const PHONE_ID_RE = /^[A-Za-z0-9_-]{8,80}$/;

/** `labib://pair?h=<id>.c.labib.bot&p=443&c=<code>&n=<name>&k=<key>&d=<phone id>` */
export function phonePairLink(p: Pick<CloudPairResponse, 'hosts' | 'port' | 'code' | 'hostName' | 'key'>, deviceId: string): string {
  if (!PHONE_ID_RE.test(deviceId)) throw new Error('a phone id is letters, digits, _ and - (8 to 80)');
  return `${buildPairUrl({ hosts: p.hosts, port: p.port, code: p.code, hostName: p.hostName, connectKey: p.key })}&d=${deviceId}`;
}
