import { describe, expect, it } from 'vitest';
import { appSignInFromParams, jadawelPageFor } from './appSignIn';
import { svgInAddress } from './nativeSvg';

const state = 'a'.repeat(32);

it('begins Jadawel’s sign-in on Labib’s site, with the request whole', () => {
  const query = 'response_type=code&redirect_uri=https%3A%2F%2Frun.labib.bot%2Fapps%2Fsigned-in&state=a%2Bb';
  const at = jadawelPageFor(`https://app.jadawl.site/oauth/authorize/?${query}`);
  expect(at.startsWith('https://run.labib.bot/jadawel?request=')).toBe(true);
  expect(Buffer.from(at.split('request=')[1]!, 'base64url').toString()).toBe(query);
  expect(jadawelPageFor('https://app.jadawl.site/other?x=1')).toBe('https://app.jadawl.site/other?x=1');
});

describe('coming back from an app’s sign-in', () => {
  it('takes a code with its state, and a refusal', () => {
    expect(appSignInFromParams({ code: 'abc.DEF-1', state })).toEqual({ code: 'abc.DEF-1', state });
    expect(appSignInFromParams({ code: 'ab c=', state: [state] })).toEqual({ code: 'ab+c=', state });
    expect(appSignInFromParams({ error: 'access_denied', state })).toEqual({ error: 'access_denied', state });
  });

  it('leaves out what doesn’t look like one', () => {
    expect(appSignInFromParams({})).toBeNull();
    expect(appSignInFromParams({ code: 'abc' })).toBeNull();
    expect(appSignInFromParams({ code: 'abc', state: 'x y' })).toBeNull();
    expect(appSignInFromParams({ code: '<script>', state })).toBeNull();
  });
});

describe('a logo drawn in its address', () => {
  it('is read from the address', () => {
    expect(svgInAddress(`data:image/svg+xml,${encodeURIComponent('<svg a="1"/>')}`)).toBe('<svg a="1"/>');
    expect(svgInAddress('https://logos.composio.dev/api/gmail')).toBeNull();
    expect(svgInAddress('data:image/svg+xml,%')).toBeNull();
  });
});
