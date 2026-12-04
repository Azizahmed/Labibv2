/**
 * The network hold's rules (docs/design/network-hold.md §3, §7 step 1): method and path to kind and label for each
 * service on the first list; the never-touch list always wins; unsafe path parts never reach a label; Arabic labels.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACTION_OBJECTS, ACTION_VERBS, NET_ANSWER_HEADER, NET_DESTINATIONS, NET_GIT_HTTPS, NET_NEVER, NET_SERVICES, actionLabel, createOutwardGate, graphqlOperation, isSessionGid,
  netAnswer, netMatch, netRulesData, netSpec, neverTouched, notRunText, pathParts, sessionGid, ticketHosts, type NetRequest, type OutwardHold, type OutwardSettled,
} from '../src/index';

const plain = (s: string) => s.replace(/⁨|⁩/g, '');
const gid = 'labib-n07';
const req = (host: string, method: string, path: string, extra: Partial<NetRequest> = {}): NetRequest => ({ host, method, path, gid, ...extra });
const held = (r: NetRequest) => {
  const v = netMatch(r);
  if (!v.hold) throw new Error(`not held: ${r.method} ${r.host}${r.path} (${v.why})`);
  return { ...v, en: actionLabel(v.action), ar: plain(actionLabel(v.action, 'ar')) };
};

describe('the first list: method and path to kind and label', () => {
  it.each([
    ['api.github.com', 'POST', '/repos/acme/site/issues', 'post', 'github.issue.create', 'GitHub · create issue (acme/site)', 'GitHub · إنشاء بلاغ (acme/site)'],
    ['api.github.com', 'POST', '/repos/acme/site/issues/12/comments', 'post', 'github.issue.comment', 'GitHub · comment on issue (acme/site)', 'GitHub · التعليق على بلاغ (acme/site)'],
    ['api.github.com', 'PUT', '/repos/acme/site/pulls/3/merge', 'post', 'github.pull.merge', 'GitHub · merge pull request (acme/site)', 'GitHub · دمج طلب دمج (acme/site)'],
    ['api.github.com', 'POST', '/repos/acme/site/releases', 'post', 'github.release', 'GitHub · publish release (acme/site)', 'GitHub · نشر إصدار (acme/site)'],
    ['api.github.com', 'PUT', '/repos/acme/site/contents/docs/a.md', 'post', 'github.contents', 'GitHub · upload file (acme/site)', 'GitHub · رفع ملف (acme/site)'],
    ['api.github.com', 'DELETE', '/repos/acme/site', 'delete', 'github.repo.delete', 'GitHub · delete repository (acme/site)', 'GitHub · حذف مستودع (acme/site)'],
    ['api.github.com', 'POST', '/repos/acme/site/dispatches', 'post', 'github.repo.write', 'GitHub · send request (acme/site)', 'GitHub · إرسال طلب (acme/site)'],
    ['github.com', 'POST', '/acme/site.git/git-receive-pack', 'post', 'github.push', 'GitHub · push commits (acme/site)', 'GitHub · رفع التعديلات (acme/site)'],
    ['github.com', 'POST', '/acme/site/git-receive-pack', 'post', 'github.push', 'GitHub · push commits (acme/site)', 'GitHub · رفع التعديلات (acme/site)'],
    ['gmail.googleapis.com', 'POST', '/gmail/v1/users/me/messages/send', 'send', 'gmail.send', 'Gmail · send email', 'Gmail · إرسال بريد إلكتروني'],
    ['gmail.googleapis.com', 'POST', '/upload/gmail/v1/users/me/messages/send?uploadType=multipart', 'send', 'gmail.send', 'Gmail · send email', 'Gmail · إرسال بريد إلكتروني'],
    ['gmail.googleapis.com', 'POST', '/gmail/v1/users/me/drafts/send', 'send', 'gmail.send', 'Gmail · send email', 'Gmail · إرسال بريد إلكتروني'],
    ['gmail.googleapis.com', 'POST', '/gmail/v1/users/me/messages/18c2/trash', 'delete', 'gmail.trash', 'Gmail · delete email', 'Gmail · حذف بريد إلكتروني'],
    ['gmail.googleapis.com', 'DELETE', '/gmail/v1/users/me/messages/18c2', 'delete', 'gmail.delete', 'Gmail · delete email', 'Gmail · حذف بريد إلكتروني'],
    ['graph.microsoft.com', 'POST', '/v1.0/me/sendMail', 'send', 'outlook.send', 'Outlook · send email', 'Outlook · إرسال بريد إلكتروني'],
    ['graph.microsoft.com', 'POST', '/v1.0/me/mailFolders/inbox/messages/AAMk/reply', 'send', 'outlook.reply', 'Outlook · reply to email', 'Outlook · الرد على بريد إلكتروني'],
    ['graph.microsoft.com', 'POST', '/beta/me/messages/AAMk/forward', 'send', 'outlook.forward', 'Outlook · forward email', 'Outlook · إعادة توجيه بريد إلكتروني'],
    ['graph.microsoft.com', 'POST', '/v1.0/chats/19:abc/messages', 'send', 'outlook.teams.message', 'Outlook · send message', 'Outlook · إرسال رسالة'],
    ['slack.com', 'POST', '/api/chat.postMessage', 'post', 'slack.post', 'Slack · post message', 'Slack · نشر رسالة'],
    ['slack.com', 'GET', '/api/chat.postMessage?channel=C1&text=hi', 'post', 'slack.post', 'Slack · post message', 'Slack · نشر رسالة'],
    ['slack.com', 'POST', '/api/files.completeUploadExternal', 'post', 'slack.upload', 'Slack · upload file', 'Slack · رفع ملف'],
    ['discord.com', 'POST', '/api/v10/channels/1234/messages', 'send', 'discord.message', 'Discord · send message', 'Discord · إرسال رسالة'],
    ['discord.com', 'DELETE', '/api/v10/channels/1234/messages/99', 'delete', 'discord.delete', 'Discord · delete', 'Discord · حذف'],
    ['api.telegram.org', 'POST', '/bot123456:AAtest-0000/sendMessage', 'send', 'telegram.send', 'Telegram · send message', 'Telegram · إرسال رسالة'],
    ['api.telegram.org', 'GET', '/bot123456:AAtest-0000/SENDPHOTO?chat_id=1', 'send', 'telegram.send', 'Telegram · send message', 'Telegram · إرسال رسالة'],
    ['api.telegram.org', 'POST', '/bot123456:AAtest-0000/deleteMessage', 'delete', 'telegram.delete', 'Telegram · delete message', 'Telegram · حذف رسالة'],
    ['api.telegram.org', 'POST', '/bot123456:AAtest-0000/editMessageText', 'post', 'telegram.edit', 'Telegram · edit message', 'Telegram · تعديل رسالة'],
    ['api.stripe.com', 'POST', '/v1/charges', 'pay', 'stripe.charge', 'Stripe · charge', 'Stripe · تحصيل مبلغ'],
    ['api.stripe.com', 'POST', '/v1/payment_intents/pi_123/confirm', 'pay', 'stripe.payment', 'Stripe · pay payment', 'Stripe · دفع دفعة'],
    ['api.stripe.com', 'POST', '/v1/refunds', 'pay', 'stripe.refund', 'Stripe · refund', 'Stripe · استرداد مبلغ'],
    ['api.stripe.com', 'POST', '/v1/payouts', 'pay', 'stripe.payout', 'Stripe · pay out', 'Stripe · صرف مبلغ'],
    ['api.stripe.com', 'DELETE', '/v1/customers/cus_1', 'delete', 'stripe.delete', 'Stripe · delete', 'Stripe · حذف'],
    ['api.x.com', 'POST', '/2/tweets', 'post', 'x.post', 'X · post tweet', 'X · نشر تغريدة'],
    ['api.twitter.com', 'DELETE', '/2/tweets/1799', 'delete', 'x.delete', 'X · delete tweet', 'X · حذف تغريدة'],
    ['api.x.com', 'POST', '/2/dm_conversations/with/42/messages', 'send', 'x.dm', 'X · send message', 'X · إرسال رسالة'],
  ])('%s %s %s is %s (%s)', (host, method, path, kind, rule, en, ar) => {
    const v = held(req(host, method, path));
    expect(v).toMatchObject({ level: 2, kind, rule });
    expect(v.en).toBe(en);
    expect(v.ar).toBe(ar);
  });

  it.each([
    ['api.github.com', 'GET', '/repos/acme/site/issues'],
    ['api.github.com', 'GET', '/repos/acme/site/pulls/3/merge'],
    ['github.com', 'POST', '/acme/site.git/git-upload-pack'],
    ['github.com', 'GET', '/acme/site.git/info/refs?service=git-receive-pack'],
    ['gmail.googleapis.com', 'GET', '/gmail/v1/users/me/messages'],
    ['gmail.googleapis.com', 'POST', '/gmail/v1/users/me/drafts'],
    ['gmail.googleapis.com', 'POST', '/gmail/v1/users/me/messages/18c2/modify'],
    ['graph.microsoft.com', 'GET', '/v1.0/me/messages'],
    ['graph.microsoft.com', 'POST', '/v1.0/me/messages/AAMk/createReply'],
    ['slack.com', 'POST', '/api/conversations.history'],
    ['slack.com', 'POST', '/api/users.info'],
    ['discord.com', 'GET', '/api/v10/channels/1234/messages'],
    ['api.telegram.org', 'POST', '/bot123456:AAtest-0000/getUpdates'],
    ['api.telegram.org', 'POST', '/bot123456:AAtest-0000/sendChatAction'],
    ['api.stripe.com', 'GET', '/v1/charges'],
    ['api.x.com', 'GET', '/2/tweets/1799'],
    ['example.com', 'POST', '/api/send'],
  ])('%s %s %s passes at once', (host, method, path) => {
    expect(netMatch(req(host, method, path))).toEqual({ hold: false, why: 'pass' });
  });

  it('reads a GitHub GraphQL body: a mutation waits, a query passes, one it can\'t read waits', () => {
    const at = req('api.github.com', 'POST', '/graphql');
    expect(netMatch({ ...at, graphql: 'query' })).toEqual({ hold: false, why: 'pass' });
    expect(held({ ...at, graphql: 'mutation' })).toMatchObject({ rule: 'github.graphql', en: 'GitHub · send request' });
    expect(netMatch({ ...at, graphql: 'unknown' }).hold).toBe(true);
    expect(netMatch(at).hold).toBe(true);
  });

  it('reads the operation from at most the first 4 KB, and only the keyword', () => {
    expect(graphqlOperation('{"query":"query { viewer { login } }"}')).toBe('query');
    expect(graphqlOperation('{"query":"{ viewer { login } }","variables":{}}')).toBe('query');
    expect(graphqlOperation('{"query":"mutation($i: CreateIssueInput!) { createIssue(input: $i) { issue { id } } }"}')).toBe('mutation');
    expect(graphqlOperation('{"query":"\\n  mutation AddComment { addComment }"}')).toBe('mutation');
    // a document with a query first and a mutation after it is a mutation
    expect(graphqlOperation('{"query":"query A { a } mutation B { b }","operationName":"B"}')).toBe('mutation');
    expect(graphqlOperation('[{"query":"query { a }"},{"query":"mutation { b }"}]')).toBe('mutation');
    expect(graphqlOperation('{"query":"subscription { x }"}')).toBe('subscription');
    expect(graphqlOperation('{"id":"persisted-123"}')).toBe('unknown');
    // a query longer than the peek can't be told apart: it waits
    expect(graphqlOperation(`{"query":"query { ${'a '.repeat(3000)} }"}`)).toBe('unknown');
  });

  it('normalises the path before matching: case, dot parts, empty parts, percent-encoding', () => {
    expect(held(req('api.github.com', 'post', '/REPOS/acme/site//Issues/')).rule).toBe('github.issue.create');
    expect(held(req('api.github.com', 'POST', '/repos/acme/site/%69ssues')).rule).toBe('github.issue.create');
    expect(held(req('api.github.com', 'POST', '/x/../repos/./acme/site/issues')).rule).toBe('github.issue.create');
    expect(pathParts('/a/%zz/b?x=1#f')).toEqual(['a', '%zz', 'b']);
  });

  it('holds whole destinations that only send, at level 1', () => {
    expect(netMatch({ host: 'smtp.gmail.com', port: 587, gid })).toMatchObject({ hold: true, level: 1, rule: 'smtp', kind: 'send', action: { app: 'SMTP', verb: 'send', object: 'email', to: 'smtp.gmail.com' } });
    expect(netMatch({ host: 'mail.example.org', port: 465, gid }).hold).toBe(true);
    expect(netMatch({ host: 'hooks.slack.com', port: 443, gid })).toMatchObject({ hold: true, level: 1, rule: 'slack.webhook' });
    expect(netMatch({ host: 'api.sendgrid.com', port: 443, method: 'POST', path: '/v3/mail/send', gid })).toMatchObject({ hold: true, level: 1, rule: 'sendgrid' });
    expect(netMatch({ host: 'example.com', port: 443, gid })).toEqual({ hold: false, why: 'pass' });
  });

  it('holds a listed service whole when the program refuses Labib\'s certificate', () => {
    expect(netMatch({ host: 'api.github.com', port: 443, gid, whole: true })).toMatchObject({ hold: true, level: 1, rule: 'github.connection', kind: 'send' });
  });

  it('holds what is left of git over SSH to GitHub, GitLab and Bitbucket whole, and leaves their HTTPS to level 2 (§9.5)', () => {
    const ssh = netMatch({ host: 'github.com', port: 22, gid });
    expect(ssh).toMatchObject({ hold: true, level: 1, rule: 'git.ssh' });
    if (!ssh.hold) throw new Error('not held');
    expect(actionLabel(ssh.action)).toBe('Git over SSH · send request (github.com)');
    expect(actionLabel(ssh.action, 'ar')).toBe('⁨Git over SSH⁩ · إرسال طلب (⁨github.com⁩)');
    expect(netMatch({ host: 'ssh.github.com', port: 443, gid })).toMatchObject({ hold: true, rule: 'git.ssh-alt' });
    expect(netMatch({ host: 'altssh.gitlab.com', port: 443, gid })).toMatchObject({ hold: true, rule: 'git.ssh-alt' });
    // the same hosts over HTTPS: a TLS connection is not held whole (its requests are decided one by one)
    expect(netMatch({ host: 'github.com', port: 443, gid })).toEqual({ hold: false, why: 'pass' });
    expect(netMatch({ host: 'gitlab.com', port: 443, gid })).toEqual({ hold: false, why: 'pass' });
    // only hosts whose HTTPS pushes level 2 reads: a rewrite elsewhere would turn a held SSH push into an unheld one
    expect(NET_GIT_HTTPS).toEqual(['github.com']);
    for (const host of NET_GIT_HTTPS) expect(NET_SERVICES.some((s) => s.hosts.includes(host) && s.rules.some((r) => r.paths.some((p) => p.endsWith('/git-receive-pack'))))).toBe(true);
  });

  it('says it was held at the network, with the rule as its tool name', () => {
    const v = netMatch(req('gmail.googleapis.com', 'POST', '/gmail/v1/users/me/messages/send'));
    if (!v.hold) throw new Error('not held');
    expect(netSpec(v)).toEqual({ kind: 'send', tools: ['net: gmail.send'], labels: ['Gmail · send email'], actions: [{ app: 'Gmail', verb: 'send', object: 'email' }], via: 'network' });
  });
});

describe('never touched', () => {
  it.each([
    'api.anthropic.com', 'claude.ai', 'console.anthropic.com', 'api.openai.com', 'chatgpt.com', 'auth.openai.com', 'generativelanguage.googleapis.com',
    'api.x.ai', 'api2.cursor.sh', 'api.githubcopilot.com', 'run.labib.bot', 'relay.labib.bot', 'ab12cd34ef.c.labib.bot', 'labib.bot', '3000-sbx1.sandbox.cranl.net',
    'registry.npmjs.org', 'pypi.org', 'files.pythonhosted.org', 'crates.io', 'proxy.golang.org', 'deb.debian.org', 'API.Anthropic.com.', 'api.anthropic.com:443',
  ])('%s is never held, whatever the request', (host) => {
    expect(neverTouched(host)).toBe(true);
    expect(netMatch({ host, port: 443, method: 'POST', path: '/v1/messages', gid })).toEqual({ hold: false, why: 'never' });
    expect(netMatch({ host, port: 587, gid })).toEqual({ hold: false, why: 'never' });
  });

  it('wins over a destination a person asked to wait on', () => {
    const mine = [{ id: 'person.1', app: 'api.anthropic.com', hosts: ['api.anthropic.com'], kind: 'send' as const, verb: 'send', object: 'request' }];
    expect(netMatch({ host: 'api.anthropic.com', port: 443, gid }, mine)).toEqual({ hold: false, why: 'never' });
    const other = [{ ...mine[0]!, app: 'tools.example.com', hosts: ['tools.example.com'] }];
    expect(netMatch({ host: 'tools.example.com', port: 443, gid }, other)).toMatchObject({ hold: true, level: 1, rule: 'person.1' });
  });

  it('never holds the person\'s own programs or Labib\'s: only a session\'s group is held', () => {
    for (const g of NET_NEVER.groups) expect(netMatch(req('gmail.googleapis.com', 'POST', '/gmail/v1/users/me/messages/send', { gid: g }))).toEqual({ hold: false, why: 'never' });
    expect(netMatch(req('gmail.googleapis.com', 'POST', '/gmail/v1/users/me/messages/send', { gid: 'labib-n64' }))).toEqual({ hold: false, why: 'never' });
    expect(isSessionGid('labib-n00')).toBe(true);
    expect(isSessionGid('labib-n63')).toBe(true);
    expect(isSessionGid(sessionGid(7))).toBe(true);
    for (const g of ['labib', 'labib-n64', 'labib-n7', 'labib-n007', 'xlabib-n01', undefined]) expect(isSessionGid(g)).toBe(false);
  });

  it('only matches a subdomain of a never-touch name, not a name that ends the same', () => {
    expect(neverTouched('c.labib.bot.evil.com')).toBe(false);
    expect(neverTouched('notlabib.bot')).toBe(false);
    expect(neverTouched('gmail.googleapis.com')).toBe(false);
  });

  it('lists no held host on the never-touch list', () => {
    for (const s of NET_SERVICES) for (const h of s.hosts) expect(neverTouched(h), h).toBe(false);
    for (const d of NET_DESTINATIONS) for (const h of d.hosts ?? []) expect(neverTouched(h), h).toBe(false);
  });
});

describe('what never reaches a label', () => {
  const TOKEN = '123456:AAtest-0000-sk-test-0000';
  const everything = (v: ReturnType<typeof netMatch>) => JSON.stringify(v.hold ? { v, spec: netSpec(v), en: actionLabel(v.action), ar: actionLabel(v.action, 'ar') } : v);

  it('a Telegram bot token in the path', () => {
    for (const m of ['sendMessage', 'forwardMessage', 'deleteMessage', 'editMessageText', 'copyMessage']) {
      const v = netMatch(req('api.telegram.org', 'POST', `/bot${TOKEN}/${m}?chat_id=1&text=sk-test-0000`));
      expect(v.hold, m).toBe(true);
      expect(everything(v)).not.toContain('AAtest');
      expect(everything(v)).not.toContain('sk-test');
    }
  });

  it('a Discord webhook token, a query string, an email address, an id', () => {
    const cases = [
      req('discord.com', 'POST', '/api/webhooks/111/sk-test-0000-webhook-token?wait=true'),
      req('gmail.googleapis.com', 'POST', '/gmail/v1/users/person%40example.com/messages/send?access_token=sk-test-0000'),
      req('api.stripe.com', 'POST', '/v1/payment_intents/pi_sktest0000/confirm'),
      req('graph.microsoft.com', 'POST', '/v1.0/users/person@example.com/sendMail'),
    ];
    for (const r of cases) {
      const s = everything(netMatch(r));
      expect(netMatch(r).hold).toBe(true);
      for (const secret of ['sk-test', 'sktest', 'person', 'example.com', 'access_token', 'wait=true']) expect(s, `${r.path} ${secret}`).not.toContain(secret);
    }
  });

  it('a named part that is not a plain name: the label shows nothing from the path', () => {
    const v = netMatch(req('api.github.com', 'POST', '/repos/acme/a%20b%3Csk-test-0000/issues'));
    if (!v.hold) throw new Error('not held');
    expect(v.action.to).toBeUndefined();
    expect(everything(v)).not.toContain('sk-test');
  });
});

describe('Undo\'s answer to the program', () => {
  it('is 403 with Labib-Outward: undone and the words the agent hears at the tool level', () => {
    const a = netAnswer('send', 'undone', ['Gmail · send email']);
    expect(a.status).toBe(403);
    expect(a.headers[NET_ANSWER_HEADER]).toBe('undone');
    expect(NET_ANSWER_HEADER).toBe('Labib-Outward');
    expect(JSON.parse(a.body)).toEqual({ error: { code: 'labib_undo', message: notRunText('send', 'undone', ['Gmail · send email']) } });
    expect(JSON.parse(a.body).error.message).toBe("Not done: the person pressed Undo during the countdown, so Gmail · send email did not run (send). Don't try it again unless they ask you to.");
  });

  it('says why for a stopped turn, an unattributed program and a silent core', () => {
    expect(netAnswer('post', 'stopped', ['x']).headers[NET_ANSWER_HEADER]).toBe('stopped');
    expect(JSON.parse(netAnswer('post', 'unattributed', ['GitHub · push commits']).body).error).toEqual({ code: 'labib_unattributed', message: "Not done: Labib couldn't tell which chat this came from, so GitHub · push commits was not sent (post)." });
    expect(JSON.parse(netAnswer('pay', 'unanswered', ['Stripe · charge']).body).error.code).toBe('labib_unanswered');
  });
});

describe('the one-shot ticket\'s hosts', () => {
  it('names the hosts a command will reach when it says them', () => {
    expect(ticketHosts({ app: 'gh', verb: 'create', object: 'issue' })).toEqual(['api.github.com', 'github.com', 'uploads.github.com']);
    expect(ticketHosts({ app: 'curl', verb: 'send', object: 'request', to: 'Hooks.Slack.com' })).toEqual(['hooks.slack.com']);
    expect(ticketHosts({ app: 'git', verb: 'push', object: 'commits', to: 'origin' })).toBeUndefined();
    expect(ticketHosts({ app: 'sendmail', verb: 'send', object: 'email', to: 'a@b.example' })).toBeUndefined();
  });
});

describe('the rules as data', () => {
  it('uses only words both languages have', () => {
    for (const s of NET_SERVICES) {
      for (const r of s.rules) {
        if (r.hold === false) continue;
        expect(ACTION_VERBS[r.verb!], r.id).toBeDefined();
        if (r.object) expect(ACTION_OBJECTS[r.object], r.id).toBeDefined();
        expect(r.kind, r.id).toMatch(/^(send|post|pay|delete)$/);
        expect(r.id, r.id).toMatch(/^[a-z0-9.-]+$/);
      }
    }
    for (const d of NET_DESTINATIONS) {
      expect(ACTION_VERBS[d.verb], d.id).toBeDefined();
      if (d.object) expect(ACTION_OBJECTS[d.object], d.id).toBeDefined();
    }
  });

  it('net-rules.json, which the egress reads, is these rules (WRITE_NET_RULES=1 writes it)', () => {
    const file = join(__dirname, '..', 'net-rules.json');
    const json = `${JSON.stringify(netRulesData(), null, 2)}\n`;
    if (process.env.WRITE_NET_RULES === '1') writeFileSync(file, json);
    expect(readFileSync(file, 'utf8')).toBe(json);
  });

  it('net-cases.json, which the egress\'s own engine is tested against, is what these rules say (WRITE_NET_RULES=1 writes it)', () => {
    const file = join(__dirname, 'net-cases.json');
    const json = `${JSON.stringify(netCases(), null, 2)}\n`;
    if (process.env.WRITE_NET_RULES === '1') writeFileSync(file, json);
    expect(readFileSync(file, 'utf8')).toBe(json);
  });
});

describe('the gate, for the network', () => {
  afterEach(() => { vi.useRealTimers(); });

  function gate() {
    vi.useFakeTimers();
    const pending: OutwardHold[] = [];
    const settled: OutwardSettled[] = [];
    let n = 0;
    const g = createOutwardGate({ delayMs: () => 8000, pending: (h) => pending.push(h), settled: (s) => settled.push(s), newId: () => `h${++n}`, now: () => Date.now() });
    return { g, pending, settled };
  }
  const who = { threadId: 't1', botId: 'b1' };
  const spec = () => {
    const v = netMatch(req('gmail.googleapis.com', 'POST', '/gmail/v1/users/me/messages/send'));
    if (!v.hold) throw new Error('not held');
    return netSpec(v);
  };

  it('cancel: the program hung up during the countdown, so nothing runs and it settles stopped by the program', async () => {
    const { g, pending, settled } = gate();
    const run = vi.fn(async () => 'sent');
    let id = '';
    const p = g.holdAs(who, spec(), run, (_k, outcome) => `not run: ${outcome}`, undefined, { held: (h) => { id = h; } });
    expect(id).toBe('h1');
    expect(pending[0]).toMatchObject({ id: 'h1', via: 'network', tools: ['net: gmail.send'] });
    expect(g.cancel(id)).toBe(true);
    expect(await p).toBe('not run: stopped');
    expect(run).not.toHaveBeenCalled();
    expect(settled).toEqual([{ id: 'h1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'stopped', by: 'program' }]);
    await vi.advanceTimersByTimeAsync(10_000);
    expect(run).not.toHaveBeenCalled();
    expect(g.cancel(id)).toBe(false);
  });

  it('cancel after it went changes nothing', async () => {
    const { g, settled } = gate();
    let id = '';
    const p = g.holdAs(who, spec(), async () => 'sent', () => 'no', undefined, { held: (h) => { id = h; } });
    await vi.advanceTimersByTimeAsync(8000);
    expect(await p).toBe('sent');
    expect(g.cancel(id)).toBe(false);
    expect(settled.map((s) => s.outcome)).toEqual(['done']);
  });

  it('a hold with no via says nothing of it, as before', async () => {
    const { g, pending } = gate();
    void g.hold(who, ['GMAIL_SEND_EMAIL'], async () => 'ok', () => 'no');
    expect(pending[0]).not.toHaveProperty('via');
    g.stop();
  });
});

/**
 * Requests and what `netMatch` and `netAnswer` make of them, written to `net-cases.json`: the Rust egress
 * (`labib/vmd/crates/labib-netrules`) reads the same file in its tests, so the two engines answer alike.
 */
