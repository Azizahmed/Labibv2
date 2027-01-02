// What the panel keeps of text that isn't sent (lib/drafts.ts): it outlives its box, is forgotten when sent or cancelled,
// and while anything is kept the page asks before it is left.
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, test, vi } from 'vitest';
import assert from 'node:assert/strict';
import { clearDrafts, draftsUnder, forgetDraft, hasDraft, hasDrafts, keepDraft, useDraft } from '../lib/drafts';

afterEach(() => { clearDrafts(); vi.unstubAllGlobals(); });

/** a box as it opens: what it shows, and what it can do */
function open<T>(key: string, initial: T) {
  let got!: ReturnType<typeof useDraft<T>>;
  renderToString(createElement(() => { got = useDraft(key, initial); return null; }));
  const [value, set, forget] = got;
  return { value, set, forget };
}

test('what was typed is there when its box opens again, until it is sent or cancelled', () => {
  assert.equal(open('reply:1', '').value, '');
  open('reply:1', '').set('Hello');
  assert.equal(open('reply:1', '').value, 'Hello');
  assert.equal(open('reply:2', '').value, '', 'another record’s box got it');
  open('reply:1', '').forget();
  assert.equal(open('reply:1', '').value, '');
  assert.equal(hasDrafts(), false);
});

test('back to what it started as, there is nothing to keep', () => {
  const start = { start: {}, patch: {} as Record<string, string> };
  open('edit:1', start).set({ start: {}, patch: { title: 'New' } });
  assert.ok(hasDraft('edit:1'));
  assert.deepEqual(open('edit:1', start).value.patch, { title: 'New' });
  open('edit:1', start).set({ start: {}, patch: {} });
  assert.equal(hasDraft('edit:1'), false);
  keepDraft('note:1', 'x', '');
  keepDraft('note:1', '', '');
  assert.equal(hasDraft('note:1'), false);
});

test('leaving the page asks first only while something is kept', () => {
  const heard = new Set<unknown>();
  vi.stubGlobal('window', { addEventListener: (_: string, f: unknown) => heard.add(f), removeEventListener: (_: string, f: unknown) => heard.delete(f) });
  keepDraft('reply:1', 'a', '');
  keepDraft('note:1', 'b', '');
  assert.equal(heard.size, 1);
  let stopped = false;
  ([...heard][0] as (e: unknown) => void)({ preventDefault: () => { stopped = true; } });
  assert.ok(stopped);
  forgetDraft('reply:1');
  assert.equal(heard.size, 1);
  forgetDraft('note:1');
  assert.equal(heard.size, 0);
  keepDraft('reply:1', 'a', '');
  clearDrafts();
  assert.equal(heard.size, 0);
});

test('the new records of one kind are found, to go on with them', () => {
  keepDraft('new:invoice:', { patch: { title: 'a' } }, null);
  keepDraft('new:invoice:acc_1 ord_2', { patch: { title: 'b' } }, null);
  keepDraft('new:ticket:', { patch: { title: 'c' } }, null);
  assert.deepEqual(draftsUnder<{ patch: { title: string } }>('new:invoice:').map((x) => x.value.patch.title), ['a', 'b']);
});
