/** LABIB: a message that waits for a free place on the cloud computer, in the window and the web app: why, Cancel, larger plans. */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ThreadSchema, type Message, type Thread } from '@appubot/protocol';
import { botWaits, setLocale } from '@appubot/chat-core';
import { MOST_AGENTS_AT_ONCE } from '@labib/ui/accountPages';
import { PlaceBar, WaitsForPlace } from './PlaceBar';

const msg: Message = { id: 'm1', threadId: 't1', role: 'user', parts: [{ type: 'text', text: 'hi' }], status: 'complete', via: 'desktop', createdAt: 1, updatedAt: 1 };
const place = { since: 1, atOnce: 2, ahead: 1, messages: ['m1'] };
const bar = (atOnce = 2) => renderToStaticMarkup(createElement(PlaceBar, { place: { ...place, atOnce } }));

describe('a message that waits for a free place', () => {
  it('says why over the composer, and offers larger plans while there is one', () => {
    setLocale('en');
    expect(bar()).toContain('2 agents are already working on your cloud computer');
    expect(bar()).toContain('See larger plans');
    expect(bar(MOST_AGENTS_AT_ONCE)).not.toContain('See larger plans');
  });

  it('can be edited or cancelled under the message', () => {
    setLocale('en');
    const html = renderToStaticMarkup(createElement(WaitsForPlace, { msg }));
    for (const w of ['Waiting for a free place', 'Edit', 'Cancel']) expect(html).toContain(w);
  });

  it('shows on its agent’s row, a team’s own threads apart', () => {
    const t = { botId: 'b1', source: 'desktop', place } as Thread;
    expect(botWaits([t], 'b1')).toBe(true);
    expect(botWaits([{ ...t, source: 'group' }], 'b1')).toBe(false);
    expect(botWaits([{ ...t, place: undefined }], 'b1')).toBe(false);
  });

  it('is optional on the wire: a computer from before sends none, and an app from before drops it', () => {
    const base = { id: 't1', botId: 'b1', title: 'x', providerId: 'p', cwd: '/', status: 'idle', modes: [], models: [], efforts: [], commands: [], source: 'desktop', createdAt: 1, updatedAt: 1 };
    expect(ThreadSchema.parse(base).place).toBeUndefined();
    expect(ThreadSchema.parse({ ...base, place }).place).toEqual(place);
    const { place: _p, ...before } = ThreadSchema.shape;
    expect(ThreadSchema.pick(Object.fromEntries(Object.keys(before).map((k) => [k, true])) as never).parse({ ...base, place })).not.toHaveProperty('place');
  });
});
