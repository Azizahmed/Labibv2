/**
 * Outward acts seen on the network (docs/design/network-hold.md): which of an agent session's connections and requests
 * send, post, pay or delete, and how a person reads each one. The egress on the cloud computer (`labib-egress`, a Rust
 * program) reads these rules as JSON (`net-rules.json` beside this package, made from `netRulesData()`), and the core
 * reads them here, so one package says what "outward" means for tools, commands and the network alike.
 *
 * Three lists, read in this order:
 * 1. `NET_NEVER`: never held, never looked inside. Labib's own services, the model providers the engines think with,
 *    package registries, and the person's own programs (by group: their browser and terminals never carry a session's
 *    group). Nothing below can override it, a rule a person added included.
 * 2. `NET_SERVICES` (level 2): mixed services where only some requests act outward. Each rule is a method and a path
 *    pattern with the action it is. Everything not matched passes at once (reads, drafts, an unknown endpoint).
 * 3. `NET_DESTINATIONS` (level 1): destinations whose only purpose is sending (SMTP submission, webhooks, email APIs),
 *    held as a whole connection.
 *
 * Privacy: a request's query, headers and body never reach a label. A path part reaches one only when its rule names it
 * as safe (`{owner}`/`{repo}` on GitHub) and it looks like a plain name; Telegram's path holds the bot's token, so its
 * rules show nothing from the path.
 */
import { ACTION_OBJECTS, ACTION_VERBS, actionLabel, type OutwardAction } from './action';
import { notRunText, type OutwardKind, type OutwardSpec } from './index';

/** One request rule of a level-2 service. `hold: false` is a pass placed before a broader hold (`sendChatAction`). */
export interface NetRule {
  /** `<service>.<what>`: shown in the hold's tool name (`net: gmail.send`) and the egress's log; never request data */
  id: string;
  /** HTTP methods, upper case; `*` is any (Slack and Telegram take a GET for a send too) */
  methods: string[];
  /** path patterns (see `NET_PATH_GRAMMAR`) */
  paths: string[];
  hold?: false;
  kind?: OutwardKind;
  verb?: string;
  object?: string;
  /** where it goes, from the path's safe parts: `{owner}/{repo}` */
  to?: string;
  /** the request's body decides: held only when the GraphQL operation is a mutation (or can't be read) */
  body?: 'graphql';
}

export interface NetService {
  id: string;
  /** the app as it names itself, on the card */
  app: string;
  /** exact host names (lower case) */
  hosts: string[];
  rules: NetRule[];
}

/** A level-1 rule: a whole connection to one of `hosts` (any host when absent) on one of `ports` (any port when absent). */
export interface NetDestination {
  id: string;
  app: string;
  hosts?: string[];
  ports?: number[];
  kind: OutwardKind;
  verb: string;
  object?: string;
  /** `{host}`: the destination's name goes on the card (an SMTP server's name, never a path) */
  to?: '{host}';
}

/** How the path patterns read, for the egress to implement the same way. */
export const NET_PATH_GRAMMAR = [
  'The request path is read without its query and fragment, split at "/", each part percent-decoded, empty and "." parts dropped and ".." taking the part before it away.',
  'Matching ignores case. A pattern part "**" matches any number of parts, none included. In any other part, "*" matches any run of characters within the part and "{name}" matches one or more characters and names them.',
  'A named part is shown only through the rule\'s "to", and only when it is a plain name (letters, digits, ".", "_" and "-", up to 100 characters); otherwise nothing from the path is shown.',
] as const;

const ANY = ['*'];

