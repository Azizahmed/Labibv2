import { afterEach, describe, expect, it, vi } from 'vitest';
import { createOutwardGate, notRunText, outwardKind, outwardOf, toolLabel, type OutwardHold, type OutwardSettled } from '../src/index';

describe('outwardKind', () => {
  it.each([
    ['GMAIL_SEND_EMAIL', 'send'], ['GMAIL_REPLY_TO_THREAD', 'send'], ['GMAIL_FORWARD_MESSAGE', 'send'], ['GMAIL_SEND_DRAFT', 'send'],
    ['SLACK_CHAT_POST_MESSAGE', 'post'], ['SLACK_SEND_MESSAGE', 'send'], ['DISCORD_CREATE_MESSAGE', 'send'], ['TWITTER_CREATION_OF_A_POST', 'post'],
    ['GITHUB_CREATE_AN_ISSUE_COMMENT', 'post'], ['LINKEDIN_CREATE_LINKED_IN_POST', 'post'],
    ['STRIPE_CREATE_PAYMENT_INTENT', 'pay'], ['STRIPE_CREATE_REFUND', 'pay'], ['PAYPAL_DIRECT__send_invoice', 'send'],
    ['GOOGLEDRIVE_DELETE_FILE', 'delete'], ['GMAIL_MOVE_TO_TRASH', 'delete'], ['GOOGLECALENDAR_DELETE_EVENT', 'delete'],
    ['mail__sendEmail', 'send'], ['shop__payInvoice', 'pay'], ['files__remove-file', 'delete'],
  ])('%s is %s', (name, kind) => {
    expect(outwardKind(name)).toBe(kind);
  });

  it.each([
    'GMAIL_FETCH_EMAILS', 'GMAIL_CREATE_EMAIL_DRAFT', 'GMAIL_GET_SENT_MESSAGES', 'STRIPE_LIST_PAYMENT_INTENTS', 'SLACK_LIST_ALL_CHANNELS',
    'FACEBOOK_POSTS_LIST', 'OSV_GET_VULNERABILITY', 'PAYPAL_DIRECT__create_invoice', 'PAYPAL_DIRECT__list_transactions', 'SENDGRID_GET_STATS',
    'SHAREPOINT_LIST_SITES', 'POSTHOG_CAPTURE_EVENT', 'local_tools__echo', 'GOOGLECALENDAR_CREATE_EVENT', 'HUBSPOT_UPDATE_CONTACT',
  ])('%s is not outward', (name) => {
    expect(outwardKind(name)).toBeNull();
  });

  it('takes the first outward tool of a batch', () => {
    expect(outwardOf(['GMAIL_FETCH_EMAILS', 'GMAIL_DELETE_MESSAGE', 'GMAIL_SEND_EMAIL'])).toBe('delete');
    expect(outwardOf(['GMAIL_FETCH_EMAILS'])).toBeNull();
  });

  it('names a tool by its app and what it does', () => {
    expect(toolLabel('GMAIL_SEND_EMAIL')).toBe('Gmail · send email');
    expect(toolLabel('mail__sendEmail')).toBe('Mail · send email');
    expect(toolLabel('SLACK')).toBe('Slack');
  });
});

