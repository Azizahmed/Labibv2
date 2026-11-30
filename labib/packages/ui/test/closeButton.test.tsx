import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import { CloseButton, escapeCloses, type EscapeNode } from '../src/CloseButton';
import { installTranslations } from '../src/i18n';

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

/** a stand-in element: its parent chain and whether it is a modal */
function node(parent: Node | null = null, modal = false): Node { return new Node(parent, modal); }
class Node implements EscapeNode {
  constructor(readonly parent: Node | null, readonly modal: boolean) {}
  contains(other: unknown): boolean { for (let n = other as Node | null; n; n = n.parent) if (n === this) return true; return false; }
  closest(): EscapeNode | null { for (let n: Node | null = this; n; n = n.parent) if (n.modal) return n; return null; }
}
const esc = { key: 'Escape', defaultPrevented: false, isComposing: false };

describe('the one close button', () => {
  it('is a round ✕ named Close, with Esc in its tooltip, in English and Arabic', () => {
    setLocale('en');
    const en = renderToStaticMarkup(createElement(CloseButton, { onClose: () => undefined }));
    expect(en).toContain('class="lb-close"');
    expect(en).toContain('data-place="end"');
    expect(en).toContain('aria-label="Close"');
    expect(en).toContain('title="Close (Esc)"');
    expect(en).toContain('<svg');
    setLocale('ar');
    const ar = renderToStaticMarkup(createElement(CloseButton, { onClose: () => undefined, place: 'away' }));
    expect(ar).toContain('aria-label="إغلاق"');
    expect(ar).toContain('title="إغلاق (Esc)"');
    expect(ar).toContain('data-place="away"');
    setLocale('en');
  });

  it('takes a label of its own and can be disabled', () => {
    const out = renderToStaticMarkup(createElement(CloseButton, { onClose: () => undefined, label: 'Close panel', disabled: true, place: 'corner' }));
    expect(out).toContain('aria-label="Close panel"');
    expect(out).toContain('disabled=""');
    expect(out).toContain('data-place="corner"');  });

  it('has a light ✕ for a surface that stays dark (the computer viewer)', () => {
    const out = renderToStaticMarkup(createElement(CloseButton, { onClose: () => undefined, onDark: true }));
    expect(out).toContain('data-tone="on-dark"');
    expect(renderToStaticMarkup(createElement(CloseButton, { onClose: () => undefined }))).not.toContain('data-tone');
  });
});

describe('Escape closes', () => {
  const body = node();
  const overlay = node(body, true);
  const field = node(overlay);

  it('the modal surface on top, with the focus in it or nowhere', () => {
    expect(escapeCloses(esc, { root: overlay, at: field, focusOnly: false, onTop: true })).toBe(true);
    expect(escapeCloses(esc, { root: overlay, at: body, focusOnly: false, onTop: true })).toBe(true);
    expect(escapeCloses(esc, { root: overlay, at: null, focusOnly: false, onTop: true })).toBe(true);
  });

  it('not a surface under another one, nor one a dialog was opened over', () => {
    expect(escapeCloses(esc, { root: overlay, at: field, focusOnly: false, onTop: false })).toBe(false);
    const dialog = node(body, true);
    expect(escapeCloses(esc, { root: overlay, at: node(dialog), focusOnly: false, onTop: true })).toBe(false);
  });

  it('a side panel only while the focus is in it (the chat keeps its own Escape)', () => {
    const panel = node(body);
    expect(escapeCloses(esc, { root: panel, at: node(panel), focusOnly: true, onTop: false })).toBe(true);
    expect(escapeCloses(esc, { root: panel, at: node(body), focusOnly: true, onTop: true })).toBe(false);
    expect(escapeCloses(esc, { root: null, at: node(body), focusOnly: true, onTop: true })).toBe(false);
  });

  it('never for another key, a key already taken, or while composing', () => {
    expect(escapeCloses({ ...esc, key: 'Enter' }, { root: overlay, at: field, focusOnly: false, onTop: true })).toBe(false);
    expect(escapeCloses({ ...esc, defaultPrevented: true }, { root: overlay, at: field, focusOnly: false, onTop: true })).toBe(false);
    expect(escapeCloses({ ...esc, isComposing: true }, { root: overlay, at: field, focusOnly: false, onTop: true })).toBe(false);
  });
});