/** Never held, never looked inside: checked first, and no other rule overrides it (§3.4). `*.x` is x's subdomains. */
export const NET_NEVER = {
  hosts: [
    // Labib's own services and CranL's
    'labib.bot', '*.labib.bot', 'labib.sa', '*.labib.sa', 'labib.azoz.cloud', 'cranl.com', '*.cranl.com', 'cranl.net', '*.cranl.net',
    // the model providers the engines think with
    'anthropic.com', '*.anthropic.com', 'claude.ai', '*.claude.ai', 'claude.com', '*.claude.com',
    'openai.com', '*.openai.com', 'chatgpt.com', '*.chatgpt.com',
    'generativelanguage.googleapis.com', 'cloudcode-pa.googleapis.com', 'api.x.ai', 'x.ai', '*.x.ai',
    'cursor.sh', '*.cursor.sh', 'cursor.com', '*.cursor.com', 'githubcopilot.com', '*.githubcopilot.com', 'copilot-proxy.githubusercontent.com',
    'opencode.ai', '*.opencode.ai', 'openrouter.ai', '*.openrouter.ai',
    // package registries and system mirrors
    'registry.npmjs.org', 'registry.yarnpkg.com', 'pypi.org', 'files.pythonhosted.org', 'crates.io', 'index.crates.io', 'static.crates.io',
    'proxy.golang.org', 'sum.golang.org', 'deb.debian.org', 'security.debian.org',
  ],
  /** the groups whose programs are the person's or Labib's own (terminals, the screen, Chromium, the core): never redirected */
  groups: ['root', 'labib', 'labib-core', 'labib-net'],
} as const;

/** An agent session's group: `labib-n00` to `labib-n63` (§2.1). */
export const NET_GID_POOL = 64;
export const isSessionGid = (g: string | undefined): boolean => !!g && /^labib-n(?:[0-5]\d|6[0-3])$/.test(g);
export const sessionGid = (n: number): string => `labib-n${String(n).padStart(2, '0')}`;

const repo = '{owner}/{repo}';
const R = '/repos/{owner}/{repo}';