describe('the countdown', () => {
  afterEach(() => { vi.useRealTimers(); });

  function gate(delay = 8000) {
    vi.useFakeTimers();
    const pending: OutwardHold[] = [];
    const settled: OutwardSettled[] = [];
    let n = 0;
    const g = createOutwardGate({ delayMs: () => delay, pending: (h) => pending.push(h), settled: (s) => settled.push(s), newId: () => `h${++n}`, now: () => Date.now() });
    return { g, pending, settled };
  }
  const who = { threadId: 't1', botId: 'b1' };
  const notRun = (kind: string, outcome: string) => `not run: ${kind} ${outcome}`;

  it('runs a tool that only looks at once, with no countdown', async () => {
    const { g, pending } = gate();
    const run = vi.fn(async () => 'ok');
    expect(await g.hold(who, ['GMAIL_FETCH_EMAILS'], run, notRun)).toBe('ok');
    expect(run).toHaveBeenCalledOnce();
    expect(pending).toEqual([]);
  });

  it('runs an outward action only once the countdown ends', async () => {
    const { g, pending, settled } = gate();
    const run = vi.fn(async () => 'sent');
    const p = g.hold(who, ['GMAIL_SEND_EMAIL'], run, notRun);
    await vi.advanceTimersByTimeAsync(7900);
    expect(run).not.toHaveBeenCalled();
    expect(pending).toMatchObject([{ id: 'h1', kind: 'send', tools: ['GMAIL_SEND_EMAIL'], labels: ['Gmail · send email'], delayMs: 8000, leftMs: 8000 }]);
    expect(g.list()[0]!.leftMs).toBe(100);
    await vi.advanceTimersByTimeAsync(100);
    expect(await p).toBe('sent');
    expect(run).toHaveBeenCalledOnce();
    expect(settled).toEqual([{ id: 'h1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'done' }]);
    expect(g.list()).toEqual([]);
  });

  it('never runs it after Undo, and tells the bot so', async () => {
    const { g, settled } = gate();
    const run = vi.fn(async () => 'sent');
    const p = g.hold(who, ['SLACK_CHAT_POST_MESSAGE'], run, notRun);
    await vi.advanceTimersByTimeAsync(3000);
    expect(g.undo('h1', 'desktop')).toBe(true);
    expect(await p).toBe('not run: post undone');
    await vi.advanceTimersByTimeAsync(60_000);
    expect(run).not.toHaveBeenCalled();
    expect(settled).toEqual([{ id: 'h1', threadId: 't1', botId: 'b1', kind: 'post', outcome: 'undone', by: 'desktop' }]);
    // too late twice over: already settled
    expect(g.undo('h1')).toBe(false);
  });

  it('is too late to undo once it has gone', async () => {
    const { g } = gate(1000);
    const p = g.hold(who, ['GMAIL_DELETE_MESSAGE'], async () => 'gone', notRun);
    await vi.advanceTimersByTimeAsync(1000);
    expect(await p).toBe('gone');
    expect(g.undo('h1')).toBe(false);
  });

  it('drops what a stopped turn was counting down, and only that chat’s', async () => {
    const { g, settled } = gate();
    const mine = vi.fn(async () => 'a');
    const theirs = vi.fn(async () => 'b');
    const p1 = g.hold(who, ['GMAIL_SEND_EMAIL'], mine, notRun);
    const p2 = g.hold({ threadId: 't2', botId: 'b2' }, ['STRIPE_CREATE_REFUND'], theirs, notRun);
    g.stopThread('t1');
    expect(await p1).toBe('not run: send stopped');
    await vi.advanceTimersByTimeAsync(8000);
    expect(await p2).toBe('b');
    expect(mine).not.toHaveBeenCalled();
    expect(settled.map((s) => s.outcome)).toEqual(['stopped', 'done']);
  });

  it('reports a failed run as failed, and an error that ran as failed too', async () => {
    const { g, settled } = gate(10);
    const p = g.hold(who, ['GMAIL_SEND_EMAIL'], async () => ({ isError: true }), () => ({ isError: true }), (r) => r.isError);
    await vi.advanceTimersByTimeAsync(10);
    await p;
    const q = g.hold(who, ['GMAIL_SEND_EMAIL'], async () => { throw new Error('boom'); }, notRun);
    const caught = q.catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(10);
    expect(await caught).toBe('boom');
    expect(settled.map((s) => s.outcome)).toEqual(['failed', 'failed']);
  });

  it('runs nothing that waits when the app quits', async () => {
    const { g } = gate();
    const run = vi.fn(async () => 'x');
    const p = g.hold(who, ['GMAIL_SEND_EMAIL'], run, notRun);
    g.stop();
    expect(await p).toBe('not run: send stopped');
    expect(run).not.toHaveBeenCalled();
  });

  it('words what the bot hears when it did not run', () => {
    expect(notRunText('send', 'undone', ['Gmail · send email'])).toMatch(/pressed Undo.*Gmail · send email did not run.*Don't try it again/);
    expect(notRunText('send', 'stopped', ['Gmail · send email'])).toMatch(/turn was stopped/);
  });
});
