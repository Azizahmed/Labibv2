import type { RequestDevice } from '@labib/bridge';

/** "Edge on Windows", from what the browser says of itself. */
export async function describeBrowser(nav: Pick<Navigator, 'userAgent'> & { userAgentData?: { brands?: { brand: string; version: string }[] } } = navigator): Promise<RequestDevice> {
  const os = { mac: 'macOS', win: 'Windows', linux: 'Linux', cros: 'ChromeOS', openbsd: 'OpenBSD', android: 'Android' }[(await chrome.runtime.getPlatformInfo()).os as string] ?? 'a computer';
  const known = (nav.userAgentData?.brands ?? []).filter((b) => !/not.?a.?brand|chromium/i.test(b.brand.replace(/[^A-Za-z ]/g, '')));
  const ua = /(Edg|OPR|Chrome)\/(\d+)/.exec(/(Edg|OPR)\/(\d+)/.exec(nav.userAgent)?.[0] ?? nav.userAgent);
  const name = (known[0]?.brand ?? { Edg: 'Microsoft Edge', OPR: 'Opera', Chrome: 'Chrome' }[ua?.[1] ?? 'Chrome']!).replace(/^Google /, '').slice(0, 40);
  const version = known[0]?.version ?? ua?.[2] ?? '';
  return { name: `${name} on ${os}`.slice(0, 80), platform: 'web', browser: `${name} ${version}`.trim().slice(0, 60), os };
}