/** The first list (§3.2): mixed services, the requests on them that act outward. Order matters: the first match decides. */
export const NET_SERVICES: readonly NetService[] = [
  {
    id: 'github', app: 'GitHub', hosts: ['api.github.com'],
    rules: [
      { id: 'github.graphql', methods: ['POST'], paths: ['/graphql'], body: 'graphql', kind: 'post', verb: 'send', object: 'request' },
      { id: 'github.repo.delete', methods: ['DELETE'], paths: [R], kind: 'delete', verb: 'delete', object: 'repo', to: repo },
      { id: 'github.issue.create', methods: ['POST'], paths: [`${R}/issues`], kind: 'post', verb: 'create', object: 'issue', to: repo },
      { id: 'github.issue.comment', methods: ['POST'], paths: [`${R}/issues/*/comments`], kind: 'post', verb: 'comment', object: 'issue', to: repo },
      { id: 'github.issue.edit', methods: ['PATCH'], paths: [`${R}/issues/*`], kind: 'post', verb: 'edit', object: 'issue', to: repo },
      { id: 'github.pull.create', methods: ['POST'], paths: [`${R}/pulls`], kind: 'post', verb: 'create', object: 'pullRequest', to: repo },
      { id: 'github.pull.review', methods: ['POST'], paths: [`${R}/pulls/*/reviews`, `${R}/pulls/*/reviews/*/events`], kind: 'post', verb: 'review', object: 'pullRequest', to: repo },
      { id: 'github.pull.comment', methods: ['POST'], paths: [`${R}/pulls/*/comments`, `${R}/pulls/*/comments/*/replies`], kind: 'post', verb: 'comment', object: 'pullRequest', to: repo },
      { id: 'github.pull.merge', methods: ['PUT'], paths: [`${R}/pulls/*/merge`], kind: 'post', verb: 'merge', object: 'pullRequest', to: repo },
      { id: 'github.merge', methods: ['POST'], paths: [`${R}/merges`], kind: 'post', verb: 'merge', to: repo },
      { id: 'github.release', methods: ['POST'], paths: [`${R}/releases`], kind: 'post', verb: 'publish', object: 'release', to: repo },
      { id: 'github.contents', methods: ['PUT'], paths: [`${R}/contents/**`], kind: 'post', verb: 'upload', object: 'file', to: repo },
      { id: 'github.refs', methods: ['POST', 'PATCH'], paths: [`${R}/git/refs`, `${R}/git/refs/**`], kind: 'post', verb: 'push', object: 'commits', to: repo },
      { id: 'github.repo.create', methods: ['POST'], paths: ['/user/repos', '/orgs/*/repos', `${R}/forks`, `${R}/generate`], kind: 'post', verb: 'create', object: 'repo' },
      { id: 'github.gist', methods: ['POST'], paths: ['/gists'], kind: 'post', verb: 'post' },
      { id: 'github.repo.delete-part', methods: ['DELETE'], paths: [`${R}/**`], kind: 'delete', verb: 'delete', to: repo },
      { id: 'github.repo.write', methods: ['POST', 'PUT', 'PATCH'], paths: [`${R}/**`], kind: 'post', verb: 'send', object: 'request', to: repo },
      { id: 'github.delete', methods: ['DELETE'], paths: ['/**'], kind: 'delete', verb: 'delete' },
    ],
  },
  {
    id: 'github-git', app: 'GitHub', hosts: ['github.com'],
    rules: [
      // a push over HTTPS; `git-upload-pack` (clone, fetch, pull) is not listed, so it passes
      { id: 'github.push', methods: ['POST'], paths: ['/{owner}/{repo}.git/git-receive-pack', '/{owner}/{repo}/git-receive-pack'], kind: 'post', verb: 'push', object: 'commits', to: repo },
    ],
  },
  {
    id: 'gmail', app: 'Gmail', hosts: ['gmail.googleapis.com', 'www.googleapis.com'],
    rules: [
      { id: 'gmail.send', methods: ['POST'], paths: ['/gmail/v1/users/*/messages/send', '/upload/gmail/v1/users/*/messages/send', '/gmail/v1/users/*/drafts/send', '/upload/gmail/v1/users/*/drafts/send'], kind: 'send', verb: 'send', object: 'email' },
      { id: 'gmail.trash', methods: ['POST'], paths: ['/gmail/v1/users/*/messages/*/trash', '/gmail/v1/users/*/threads/*/trash', '/gmail/v1/users/*/messages/batchDelete'], kind: 'delete', verb: 'delete', object: 'email' },
      { id: 'gmail.delete', methods: ['DELETE'], paths: ['/gmail/v1/users/*/messages/*', '/gmail/v1/users/*/threads/*'], kind: 'delete', verb: 'delete', object: 'email' },
      { id: 'gmail.delete-other', methods: ['DELETE'], paths: ['/gmail/**'], kind: 'delete', verb: 'delete' },
      // a batch carries requests inside its body, which nothing here reads: held whole
      { id: 'gmail.batch', methods: ['POST'], paths: ['/batch/gmail/**'], kind: 'send', verb: 'send', object: 'request' },
    ],
  },
  {
    id: 'outlook', app: 'Outlook', hosts: ['graph.microsoft.com'],
    rules: [
      { id: 'outlook.send', methods: ['POST'], paths: ['/*/me/sendMail', '/*/users/*/sendMail', '/*/**/messages/*/send'], kind: 'send', verb: 'send', object: 'email' },
      { id: 'outlook.reply', methods: ['POST'], paths: ['/*/**/messages/*/reply', '/*/**/messages/*/replyAll'], kind: 'send', verb: 'reply', object: 'email' },
      { id: 'outlook.forward', methods: ['POST'], paths: ['/*/**/messages/*/forward'], kind: 'send', verb: 'forward', object: 'email' },
      { id: 'outlook.teams.message', methods: ['POST'], paths: ['/*/chats/*/messages', '/*/teams/*/channels/*/messages', '/*/teams/*/channels/*/messages/*/replies', '/*/chats/*/messages/*/replies'], kind: 'send', verb: 'send', object: 'message' },
      { id: 'outlook.delete', methods: ['DELETE'], paths: ['/**'], kind: 'delete', verb: 'delete' },
    ],
  },
  {
    id: 'slack', app: 'Slack', hosts: ['slack.com'],
    rules: [
      { id: 'slack.post', methods: ANY, paths: ['/api/chat.postMessage', '/api/chat.postEphemeral', '/api/chat.scheduleMessage', '/api/chat.meMessage'], kind: 'post', verb: 'post', object: 'message' },
      { id: 'slack.edit', methods: ANY, paths: ['/api/chat.update'], kind: 'post', verb: 'edit', object: 'message' },
      { id: 'slack.delete', methods: ANY, paths: ['/api/chat.delete', '/api/chat.deleteScheduledMessage', '/api/files.delete'], kind: 'delete', verb: 'delete', object: 'message' },
      { id: 'slack.upload', methods: ANY, paths: ['/api/files.upload', '/api/files.completeUploadExternal'], kind: 'post', verb: 'upload', object: 'file' },
    ],
  },
  {
    id: 'discord', app: 'Discord', hosts: ['discord.com', 'discordapp.com'],
    rules: [
      { id: 'discord.message', methods: ['POST'], paths: ['/api/v*/channels/*/messages', '/api/channels/*/messages'], kind: 'send', verb: 'send', object: 'message' },
      // a webhook's path holds its token: nothing from it is shown
      { id: 'discord.webhook', methods: ['POST', 'PATCH'], paths: ['/api/v*/webhooks/**', '/api/webhooks/**'], kind: 'post', verb: 'post', object: 'message' },
      { id: 'discord.edit', methods: ['PATCH'], paths: ['/api/v*/channels/*/messages/*', '/api/channels/*/messages/*'], kind: 'post', verb: 'edit', object: 'message' },
      { id: 'discord.delete', methods: ['DELETE'], paths: ['/**'], kind: 'delete', verb: 'delete' },
    ],
  },
  {
    id: 'telegram', app: 'Telegram', hosts: ['api.telegram.org'],
    // `/bot<token>/<method>`: the token is the bot's password, so no rule here names a part (Telegram's method names
    // ignore case, and so does matching)
    rules: [
      { id: 'telegram.typing', hold: false, methods: ANY, paths: ['/bot*/sendChatAction'] },
      { id: 'telegram.forward', methods: ANY, paths: ['/bot*/forwardMessage', '/bot*/forwardMessages'], kind: 'send', verb: 'forward', object: 'message' },
      { id: 'telegram.send', methods: ANY, paths: ['/bot*/send*', '/bot*/copyMessage', '/bot*/copyMessages'], kind: 'send', verb: 'send', object: 'message' },
      { id: 'telegram.edit', methods: ANY, paths: ['/bot*/editMessage*'], kind: 'post', verb: 'edit', object: 'message' },
      { id: 'telegram.delete', methods: ANY, paths: ['/bot*/deleteMessage', '/bot*/deleteMessages'], kind: 'delete', verb: 'delete', object: 'message' },
    ],
  },
  {
    id: 'stripe', app: 'Stripe', hosts: ['api.stripe.com'],
    rules: [
      { id: 'stripe.charge', methods: ['POST'], paths: ['/v1/charges', '/v1/charges/*/capture'], kind: 'pay', verb: 'charge' },
      { id: 'stripe.payment', methods: ['POST'], paths: ['/v1/payment_intents', '/v1/payment_intents/*/confirm', '/v1/payment_intents/*/capture', '/v1/invoices/*/pay'], kind: 'pay', verb: 'pay', object: 'payment' },
      { id: 'stripe.refund', methods: ['POST'], paths: ['/v1/refunds'], kind: 'pay', verb: 'refund' },
      { id: 'stripe.payout', methods: ['POST'], paths: ['/v1/payouts'], kind: 'pay', verb: 'payout' },
      { id: 'stripe.transfer', methods: ['POST'], paths: ['/v1/transfers'], kind: 'pay', verb: 'transfer' },
      { id: 'stripe.invoice.send', methods: ['POST'], paths: ['/v1/invoices/*/send'], kind: 'send', verb: 'send', object: 'invoice' },
      { id: 'stripe.delete', methods: ['DELETE'], paths: ['/**'], kind: 'delete', verb: 'delete' },
    ],
  },
  {
    id: 'x', app: 'X', hosts: ['api.x.com', 'api.twitter.com'],
    rules: [
      { id: 'x.post', methods: ['POST'], paths: ['/2/tweets', '/1.1/statuses/update.json'], kind: 'post', verb: 'post', object: 'tweet' },
      { id: 'x.repost', methods: ['POST'], paths: ['/2/users/*/retweets', '/1.1/statuses/retweet/*'], kind: 'post', verb: 'repost', object: 'tweet' },
      { id: 'x.dm', methods: ['POST'], paths: ['/2/dm_conversations/**', '/1.1/direct_messages/events/new.json'], kind: 'send', verb: 'send', object: 'message' },
      { id: 'x.delete', methods: ['DELETE'], paths: ['/2/tweets/*'], kind: 'delete', verb: 'delete', object: 'tweet' },
      { id: 'x.delete-other', methods: ['DELETE'], paths: ['/**'], kind: 'delete', verb: 'delete' },
    ],
  },
];

