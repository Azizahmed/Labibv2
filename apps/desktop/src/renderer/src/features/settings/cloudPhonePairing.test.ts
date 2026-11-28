import { beforeEach, describe, expect, it, vi } from 'vitest';

const call = vi.fn();
const toast = vi.fn();
vi.mock('../cloud/cloudAccount', () => ({ cloudCall: (...a: unknown[]) => call(...a) }));
vi.mock('../../lib/store', () => ({ pushToast: (t: unknown) => toast(t) }));
vi.mock('../../lib/gateway', () => ({ GatewayError: class GatewayError extends Error { constructor(public code: string, m: string) { super(m); } } }));

import { GatewayError } from '../../lib/gateway';
import { cloudPairingInfo, phonePaired, phonePairingId, startCloudPhonePairing } from './cloudPhonePairing';

const reply = (deviceId: string, extra: object = {}) => ({
  url: `labib://pair?h=abc.c.labib.bot&p=443&c=123456&n=Labib&k=${'A'.repeat(43)}&d=${deviceId}`, code: '123456', expiresAt: 1_000_000, hostName: 'Labib', deviceId, ...extra,
});

beforeEach(() => { call.mockReset(); toast.mockReset(); phonePaired(); });

describe('pairing a phone with the cloud computer on screen', () => {
  it('shows the link to scan, with no addresses of its own to try', () => {
    expect(cloudPairingInfo(reply('ph_aaaaaaaa'))).toEqual({ code: '123456', expiresAt: 1_000_000, hosts: [], url: reply('ph_aaaaaaaa').url, hostName: 'Labib' });
  });

  it('asks the Mac’s core for a pairing of the computer on screen: the person’s own, or a team’s', async () => {
    call.mockResolvedValueOnce(reply('ph_one11111'));
    await startCloudPhonePairing(undefined);
    expect(call).toHaveBeenLastCalledWith('cloudAccount.pairPhone', {}, expect.objectContaining({ timeoutMs: expect.any(Number) }));
    phonePaired();
    call.mockResolvedValueOnce(reply('ph_two22222'));
    await startCloudPhonePairing('t_acme', 'Acme');
    expect(call).toHaveBeenLastCalledWith('cloudAccount.pairPhone', { team: 't_acme' }, expect.anything());
  });

  it('asks for the same phone again for a new code (one device, not one more) until a phone has paired', async () => {
    call.mockResolvedValueOnce(reply('ph_one11111'));
    await startCloudPhonePairing(undefined);
    expect(phonePairingId()).toBe('ph_one11111');
    call.mockResolvedValueOnce(reply('ph_one11111'));
    await startCloudPhonePairing(undefined);
    expect(call).toHaveBeenLastCalledWith('cloudAccount.pairPhone', { deviceId: 'ph_one11111' }, expect.anything());
    phonePaired();
    expect(phonePairingId()).toBeUndefined();
    call.mockResolvedValueOnce(reply('ph_two22222'));
    await startCloudPhonePairing(undefined);
    expect(call).toHaveBeenLastCalledWith('cloudAccount.pairPhone', {}, expect.anything());
  });

  it('says which device went when a full computer made room', async () => {
    call.mockResolvedValueOnce(reply('ph_one11111', { replaced: [{ id: 'old', name: 'iPad', platform: 'ios', lastSeenAt: 1 }] }));
    await startCloudPhonePairing(undefined);
    expect(toast).toHaveBeenCalledWith(expect.objectContaining({ title: expect.stringContaining('iPad'), level: 'info' }));
  });

  it('asks to sign in when this Mac isn’t signed in, and passes any other failure on', async () => {
    call.mockRejectedValueOnce(new GatewayError('signed_out', 'Sign in'));
    expect(await startCloudPhonePairing(undefined)).toBe('sign_in');
    call.mockRejectedValueOnce(new GatewayError('cloud_unreachable', 'down'));
    await expect(startCloudPhonePairing(undefined)).rejects.toMatchObject({ code: 'cloud_unreachable' });
    expect(phonePairingId()).toBeUndefined();
  });
});
