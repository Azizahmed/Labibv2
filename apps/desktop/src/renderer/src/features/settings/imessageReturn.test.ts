// LABIB: the web version's page where Photon's sign-in comes back (web/imessageReturn.ts)
import { afterEach, describe, expect, it, vi } from 'vitest';
import { handImessageBack, IMESSAGE_CHANNEL } from '../../web/imessageReturn';

const posted: [string, unknown][] = [];
function at(address: string) {
  const url = new URL(address);
  const replaceState = vi.fn();
  const close = vi.fn();
  vi.stubGlobal('location', { pathname: url.pathname, search: url.search });
  vi.stubGlobal('history', { replaceState });
  vi.stubGlobal('window', { close });
  vi.stubGlobal('BroadcastChannel', class {
    constructor(private name: string) {}
    postMessage(m: unknown) { posted.push([this.name, m]); }
  });
  return { replaceState, close };
}

afterEach(() => { posted.length = 0; vi.unstubAllGlobals(); });

describe('coming back from Photon on the web', () => {
  it('hands the code to the tab that asked, takes it off the address and closes', () => {
    const page = at('https://run.labib.bot/app/imessage/signed-in?code=c1&state=s1&other=x');
    handImessageBack();
    expect(posted).toEqual([[IMESSAGE_CHANNEL, { code: 'c1', state: 's1' }]]);
    expect(page.replaceState).toHaveBeenCalledWith(null, '', '/app');
    expect(page.close).toHaveBeenCalled();
  });

  it('does nothing on the app’s own address, and only cleans a return that carries nothing', () => {
    const app = at('https://run.labib.bot/app?code=c1');
    handImessageBack();
    expect(app.replaceState).not.toHaveBeenCalled();
    const empty = at('https://run.labib.bot/app/imessage/signed-in');
    handImessageBack();
    expect(empty.close).not.toHaveBeenCalled();
    expect(posted).toEqual([]);
  });
});