/** Level 1 (§3.1): destinations that only send, held as a whole connection. */
export const NET_DESTINATIONS: readonly NetDestination[] = [
  { id: 'smtp', app: 'SMTP', ports: [25, 465, 587], kind: 'send', verb: 'send', object: 'email', to: '{host}' },
  { id: 'slack.webhook', app: 'Slack', hosts: ['hooks.slack.com'], kind: 'post', verb: 'post', object: 'message' },
  { id: 'sendgrid', app: 'SendGrid', hosts: ['api.sendgrid.com'], kind: 'send', verb: 'send', object: 'email' },
  { id: 'mailgun', app: 'Mailgun', hosts: ['api.mailgun.net', 'api.eu.mailgun.net'], kind: 'send', verb: 'send', object: 'email' },
  { id: 'postmark', app: 'Postmark', hosts: ['api.postmarkapp.com'], kind: 'send', verb: 'send', object: 'email' },
  { id: 'resend', app: 'Resend', hosts: ['api.resend.com'], kind: 'send', verb: 'send', object: 'email' },
  { id: 'fcm', app: 'Firebase', hosts: ['fcm.googleapis.com'], kind: 'send', verb: 'send', object: 'message' },
  // git over SSH (§9.5, accepted): a session's git is told to reach GitHub over HTTPS instead (`NET_GIT_HTTPS`), where
  // a push is told from a fetch; what still comes on port 22 (or GitHub's and GitLab's SSH on 443) waits whole
  { id: 'git.ssh', app: 'Git over SSH', hosts: ['github.com', 'gitlab.com', 'bitbucket.org'], ports: [22], kind: 'post', verb: 'send', object: 'request', to: '{host}' },
  { id: 'git.ssh-alt', app: 'Git over SSH', hosts: ['ssh.github.com', 'altssh.gitlab.com', 'altssh.bitbucket.org'], kind: 'post', verb: 'send', object: 'request', to: '{host}' },
];

