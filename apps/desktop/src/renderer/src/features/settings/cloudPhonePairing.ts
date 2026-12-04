/**
 * LABIB: pairing a phone with the CLOUD computer on screen. Labib's phone app has no account sign-in, so a cloud
 * computer is paired the way a local one is: the phone scans a QR. The Mac's core asks the backend for the pairing
 * (`cloudAccount.pairPhone`), and what comes back is a `labib://pair?…` link with the cloud computer's public address
 * and its pinned key, so the phone connects straight to `wss://<id>.c.labib.bot/secure`, end to end encrypted.
 *
 * The link is NOT kept in the store's `pairing`: that one is what the computer on screen announces (`pairing.updated`),
 * and the cloud computer announces its own addresses there, which no phone can reach.
 */
import type { CloudPairedDevice, CloudPhonePairing, PairingInfo } from '@appubot/protocol';
import { PAIRED_DEVICES_MAX } from '@appubot/protocol';
import { GatewayError } from '../../lib/gateway';
import { pushToast } from '../../lib/store';
import { cloudCall } from '../cloud/cloudAccount';
import { madeRoomNotice } from '../cloud/devicesFull';
import { teamComputerLong } from '../cloud/names';
import { t } from '@appubot/chat-core'; // LABIB: "Your Labib computer" in the interface's language

/** the pairing view's shape for a cloud pairing: no addresses to try (the link names the computer's own), the link to scan */
export function cloudPairingInfo(r: Pick<CloudPhonePairing, 'url' | 'code' | 'expiresAt' | 'hostName'>): PairingInfo {
  return { code: r.code, expiresAt: r.expiresAt, hosts: [], url: r.url, hostName: r.hostName };
}

/**
 * The id of the phone pairing in progress. A new code for the same phone (the first one expired, or the dialog was
 * opened again) asks for the same id, so the backend keeps one device for it, not one more on a computer that keeps
 * only a few. It is dropped once a phone has paired (the next one is another device).
 */
let pending: string | undefined;
export const phonePairingId = (): string | undefined => pending;
export function phonePaired(): void { pending = undefined; }

/** a code and link for a phone to pair with the cloud computer on screen (`team`: a team's); `'sign_in'`: this Mac isn't signed in */
export async function startCloudPhonePairing(team: string | undefined, teamName?: string): Promise<PairingInfo | 'sign_in'> {
  let r: CloudPhonePairing;
  try {
    r = await cloudCall('cloudAccount.pairPhone', { ...(team ? { team } : {}), ...(pending ? { deviceId: pending } : {}) }, { timeoutMs: 200_000 });
  } catch (e) {
    if (e instanceof GatewayError && e.code === 'signed_out') return 'sign_in';
    throw e;
  }
  pending = r.deviceId;
  // the computer was full and made room: the device unused longest went, and its owner is told which
  if (r.replaced?.length) pushToast({ ...madeRoomNotice(r.replaced as CloudPairedDevice[], PAIRED_DEVICES_MAX, team ? teamComputerLong(teamName) : t('labib.acct.yourComputerCap') /* LABIB: in the interface's language */, Date.now()), level: 'info' });
  return cloudPairingInfo(r);
}
