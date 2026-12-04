/**
 * LABIB: the window's notices (@labib/ui/notices): a quick notice from the same source changes the card on screen, one
 * that takes a while turns from loading into its outcome in the same card (`toastPromise`), and a bot's outward
 * action counts down with Undo and then says what became of it, from the computer's events.
 */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Bot } from '@appubot/protocol';
import { getState, pushToast, setState, toastPromise } from './store';
import { applyEvent } from './events';
import { installTranslations } from '@labib/ui/i18n';

installTranslations();

vi.mock('./gateway', async (orig) => ({ ...(await orig<typeof import('./gateway')>()), rpc: vi.fn(async (m: string) => (m === 'outward.undo' ? { undone: true } : { items: [] })) }));

beforeEach(() => { setState({ toasts: [], bots: [{ id: 'b1', name: 'Rasikh' } as unknown as Bot] }); });

describe('notices', () => {
  it('changes the card from the same chat instead of adding one, and keeps an error apart', () => {
    const a = pushToast({ title: 'Rasikh replied', body: 'one', level: 'info', threadId: 't1' });
    const b = pushToast({ title: 'Rasikh replied', body: 'two', level: 'info', threadId: 't1' });
    expect(b).toBe(a);
    expect(getState().toasts.map((t) => t.body)).toEqual(['two']);
    pushToast({ title: 'Couldn’t send', level: 'error', threadId: 't1' });
    pushToast({ title: 'Rasikh replied', body: 'three', level: 'info', threadId: 't1' });
    expect(getState().toasts.map((t) => t.body ?? t.title)).toEqual(['Couldn’t send', 'three']);
  });

  it('turns a loading notice into its outcome in the same card', async () => {
    let done!: (v: string) => void;
    const work = toastPromise(new Promise<string>((r) => { done = r; }), {
      loading: { title: 'Rasikh is drafting the email…', level: 'info', threadId: 't1' },
      success: (r) => ({ title: `Drafted: ${r}`, level: 'success', threadId: 't1' }),
      error: () => ({ title: 'Couldn’t draft it', level: 'error' }),
    });
    const [loading] = getState().toasts;
    expect(loading).toMatchObject({ title: 'Rasikh is drafting the email…', busy: true, sticky: true });
    done('the invoice');
    expect(await work).toBe('the invoice');
    expect(getState().toasts).toHaveLength(1);
    expect(getState().toasts[0]).toMatchObject({ id: loading!.id, title: 'Drafted: the invoice', busy: false, sticky: false, level: 'success' });
  });

  it('shows a failure in the same card and passes it on', async () => {
    const work = toastPromise(Promise.reject(new Error('no network')), {
      loading: { title: 'Sending…', level: 'info' },
      success: () => ({ title: 'Sent', level: 'success' }),
      error: (e) => ({ title: 'Couldn’t send', body: (e as Error).message, level: 'error' }),
    });
    await expect(work).rejects.toThrow('no network');
    expect(getState().toasts).toMatchObject([{ title: 'Couldn’t send', body: 'no network', level: 'error', busy: false }]);
  });

  it('counts a bot’s outward action down with Undo, then says what became of it in that card', () => {
    applyEvent('outward.pending', { id: 'h1', threadId: 't1', botId: 'b1', kind: 'send', tools: ['GMAIL_SEND_EMAIL'], labels: ['Gmail · send email'], createdAt: 1, delayMs: 8000, leftMs: 8000 });
    const [card] = getState().toasts;
    expect(card).toMatchObject({ id: 'outward:h1', title: 'Rasikh is about to send', body: 'Gmail · send email', sticky: true, threadId: 't1' });
    expect(card!.countdown!.totalMs).toBe(8000);
    expect(card!.actions!.map((a) => a.label)).toEqual(['Undo']);
    // a quick notice from its chat doesn't take the countdown's place
    pushToast({ title: 'Rasikh replied', level: 'info', threadId: 't1' });
    expect(getState().toasts).toHaveLength(2);
    applyEvent('outward.settled', { id: 'h1', threadId: 't1', botId: 'b1', kind: 'send', outcome: 'undone', by: 'desktop' });
    expect(getState().toasts.find((t) => t.id === 'outward:h1')).toMatchObject({ title: 'Undone', body: 'Nothing was sent.', sticky: false, countdown: undefined, actions: undefined });
  });
});