/**
 * The git hosts whose SSH remotes a session's git reaches over HTTPS (§9.5): `git@github.com:o/r` and
 * `ssh://git@github.com/o/r` become `https://github.com/o/r`, so a push reaches level 2 as `git-receive-pack` and a
 * fetch passes. Given to git through its environment (`GIT_CONFIG_COUNT`), never written to a file. Only hosts with
 * level 2 push rules (`github-git`): GitLab's and Bitbucket's HTTPS isn't read, so their SSH stays, held whole.
 */
export const NET_GIT_HTTPS: readonly string[] = ['github.com'];

/** What the egress saw: the destination always; the method and path at level 2 only. */
export interface NetRequest {
  host: string;
  port?: number;
  method?: string;
  /** the request target as sent (`/gmail/v1/users/me/messages/send?alt=json`); its query is never read */
  path?: string;
  /** the group of the program that opened it (`labib-n07`); the person's own (`labib`) is never held */
  gid?: string;
  /** a GraphQL body's operation, from `graphqlOperation` */
  graphql?: GraphqlOperation;
  /** the program refused Labib's certificate for this host: hold the whole connection, as level 1 (§3.2) */
  whole?: boolean;
}

export type NetVerdict =
  | { hold: false; why: 'never' | 'pass' }
  | { hold: true; level: 1 | 2; rule: string; kind: OutwardKind; action: OutwardAction };

