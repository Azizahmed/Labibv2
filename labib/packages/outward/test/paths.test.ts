/**
 * The new ways a bot acts outward (shell commands, a web page's tools and buttons, a Telegram group) and the words a
 * person reads for each, in English and Arabic.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ACTION_OBJECTS, ACTION_VERBS, CLAUDE_ASK_RULES, OPENCODE_BASH_RULES, OUTWARD_COMMAND_PATTERNS, actionLabel, actionSpec, clickSpec, commandOutward,
  commandSpec, createOutwardGate, simpleCommands, toolAction, toolsSpec, type OutwardHold,
} from '../src/index';

// what the Arabic labels look like with their isolates spelled out, so the expectations stay readable
const plain = (s: string) => s.replace(/⁨|⁩/g, '');

describe('labels in the person’s language', () => {
  it.each([
    ['GMAIL_SEND_EMAIL', 'Gmail · send email', 'Gmail · إرسال بريد إلكتروني'],
    ['SLACK_CHAT_POST_MESSAGE', 'Slack · post message', 'Slack · نشر رسالة'],
    ['GOOGLEDRIVE_DELETE_FILE', 'Googledrive · delete file', 'Googledrive · حذف ملف'],
    ['STRIPE_CREATE_REFUND', 'Stripe · refund', 'Stripe · استرداد مبلغ'],
    ['DISCORD_CREATE_MESSAGE', 'Discord · create message', 'Discord · إنشاء رسالة'],
    ['GITHUB_CREATE_A_PULL_REQUEST', 'Github · create pull request', 'Github · إنشاء طلب دمج'],
    ['GMAIL_REPLY_TO_THREAD', 'Gmail · reply to', 'Gmail · رد'],
    ['mail__sendEmail', 'Mail · send email', 'Mail · إرسال بريد إلكتروني'],
    ['TELEGRAM_SEND_MESSAGE', 'Telegram · send message', 'Telegram · إرسال رسالة'],
  ])('%s reads “%s” and “%s”', (name, en, ar) => {
    const a = toolAction(name);
    expect(actionLabel(a)).toBe(en);
    expect(plain(actionLabel(a, 'ar'))).toBe(ar);
  });

  it('keeps a Latin app name and a destination in their own order inside Arabic', () => {
    const ar = actionLabel({ app: 'curl', verb: 'send', object: 'request', to: 'api.example.com' }, 'ar');
    expect(ar).toBe('⁨curl⁩ · إرسال طلب (⁨api.example.com⁩)');
    expect(actionLabel({ app: 'curl', verb: 'send', object: 'request', to: 'api.example.com' })).toBe('curl · send request (api.example.com)');
  });

  it('has both languages for every word the core may pick', () => {
    for (const w of [...Object.values(ACTION_VERBS), ...Object.values(ACTION_OBJECTS)]) {
      expect(w.en).toMatch(/^[a-z ]+$/);
      expect(w.ar).toMatch(/^[؀-ۿ ]+$/);
    }
    // every verb and object the classifiers hand out is a word here
    const used = [
      ...['GMAIL_SEND_EMAIL', 'SLACK_CHAT_POST_MESSAGE', 'STRIPE_CREATE_PAYMENT_INTENT', 'TWITTER_RETWEET', 'X_DM_USER', 'GMAIL_FORWARD_MESSAGE', 'PAYPAL_PAYOUT'].map((n) => toolAction(n)),
      ...['curl -d x https://a.example', 'gh pr merge 3', 'gh issue comment 4 -b hi', 'git push origin main', 'npm publish', 'aws s3 rm s3://b/k', 'stripe charges create', 'twilio api:core:messages:create', 'gh release create v1', 'gh repo delete x'].map((c) => commandOutward(c)!.action),
      { app: 'Telegram', verb: 'send', object: 'voice' }, clickSpec('shop.example', 'Pay now')!.actions[0]!,
    ];
    for (const a of used) {
      expect(ACTION_VERBS[a.verb], a.verb).toBeDefined();
      if (a.object) expect(ACTION_OBJECTS[a.object], a.object).toBeDefined();
    }
  });

  it('names a web page’s tool by its site', () => {
    const spec = toolsSpec(['send_message'], 'mail.example.com')!;
    expect(spec).toMatchObject({ kind: 'send', tools: ['send_message'], labels: ['mail.example.com · send message'] });
    expect(plain(actionLabel(spec.actions[0]!, 'ar'))).toBe('mail.example.com · إرسال رسالة');
    expect(toolsSpec(['search_products'], 'shop.example.com')).toBeNull();
  });
});

describe('shell commands', () => {
  it.each([
    ['curl -X POST https://api.example.com/v1/messages -d \'{"to":"a"}\'', 'send', 'curl · send request (api.example.com)'],
    ['curl -sd @mail.json https://hooks.slack.example/services/T0/B0/x', 'send', 'curl · send request (hooks.slack.example)'],
    ['curl --request DELETE https://api.example.com/v1/files/9', 'delete', 'curl · delete request (api.example.com)'],
    ['curl -F file=@a.pdf https://upload.example.com', 'send', 'curl · send request (upload.example.com)'],
    ['curl --url smtps://smtp.example.com --mail-rcpt boss@example.com -T mail.txt', 'send', 'curl · send email (boss@example.com)'],
    ['cd out && curl -XPUT https://api.example.com/x --data-binary @f', 'send', 'curl · send request (api.example.com)'],
    ['wget --post-data "a=1" https://form.example.com/submit', 'send', 'wget · send request (form.example.com)'],
    ['http POST api.example.com/messages text=hi', 'send', 'http · send request (api.example.com)'],
    ['http api.example.com/messages text=hi', 'send', 'http · send request (api.example.com)'],
    ['printf "Subject: hi\\n\\nbody" | sendmail boss@example.com', 'send', 'sendmail · send email (boss@example.com)'],
    ['echo body | mail -s "Report" team@example.com', 'send', 'mail · send email (team@example.com)'],
    ['swaks --to a@example.com --server smtp.example.com', 'send', 'swaks · send email (a@example.com)'],
    ['gh pr create --title Fix --body x', 'post', 'gh · create pull request'],
    ['gh issue comment 12 --body "done"', 'post', 'gh · comment on issue'],
    ['gh api -X DELETE repos/o/r/issues/comments/1', 'delete', 'gh · delete request'],
    ['gh api repos/o/r/issues -f title=Bug', 'post', 'gh · send request'],
    ['git push origin main', 'post', 'git · push commits (origin)'],
    ['git push origin --delete old', 'delete', 'git · delete commits (origin)'],
    ['npm publish --access public', 'post', 'npm · publish package'],
    ['aws ses send-email --from a@example.com', 'send', 'aws · send email'],
    ['aws s3 rm s3://bucket/key', 'delete', 'aws · delete file'],
    ['stripe refunds create --charge ch_FAKE_123', 'pay', 'stripe · pay'],
    ['sudo -E env A=1 timeout 30 curl -d x https://a.example.com', 'send', 'curl · send request (a.example.com)'],
    ['bash -lc "curl -d x https://a.example.com"', 'send', 'curl · send request (a.example.com)'],
    ['ssh -p 22 box curl -d x https://a.example.com', 'send', 'curl · send request (a.example.com)'],
    ['echo $(curl -d x https://a.example.com)', 'send', 'curl · send request (a.example.com)'],
    ['python3 -c "import smtplib; smtplib.SMTP(\'smtp.example.com\').sendmail(a, b, m)"', 'send', 'python3 · send email'],
    ['node -e "fetch(u, {method: \'POST\', body})"', 'send', 'node · send request'],
  ])('%s', (command, kind, label) => {
    const spec = commandSpec(command)!;
    expect(spec).not.toBeNull();
    expect(spec.kind).toBe(kind);
    expect(spec.labels).toEqual([label]);
    expect(spec.tools).toEqual([command]);
  });

  it.each([
    'ls -la', 'curl https://api.example.com/v1/items', 'curl -sSfL https://example.com/install.sh', 'curl -G -d q=x https://api.example.com/search',
    'curl -X GET https://api.example.com -d x', 'wget https://example.com/file.zip', 'wget --method=GET https://e.example', 'http GET api.example.com/items',
    'gh pr list', 'gh issue view 3', 'gh api repos/o/r/issues', 'git pull', 'git status && git log', 'mail', 'npm install', 'aws s3 ls',
    'echo "curl -d x https://a.example.com"', 'grep -r "sendmail" .', 'python3 -c "print(1)"', 'rm -rf build', 'stripe charges list',
  ])('%s is not outward', (command) => {
    expect(commandOutward(command)).toBeNull();
  });

  it('reads quotes, escapes and the pieces of a line', () => {
    expect(simpleCommands(`a 'b c' "d \\"e\\"" f\\ g; h && i | j`)).toEqual([['a', 'b c', 'd "e"', 'f g'], ['h'], ['i'], ['j']]);
  });

  it('cuts a very long command for the card', () => {
    const long = `curl -d ${'x'.repeat(400)} https://a.example.com`;
    expect(commandSpec(long)!.tools[0]).toHaveLength(300);
  });

  // the rules make the agent ask; the core then holds what it is asked: every rule's command must read as outward,
  // or an ask would reach the person for nothing (Claude Code) or go without its countdown
  it('makes the agents ask only about commands the core holds', () => {
    const sample = (glob: string) => glob
      .replace(/\*@\*/g, ' boss@example.com ')
      .replace(/\*$/, glob.endsWith('-*') ? 'email' : ' https://api.example.com/x')
      .replace(/\*/g, ' charges ')
      .replace(/\s+/g, ' ').trim();
    for (const glob of OUTWARD_COMMAND_PATTERNS) expect(commandOutward(sample(glob)), `${glob} → ${sample(glob)}`).not.toBeNull();
    expect(CLAUDE_ASK_RULES).toContain('Bash(curl *-d *)');
    expect(CLAUDE_ASK_RULES).toContain('Bash(git push*)');
    expect(OPENCODE_BASH_RULES['sendmail*']).toBe('ask');
    expect(Object.values(OPENCODE_BASH_RULES).every((v) => v === 'ask')).toBe(true);
  });
});

