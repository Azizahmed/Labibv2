/**
 * The client gaps the backend work found (docs/contracts/backend-api.md, section 7), fixed in AppuBot's files with
 * `// LABIB:` marks: a Labib computer is a CranL sandbox, `<port>-<id>.sandbox.cranl.net`, and sits in Riyadh.
 */
import { request } from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import { CloudRegion, CloudCheckoutRequestSchema, CloudComputerSchema } from '@appubot/protocol';
import { cloudDirectUrl, isCloudUrl } from '../../../packages/client/src/connect';
import { hostAllowed } from '../../desktop/src/main/core/gateway';
import { cleanup, makeHeadless } from './support';

afterEach(cleanup);

describe('a CranL sandbox is a cloud computer', () => {
  it('isCloudUrl knows it, over https and wss only, and not AppuBot\'s agent37.app', () => {
    expect(isCloudUrl('https://3000-sbx-1a2b3c.sandbox.cranl.net')).toBe(true);
    expect(isCloudUrl('wss://3000-sbx-1a2b3c.sandbox.cranl.net/secure')).toBe(true);
    expect(isCloudUrl('https://ab12cd34ef.agent37.app')).toBe(false);
    expect(isCloudUrl('http://3000-sbx-1a2b3c.sandbox.cranl.net')).toBe(false);
    expect(isCloudUrl('https://sandbox.cranl.net.evil.com')).toBe(false);
    expect(isCloudUrl('https://evil.com/.sandbox.cranl.net')).toBe(false);
    expect(isCloudUrl('https://cranl.net')).toBe(false);
    expect(isCloudUrl('https://192.168.1.5')).toBe(false);
    expect(isCloudUrl('not a url')).toBe(false);
    // a container on Labib's own hosts (labib-hostd)
    expect(isCloudUrl('https://cab12cd34ef56.c.labib.bot')).toBe(true);
    expect(isCloudUrl('wss://cab12cd34ef56.c.labib.bot/secure')).toBe(true);
    expect(isCloudUrl('https://c.labib.bot.evil.com')).toBe(false);
    expect(isCloudUrl('https://run.labib.bot')).toBe(false);
  });

  it('the app dials its channel socket at wss://<host>/secure', () => {
    expect(cloudDirectUrl('https://3000-sbx-1a2b3c.sandbox.cranl.net')).toBe('wss://3000-sbx-1a2b3c.sandbox.cranl.net/secure');
  });

  it('the gateway accepts its own sandbox name as a Host, on a cloud computer only', () => {
    expect(hostAllowed('3000-sbx-1a2b3c.sandbox.cranl.net', true)).toBe(true);
    expect(hostAllowed('3000-sbx-1a2b3c.sandbox.cranl.net:443', true)).toBe(true);
    expect(hostAllowed('3000-sbx-1a2b3c.sandbox.cranl.net')).toBe(false);
    expect(hostAllowed('sandbox.cranl.net.evil.com', true)).toBe(false);
    expect(hostAllowed('evil.com', true)).toBe(false);
    expect(hostAllowed('ab12cd34ef.agent37.app', true)).toBe(false);
    expect(hostAllowed('cab12cd34ef56.c.labib.bot', true)).toBe(true);
    expect(hostAllowed('cab12cd34ef56.c.labib.bot')).toBe(false);
    expect(hostAllowed('c.labib.bot.evil.com', true)).toBe(false);
  });

  it('a running computer answers /api/health to its sandbox name and refuses another site’s', async () => {
    const h = await makeHeadless();
    const get = (host: string) => new Promise<number>((resolve, reject) => {
      const req = request({ host: '127.0.0.1', port: h.port, path: '/api/health', headers: { host } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
      req.on('error', reject);
      req.end();
    });
    expect(await get('3000-sbx-1a2b3c.sandbox.cranl.net')).toBe(200);
    expect(await get('cab12cd34ef56.c.labib.bot')).toBe(200);
    expect(await get('evil.com')).toBe(403);
  });
});

describe('Riyadh is a region', () => {
  it('the protocol knows `sa` beside the three it had, in a checkout and in a computer', () => {
    expect(CloudRegion.options).toEqual(['us', 'eu', 'ap-south', 'sa']);
    expect(CloudCheckoutRequestSchema.parse({ plan: 'pro', interval: 'monthly', region: 'sa' }).region).toBe('sa');
    expect(CloudComputerSchema.safeParse({ state: 'none', noticeSeq: 0 }).success).toBe(true);
  });
});