/** A host name as rules compare it: lower case, no port, no trailing dot. */
export function netHost(host: string): string {
  let h = host.trim().toLowerCase();
  if (h.startsWith('[')) return h.includes(']') ? h.slice(1, h.indexOf(']')) : h.slice(1);
  const colon = h.lastIndexOf(':');
  if (colon >= 0 && h.indexOf(':') === colon) h = h.slice(0, colon);
  return h.replace(/\.+$/, '');
}

const hostIn = (host: string, list: readonly string[]): boolean =>
  list.some((p) => (p.startsWith('*.') ? host.endsWith(p.slice(1)) && host.length > p.length - 1 : host === p));

/** Whether a host is on the never-touch list (Labib's own, model providers, registries). */
export const neverTouched = (host: string): boolean => hostIn(netHost(host), NET_NEVER.hosts);

/** A request path as rules read it (`NET_PATH_GRAMMAR`). */
export function pathParts(path: string): string[] {
  const bare = path.replace(/[?#].*$/s, '');
  const out: string[] = [];
  for (const raw of bare.split('/')) {
    let p = raw;
    try { p = decodeURIComponent(raw); } catch { /* a stray % stays as it is */ }
    if (p === '' || p === '.') continue;
    if (p === '..') { out.pop(); continue; }
    out.push(p);
  }
  return out;
}

interface PartPattern { re: RegExp; names: string[] }
const compiled = new Map<string, (PartPattern | '**')[]>();

function compile(pattern: string): (PartPattern | '**')[] {
  let c = compiled.get(pattern);
  if (c) return c;
  c = pattern.split('/').filter(Boolean).map((part) => {
    if (part === '**') return '**' as const;
    const names: string[] = [];
    const src = part.replace(/\{([a-z]+)\}|\*|[.+?^$()[\]\\|]/gi, (m, name: string | undefined) => {
      if (name) { names.push(name); return '(.+)'; }
      if (m === '*') return '.*';
      return `\\${m}`;
    });
    return { re: new RegExp(`^${src}$`, 'is'), names };
  });
  compiled.set(pattern, c);
  return c;
}

/** The named parts when `parts` match `pattern`, else null. */
export function matchPath(pattern: string, parts: readonly string[]): Record<string, string> | null {
  const pat = compile(pattern);
  const go = (i: number, j: number, got: Record<string, string>): Record<string, string> | null => {
    if (i === pat.length) return j === parts.length ? got : null;
    const p = pat[i]!;
    if (p === '**') {
      for (let k = j; k <= parts.length; k++) {
        const r = go(i + 1, k, got);
        if (r) return r;
      }
      return null;
    }
    if (j >= parts.length) return null;
    const m = p.re.exec(parts[j]!);
    if (!m) return null;
    const next = { ...got };
    p.names.forEach((n, x) => { next[n] = m[x + 1]!; });
    return go(i + 1, j + 1, next);
  };
  return go(0, 0, {});
}

const SAFE_PART = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/** A rule's `to` with its named parts, or undefined when one is missing or isn't a plain name (nothing unsafe is shown). */
function fill(template: string | undefined, named: Record<string, string>): string | undefined {
  if (!template) return undefined;
  let ok = true;
  const out = template.replace(/\{([a-z]+)\}/gi, (_m, n: string) => {
    const v = named[n];
    if (v === undefined || !SAFE_PART.test(v)) { ok = false; return ''; }
    return v;
  });
  return ok ? out : undefined;
}

const action = (app: string, verb: string, object?: string, to?: string): OutwardAction => ({ app, verb, ...(object ? { object } : {}), ...(to ? { to } : {}) });

function destination(host: string, port: number | undefined, list: readonly NetDestination[]): NetVerdict | null {
  for (const d of list) {
    if (d.hosts && !hostIn(host, d.hosts)) continue;
    if (d.ports && (port === undefined || !d.ports.includes(port))) continue;
    if (!d.hosts && !d.ports) continue;
    const to = d.to === '{host}' && /^[a-z0-9.-]{1,253}$/.test(host) ? host : undefined;
    return { hold: true, level: 1, rule: d.id, kind: d.kind, action: action(d.app, d.verb, d.object, to) };
  }
  return null;
}

/**
 * Whether the egress holds a connection or request, and as what. `extra` are destinations a person asked to wait on
 * for this bot (level 3); the never-touch list still wins over them.
 */
export function netMatch(req: NetRequest, extra: readonly NetDestination[] = []): NetVerdict {
  const host = netHost(req.host);
  if (req.gid !== undefined && !isSessionGid(req.gid)) return { hold: false, why: 'never' };
  if (hostIn(host, NET_NEVER.hosts)) return { hold: false, why: 'never' };
  const service = NET_SERVICES.find((s) => s.hosts.includes(host));
  if (service && req.method !== undefined && req.path !== undefined && !req.whole) {
    const method = req.method.toUpperCase();
    const parts = pathParts(req.path);
    for (const r of service.rules) {
      if (!r.methods.includes('*') && !r.methods.includes(method)) continue;
      let named: Record<string, string> | null = null;
      for (const p of r.paths) if ((named = matchPath(p, parts))) break;
      if (!named) continue;
      if (r.hold === false) break;
      if (r.body === 'graphql' && (req.graphql === 'query' || req.graphql === 'subscription')) break;
      return { hold: true, level: 2, rule: r.id, kind: r.kind!, action: action(service.app, r.verb!, r.object, fill(r.to, named)) };
    }
  } else if (service && req.whole) {
    // a program that won't take Labib's certificate: the whole connection waits (§3.2)
    return { hold: true, level: 1, rule: `${service.id}.connection`, kind: 'send', action: action(service.app, 'send', 'request') };
  }
  return destination(host, req.port, NET_DESTINATIONS) ?? destination(host, req.port, extra) ?? { hold: false, why: 'pass' };
}

/** The countdown's spec for a held connection or request (`net: gmail.send`), shown as held at the network. */
export function netSpec(v: Extract<NetVerdict, { hold: true }>): OutwardSpec {
  return { kind: v.kind, tools: [`net: ${v.rule}`], labels: [actionLabel(v.action)], actions: [{ ...v.action }], via: 'network' };
}

/** A GraphQL body's operation, read from at most its first 4 KB (§3.2, open question 3, accepted). */
export type GraphqlOperation = 'query' | 'mutation' | 'subscription' | 'unknown';

export const GRAPHQL_PEEK_BYTES = 4096;

/**
 * Which GraphQL operation a request body is, from its first `GRAPHQL_PEEK_BYTES` only: `mutation` when any document in
 * it says so, `query` (or `subscription`) when every document read whole says that, else `unknown`, which holds. Only
 * the keyword is taken: the caller drops the bytes at once and nothing here keeps them.
 */
export function graphqlOperation(bodyStart: string): GraphqlOperation {
  const text = bodyStart.slice(0, GRAPHQL_PEEK_BYTES);
  const docs: string[] = [];
  const key = /"query"\s*:\s*"/g;
  while (key.exec(text)) {
    let doc = '';
    let i = key.lastIndex;
    let closed = false;
    for (; i < text.length; i++) {
      const c = text[i]!;
      if (c === '\\') {
        const n = text[++i];
        doc += n === 'n' || n === 't' || n === 'r' ? ' ' : n ?? '';
        continue;
      }
      if (c === '"') { closed = true; break; }
      doc += c;
    }
    if (/(^|[^A-Za-z0-9_])mutation([^A-Za-z0-9_]|$)/.test(doc)) return 'mutation';
    if (!closed) return 'unknown';
    docs.push(doc.replace(/#[^\n]*/g, '').trim());
    key.lastIndex = i + 1;
  }
  if (!docs.length) return 'unknown';
  if (docs.every((d) => d.startsWith('{') || /^query([^A-Za-z0-9_]|$)/.test(d))) return 'query';
  if (docs.every((d) => /^subscription([^A-Za-z0-9_]|$)/.test(d))) return 'subscription';
  return 'unknown';
}

/** How a held request ended without going: what the egress answers the program. */
export type NetRefusal = 'undone' | 'stopped' | 'unattributed' | 'unanswered';

/** The header on every answer Labib makes in a service's place, naming why (`Labib-Outward: undone`). */
export const NET_ANSWER_HEADER = 'Labib-Outward';

/**
 * The answer a program gets in place of a held request that didn't go (§4.2, open question 8, accepted): `403`, which
 * HTTP clients and SDKs don't retry on their own, with the same words the agent hears at the tool level. The egress
 * sends it as the HTTP answer at level 2, and as the explicit proxy's answer at level 1.
 */
export function netAnswer(kind: OutwardKind, outcome: NetRefusal, labels: readonly string[]): { status: 403; headers: Record<string, string>; body: string } {
  const what = labels.join(', ');
  const message = outcome === 'undone' || outcome === 'stopped'
    ? notRunText(kind, outcome, labels)
    : outcome === 'unattributed'
      ? `Not done: Labib couldn't tell which chat this came from, so ${what} was not sent (${kind}).`
      : `Not done: Labib isn't answering, so ${what} was not sent (${kind}). Try again in a moment.`;
  const code = { undone: 'labib_undo', stopped: 'labib_stopped', unattributed: 'labib_unattributed', unanswered: 'labib_unanswered' }[outcome];
  return {
    status: 403,
    headers: { 'content-type': 'application/json', [NET_ANSWER_HEADER]: outcome, 'cache-control': 'no-store' },
    body: JSON.stringify({ error: { code, message } }),
  };
}

/**
 * The hosts a terminal command that already waited its countdown will reach, for its one-shot ticket (§4.1): the first
 * held request from that session to one of them goes without a second card. Undefined: any host (a `git push` to a
 * remote the command doesn't name), still one request, still within the ticket's minute.
 */
export function ticketHosts(a: OutwardAction): string[] | undefined {
  if (a.app === 'gh') return ['api.github.com', 'github.com', 'uploads.github.com'];
  if (a.to && /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(a.to) && !a.to.includes('@')) return [a.to.toLowerCase()];
  return undefined;
}

/** The English words of `ACTION_VERBS` and `ACTION_OBJECTS`: the egress tells a program in English what didn't go (`netAnswer`). */
function englishWords(): { verbs: Record<string, string>; objects: Record<string, string> } {
  const en = (m: Record<string, { en: string }>) => Object.fromEntries(Object.entries(m).map(([k, w]) => [k, w.en]));
  return { verbs: en(ACTION_VERBS), objects: en(ACTION_OBJECTS) };
}

/** The rules as data, for `labib-egress` (`net-rules.json`, kept equal to this by test/net.test.ts). */
export function netRulesData(): {
  version: 1; grammar: readonly string[]; graphqlPeekBytes: number; answerHeader: string; never: typeof NET_NEVER;
  gidPool: { prefix: string; size: number }; services: readonly NetService[]; destinations: readonly NetDestination[];
  words: { verbs: Record<string, string>; objects: Record<string, string> };
} {
  return {
    version: 1, grammar: NET_PATH_GRAMMAR, graphqlPeekBytes: GRAPHQL_PEEK_BYTES, answerHeader: NET_ANSWER_HEADER, never: NET_NEVER,
    gidPool: { prefix: 'labib-n', size: NET_GID_POOL }, services: NET_SERVICES, destinations: NET_DESTINATIONS, words: englishWords(),
  };
}