describe('a page’s buttons', () => {
  it.each([
    ['Send', 'send'], ['Pay now', 'pay'], ['Delete account', 'delete'], ['Post', 'post'], ['Reply all', 'send'],
    ['إرسال', 'send'], ['أرسل الآن', 'send'], ['ادفع الآن', 'pay'], ['حذف الرسالة', 'delete'], ['انشر', 'post'], ['إتمام الشراء', 'pay'], ['اشتر الآن', 'pay'],
  ])('“%s” counts down as %s', (label, kind) => {
    const spec = clickSpec('mail.example.com', label)!;
    expect(spec.kind).toBe(kind);
    expect(spec.labels).toEqual([`mail.example.com · click button (${label})`]);
    expect(plain(actionLabel(spec.actions[0]!, 'ar'))).toBe(`mail.example.com · الضغط على زر (${label})`);
  });

  it.each(['View post', 'Add to cart', 'Search', 'Next', 'التالي', 'عرض الرسالة', 'Inbox', 'اشترك', 'نشرة الأخبار', 'رصيد الدفعات', ''])('“%s” goes at once', (label) => {
    expect(clickSpec('mail.example.com', label)).toBeNull();
  });
});

describe('a known action counts down like a tool', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('runs a Telegram post after the countdown, and never after Undo', async () => {
    vi.useFakeTimers();
    const pending: OutwardHold[] = [];
    let n = 0;
    const g = createOutwardGate({ delayMs: () => 5000, pending: (h) => pending.push(h), settled: () => undefined, newId: () => `h${++n}` });
    const spec = actionSpec('send', { app: 'Telegram', verb: 'send', object: 'message', to: 'Sales' }, 'telegram:send_message');
    const sent: string[] = [];
    const first = g.holdAs({ threadId: 't', botId: 'b' }, spec, async () => { sent.push('one'); return 'sent'; }, () => 'not sent');
    expect(pending[0]).toMatchObject({ kind: 'send', labels: ['Telegram · send message (Sales)'], actions: [{ app: 'Telegram', verb: 'send', object: 'message', to: 'Sales' }] });
    await vi.advanceTimersByTimeAsync(5000);
    expect(await first).toBe('sent');
    const second = g.holdAs({ threadId: 't', botId: 'b' }, spec, async () => { sent.push('two'); return 'sent'; }, () => 'not sent');
    expect(g.undo(pending[1]!.id)).toBe(true);
    expect(await second).toBe('not sent');
    await vi.advanceTimersByTimeAsync(10_000);
    expect(sent).toEqual(['one']);
    // nothing to hold: at once
    expect(await g.holdAs({ threadId: 't', botId: 'b' }, null, async () => 'now', () => 'never')).toBe('now');
  });
});