function netCases() {
  const inputs: NetRequest[] = [
    req('api.github.com', 'POST', '/repos/acme/site/issues'),
    req('API.GitHub.com.', 'post', '/repos/acme/site/issues?x=1#y'),
    req('api.github.com', 'GET', '/repos/acme/site/issues'),
    req('api.github.com', 'POST', '/repos/a%20b/site/issues'),
    req('api.github.com', 'POST', '/repos/acme/x/../site/pulls'),
    req('api.github.com', 'PUT', '/repos/acme/site/contents/docs/a.md'),
    req('api.github.com', 'DELETE', '/repos/acme/site'),
    req('api.github.com', 'DELETE', '/user/keys/1'),
    req('api.github.com', 'POST', '/graphql', { graphql: 'mutation' }),
    req('api.github.com', 'POST', '/graphql', { graphql: 'query' }),
    req('api.github.com', 'POST', '/graphql', { graphql: 'unknown' }),
    req('api.github.com', 'POST', '/repos/acme/site/issues', { whole: true }),
    req('github.com', 'POST', '/acme/site.git/git-receive-pack'),
    req('github.com', 'POST', '/acme/site.git/git-upload-pack'),
    req('github.com', 'GET', '/acme/site.git/info/refs?service=git-receive-pack'),
    req('gmail.googleapis.com', 'POST', '/gmail/v1/users/me/messages/send'),
    req('gmail.googleapis.com', 'POST', '/upload/gmail/v1/users/me/messages/send?uploadType=multipart'),
    req('gmail.googleapis.com', 'POST', '/gmail/v1/users/me/drafts'),
    req('graph.microsoft.com', 'POST', '/v1.0/me/sendMail'),
    req('graph.microsoft.com', 'POST', '/v1.0/me/messages/AAA=/reply'),
    req('slack.com', 'GET', '/api/chat.postMessage?channel=C1&text=hi'),
    req('slack.com', 'POST', '/api/conversations.history'),
    req('discord.com', 'POST', '/api/v10/channels/1/messages'),
    req('discord.com', 'POST', '/api/webhooks/1/SECRETTOKEN'),
    req('api.telegram.org', 'POST', '/bot123:SECRET/sendMessage'),
    req('api.telegram.org', 'POST', '/bot123:SECRET/SENDCHATACTION'),
    req('api.telegram.org', 'GET', '/bot123:SECRET/getUpdates'),
    req('api.stripe.com', 'POST', '/v1/payment_intents/pi_1/confirm'),
    req('api.stripe.com', 'GET', '/v1/charges'),
    req('api.x.com', 'POST', '/2/tweets'),
    { host: 'mail.example.com', port: 587, gid },
    { host: 'mail.example.com', port: 25, gid },
    { host: '10.99.0.1', port: 465, gid },
    { host: 'hooks.slack.com', port: 443, gid },
    { host: 'Hooks.Slack.com:443', gid },
    { host: 'api.sendgrid.com', port: 443, gid },
    { host: 'fcm.googleapis.com', port: 443, gid },
    { host: 'example.com', port: 443, gid },
    { host: 'api.anthropic.com', port: 25, gid },
    { host: 'registry.npmjs.org', port: 443, gid },
    { host: 'run.labib.bot', port: 25, gid },
    { host: 'labib.bot.evil.test', port: 25, gid },
    { host: 'hooks.slack.com', port: 443, gid: 'labib' },
    { host: 'hooks.slack.com', port: 443, gid: 'labib-n64' },
    { host: '[fd99::1]:587', gid, port: 587 },
    { host: 'github.com', port: 22, gid },
    { host: 'ssh.github.com', port: 443, gid },
    { host: 'gitlab.com', port: 443, gid },
    req('github.com', 'POST', '/acme/site.git/git-receive-pack', { whole: true }),
  ];
  const bodies = [
    '{"query":"query { viewer { login } }"}',
    '{"query":"{ viewer { login } }","variables":{}}',
    '{"query":"mutation($i: CreateIssueInput!) { createIssue(input: $i) { issue { id } } }"}',
    '{"query":"\\n  mutation AddComment { addComment }"}',
    '{"query":"query A { a } mutation B { b }","operationName":"B"}',
    '[{"query":"query { a }"},{"query":"mutation { b }"}]',
    '{"query":"subscription { x }"}',
    '{"id":"persisted-123"}',
    `{"query":"query { ${'a '.repeat(3000)} }"}`,
    '{"query":"query { mutations }"}',
    '{"query":"query { a(x: \\"mutation\\") }"}',
    '{"query" : "# mutation\\nquery { a }"}',
    '{"query":"#c\\n{ a }"}',
    '{"query":"query { a }", "query":"subscription { b }"}',
    '{"query":"subscription S { a }"} {"query":"subscription { b }"}',
    '',
  ];
  return {
    match: inputs.map((i) => {
      const out = netMatch(i);
      return { in: i, out, ...(out.hold ? { label: actionLabel(out.action) } : {}) };
    }),
    answers: (['undone', 'stopped', 'unattributed', 'unanswered'] as const).flatMap((outcome) => [
      { outcome, kind: 'send', labels: ['SMTP · send email (mail.example.com)'] },
      { outcome, kind: 'post', labels: ['GitHub · create issue (acme/site)', 'GitHub · push commits'] },
    ]).map((c) => ({ ...c, ...netAnswer(c.kind as 'send' | 'post', c.outcome, c.labels) })),
    graphql: bodies.map((body) => ({ body, op: graphqlOperation(body) })),
  };
}
