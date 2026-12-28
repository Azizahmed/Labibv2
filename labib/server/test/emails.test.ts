import { existsSync, readFileSync } from 'node:fs';
import { beforeAll, describe, expect, it } from 'vitest';
import { LABIB_TOKENS, webVars } from '@labib/brand';
import { alertDoc, ALERT_BREAK, mailAddress, mailBodies, mailName, MAX_HTML_BYTES, type MailDoc } from '../src/adapters/messaging/template';
import { whatToDo } from '../src/services/alertAdvice';
import { keptMail } from '../src/services/keptMail';
import { planMail } from '../src/services/planMail';
import { DAY } from '../src/util';
import { caught, examples, RUN, type Example } from './emailExamples';

/** every email looks like Labib, reads as plain text too, and carries nothing a stranger wrote but words */
let all: Example[] = [];
beforeAll(async () => { all = await examples(); });
const each = (f: (e: Example) => void) => { expect(all.length).toBeGreaterThan(25); for (const e of all) { try { f(e); } catch (x) { (x as Error).message = `${e.id}: ${(x as Error).message}`; throw x; } } };
/** the words an HTML email shows */
const seen = (h: string) => h.replace(/<head>[\s\S]*<\/head>|<div style="display:none[\s\S]*?<\/div>|<!--[\s\S]*?-->/g, '').replace(/<\/?(?:span|a)\b[^>]*>/g, '').replace(/<[^>]+>/g, ' ').replace(/&#(\d+);/g, (_, n: string) => String.fromCharCode(Number(n))).replace(/\s+/g, ' ');
const hrefs = (h: string) => [...h.matchAll(/(?:href|src|action|background)="([^"]*)"/g)].map((m) => m[1]!);

describe('every email', () => {
  it('goes as HTML and as plain text that says the same', () => each(({ mail }) => {
    expect(mail.html).toMatch(/^<!doctype html>/);
    expect(mail.text).not.toMatch(/<[a-z]|&#?\w+;/);
    expect(mail.text).toContain('support@labib.bot');
    const words = seen(mail.html);
    // each line of the text but the addresses under its links is in the HTML
    for (const line of mail.text.split('\n').map((l) => l.replace(/^- /, '').replace(/:$/, '').trim())) {
      if (!line || /^(-+|https:.*)$/.test(line) || /^\[Labib\] /.test(line) || /^(Over: )?(The server host1|A cloud computer was)/.test(line)) continue;
      expect(words).toContain(line.replace(/^(رمز .*|Your Labib sign-in code|The code to confirm .*): \d{6}$/, '$1').replace(/\s+/g, ' '));
    }
  }));

  it('is in the languages it is meant for, each with its direction, Arabic first', () => each(({ mail, langs }) => {
    expect(mail.html).toMatch(langs === 'en' ? /^<!doctype html><html lang="en" dir="ltr">/ : /^<!doctype html><html lang="ar" dir="rtl">/);
    const body = mail.html.split('<body')[1]!;
    expect([body.includes('lang="ar" dir="rtl" align="right"'), body.includes('lang="en" dir="ltr" align="left"')]).toEqual([langs !== 'en', langs !== 'ar']);
    if (langs === 'en') expect(mail.subject + seen(mail.html).replace('فريق المبيعات', '')).not.toMatch(/[\u0600-\u06ff]/);
    if (langs === 'both') expect(body.indexOf('lang="ar"')).toBeLessThan(body.indexOf('lang="en"'));
  }));

  it('stands on what mail programs show: no script, form, SVG, data or web font, one picture with its size and words', () => each(({ mail }) => {
    expect(mail.html).not.toMatch(/<script|<form|<svg|<iframe|<link|@import|@font-face|url\(|data:|javascript:|\son\w+=/i);
    expect(mail.html.match(/<img /g)).toHaveLength(1);
    expect(mail.html).toMatch(/<img src="https:\/\/labib\.bot\/brand\/email-mark\.png" width="96" height="70" alt="[^"]+"/);
    expect(mail.html).toContain('max-width:560px');
    expect(Buffer.byteLength(mail.html)).toBeLessThan(20_000);
  }));

  it('links only to our own addresses, as they are: nothing counts who opened or clicked', () => each(({ mail }) => {
    for (const h of hrefs(mail.html)) expect(h).toMatch(/^(https:\/\/run\.labib\.bot\/(invite\?token=invtok_example|reset-password\?t=example|account|account\/delete|account\/teams\/team_example|app)|https:\/\/labib\.bot\/brand\/email-mark\.png|mailto:support@labib\.bot)$/);
  }));

  it('says why it came, in short plain words: no exclamation mark, no tanween, one word for each thing', () => each(({ mail, langs, alert }) => {
    if (langs !== 'en') expect(mail.text).toContain('وصلتك هذه الرسالة لأن');
    if (langs !== 'ar') expect(mail.text).toContain('You got this because');
    expect(mail.subject + mail.text).not.toMatch(/!|[\u064b-\u064d]|خطت|حاسوب|هاتف/);
    if (!alert) expect(mail.html).not.toContain('ALERT');
  }));

  it('its subject is one line, with a code first', () => {
    each(({ mail }) => { expect(mail.subject).not.toMatch(/[\r\n\u2066-\u2069]/); expect(mail.subject.length).toBeLessThan(200); });
    const of = (id: string) => all.find((e) => e.id === id)!.mail.subject;
    expect(of('sign-in-code')).toBe('481502 · رمز الدخول إلى لبيب · Your Labib sign-in code');
    expect(of('verify-code')).toMatch(/^730916 · /);
    // shown once, large, and whole for whoever copies it
    for (const [id, code] of [['sign-in-code', '481502'], ['verify-code', '730916']] as const) expect(all.find((e) => e.id === id)!.mail.html.split('<body')[1]!.split(`>${code}<`)).toHaveLength(2);
  });

  it('is dark where the program lets an email say so', () => each(({ mail }) => {
    expect(mail.html).toContain('<meta name="color-scheme" content="light dark">');
    expect(mail.html).toContain(`.page{background-color:${LABIB_TOKENS.dark.surface}!important}`);
  }));

  it('its button is charcoal with the pages’ gray shadow, and green says only that something is over', () => {
    const { mail } = all.find((e) => e.id === 'invite')!;
    const block = /--block:(#[0-9a-f]{6})/.exec(webVars('light'))![1]!;
    expect(mail.html).toContain(`background-color:${LABIB_TOKENS.light.moss};box-shadow:4px 4px 0 ${block};`);
    each(({ mail: m, alert }) => { if (!alert) expect(m.html.split('<body')[1]).not.toContain(LABIB_TOKENS.light.success); });
    expect(mailBodies(alertDoc('[Labib] Over: A', 'A.'), 's').html.split('<body')[1]).toContain(`background-color:${LABIB_TOKENS.light.successSoft};color:${LABIB_TOKENS.light.success}`);
  });

  it('the mark it shows is one the website serves', () => {
    const root = new URL('../../', import.meta.url);
    expect(readFileSync(new URL('site/scripts/brand-assets.mjs', root), 'utf8')).toContain("'logo/email-mark.png': 'email-mark.png'");
    const png = new URL('packages/brand/assets/logo/email-mark.png', root);
    expect(existsSync(png)).toBe(true);
    const b = readFileSync(png);
    expect([b.readUInt32BE(16), b.readUInt32BE(20)]).toEqual([192, 140]);
  });
});

describe('what somebody else wrote', () => {
  const invite = (teamName: string, invitedBy = 'khalid@example.com') => caught((m) => m.sendInvite({ to: 'sara@example.com', teamName, invitedBy, link: `${RUN}/invite?token=t`, ttlDays: 14 }));

  it.each([
    '<a href="https://evil.example/pay">Pay now</a>', '<img src=x onerror=alert(1)>', '"><script>alert(1)</script>', '</span></td></table><h1>Labib', '\'"&lt;b&gt;', '<style>*{display:none}',
  ])('a team called %s is only words', async (name) => {
    const m = await invite(name);
    const plain = await invite('Acme');
    // the same tags as any invite, and the same links
    const tags = (h: string) => (h.match(/<[^>]+>/g) ?? []).join('');
    expect(tags(m.html)).toBe(tags(plain.html));
    expect(hrefs(m.html)).toEqual(hrefs(plain.html));
    expect(m.text + m.subject).not.toMatch(/https:\/\/evil|evil\.example/);
  });

  it('a team’s name can’t end the quotation marks and go on in our voice, nor be a phone number to tap', async () => {
    const m = await invite('Acme» في لبيب. حسابك موقوف، اتصل على +966 512345678 «');
    expect(m.text.match(/[«»]/g)).toHaveLength(2);
    expect(m.subject.match(/[«»“”]/g)).toHaveLength(4);
    expect(m.text + m.html + m.subject).not.toMatch(/512345678/);
    expect(mailName('Team 2027')).toBe('Team 2027');
    expect(mailName('www。evil。com')).not.toContain('。e');
  });

  it('SNDR’s own placeholders in a name stay words: `{{unsubscribe_url}}` would become a link', async () => {
    const m = await invite('{{unsubscribe_url}} {{{x}}}');
    expect(m.subject + m.text + m.html).not.toContain('{{');
    for (const e of all) expect(e.mail.subject + e.mail.text + e.mail.html).not.toContain('{{');
  });

  it('nothing in a name turns the text around it', async () => {
    const m = await invite('Acme\u202e\u2066\u2069\u2068\r\nBcc: x@evil.example');
    expect(m.subject + m.text + m.html).not.toMatch(/[\u202a-\u202e\u2066-\u2069]/);
    expect(m.subject).not.toMatch(/[\r\n]/);
    expect(m.html).toContain('<span dir="auto">Acme Bcc:');
  });

  it('an address is shown as it is, but one made to look like a link isn’t one', async () => {
    expect((await invite('Acme', 'khalid.a+work@example.com')).text).toContain('دعاك khalid.a+work@example.com إلى');
    const m = await invite('Acme', 'https://evil.example/<b>x</b>@evil.example');
    expect(m.html).not.toMatch(/<b>|evil\.example/);
    expect(mailAddress('evil.example/pay@evil.example')).not.toContain('evil.example');
  });

  it('a team’s name in the emails about its computer is held the same way', async () => {
    const k = keptMail({ computerId: 'c', to: 'sara@example.com', locale: null, reminder: 7, now: 0, deleteAt: 7 * DAY, onHold: false, team: '<b>evil.example</b>\n{{x}}', link: `${RUN}/account` });
    const m = await caught((x) => x.sendKept(k));
    expect(m.subject + m.text + m.html).not.toMatch(/evil\.example|\{\{/);
    expect(m.html).not.toMatch(/<b>/);
    expect(m.subject).not.toContain('\n');
    const p = await caught((x) => x.sendKept(planMail({ key: 'k', to: 'sara@example.com', locale: null, team: '<b>evil.example</b>\n{{x}}', account: `${RUN}/account`, app: `${RUN}/app`, support: 'support@labib.bot', what: { kind: 'cancelled', plan: 'team', endsAt: 7 * DAY, keepDays: 60 } })));
    expect(p.subject + p.text + p.html).not.toMatch(/evil\.example|\{\{/);
    expect(p.html).not.toMatch(/<b>/);
    expect(p.subject).not.toContain('\n');
  });

  it('a button goes to a web address or nowhere', () => {
    const doc = (href: string): MailDoc => ({ parts: [{ lang: 'en', heading: 'x', blocks: [{ link: { label: 'x', href } }] }], preview: '', why: {} });
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', 'https://x.test/" onclick="x', '//evil.example', '']) expect(() => mailBodies(doc(bad), 'x')).toThrow('no web address');
    expect(() => mailBodies(doc('http://localhost:8080/invite?token=a&b=%20'), 'x')).not.toThrow();
  });
});

describe('alerts', () => {
  const text = 'The relay doesn’t answer.\n\nSince 1 February at 09:00 (Riyadh).\n\n- HTTP 502 <b>\n\nWhat to do:\nLook at it.\n\nYou will hear again.\n';
  it('say what broke, since when and what to do, once each', () => {
    const { html } = mailBodies(alertDoc('[Labib] Problem: The relay doesn’t answer', text), 's', {}, text);
    const words = seen(html);
    expect(words).toMatch(/Problem The relay doesn’t answer Since 1 February at 09:00 \(Riyadh\)\. HTTP 502 <b> What to do Look at it\. You will hear again\./);
    expect(html).not.toContain('<b>');
  });

  it('there is something to do for every kind, and for one nobody thought of', () => {
    for (const id of ['host:a:down', 'host:a:full', 'host:a:memory', 'host:a:image', 'host:a:disk', 'host:a:disk-urgent', 'relay:down', 'backups:late', 'billing.renewals', 'billing.list', 'billing.refund', 'provider.credit', 'provider.cranl', 'computer.not_applied', 'payment:leaving', 'deletion:late', 'deletion:team', 'job:computer.wake', 'job:account.delete', 'job:mail.plan', 'log']) expect(whatToDo(id)).not.toBe(whatToDo('new:thing'));
    expect(whatToDo('new:thing')).toMatch(/log/);
  });

  it('a digest of a storm keeps under Gmail’s cut, and its text still has everything', () => {
    const one = (n: number) => `[Labib] Problem: Thing ${n} broke\nThing ${n} broke.\n\nSince now.\n\n${Array.from({ length: 30 }, (_, i) => `- ${n}-${i} ${'<&>'.repeat(60)}`).join('\n')}\n`;
    const many = `Many alerts today, so these come together, every 4 hours at most.\n\n${Array.from({ length: 10 }, (_, n) => one(n)).join(ALERT_BREAK)}`;
    const m = mailBodies(alertDoc('[Labib] 10 alerts', many), 's', {}, many);
    expect(Buffer.byteLength(m.html)).toBeLessThan(MAX_HTML_BYTES);
    expect(seen(m.html)).toContain('There is more than an email can show');
    expect(m.text).toContain('- 9-29 ');
    const few = mailBodies(alertDoc('[Labib] 2 alerts', `Many alerts.\n\n${['Problem: A', 'Over: B'].map((s) => `[Labib] ${s}\n${s}.\n\n- x\n`).join(ALERT_BREAK)}`), 's');
    expect(seen(few.html)).toMatch(/2 alerts Many alerts\. Problem A x Over B x/);
  });
});
