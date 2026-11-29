import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, shortReply, transcriptText } from '@appubot/chat-core';
import type { Part } from '@appubot/protocol';
import { McpAppCard, type AppPart, type McpAppsBridge } from '../src/McpAppCard';
import { installTranslations } from '../src/i18n';

const part: AppPart = {
  type: 'app', appId: 'app_1', connector: 'Weather', tool: 'show_weather', title: 'Show weather', uri: 'ui://weather/view',
  input: { city: 'Riyadh' }, result: { content: [{ type: 'text', text: 'Sunny in Riyadh, 31°C' }] }, text: 'Sunny in Riyadh, 31°C',
};

const bridge: McpAppsBridge = {
  view: () => new Promise(() => undefined),
  call: async () => ({}),
  message: async () => undefined,
  permission: async () => false,
  openLink: () => undefined,
  frameUrl: () => null,
  useDark: () => true,
  hostInfo: { name: 'Labib', version: 'test' },
};

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

describe('a connector’s app in the chat', () => {
  it('names the app and its tool above it, and opens at its size while it loads', () => {
    setLocale('en');
    const out = renderToStaticMarkup(createElement(McpAppCard, { part, bridge }));
    expect(out).toContain('aria-label="Weather app"');
    expect(out).toContain('<span dir="auto">Weather app</span>');
    expect(out).toContain('<span dir="auto" class="lb-app-tool">Show weather</span>');
    expect(out).toContain('Opening the Weather app…');
    expect(out).toContain('data-border="true"');
    // no frame and no tool data before the core says where the app loads from
    expect(out).not.toContain('<iframe');
  });

  it('is drawn in Arabic, its names kept in their own direction', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = renderToStaticMarkup(createElement(McpAppCard, { part: { ...part, prefersBorder: false }, bridge }));
    expect(out).toContain('تطبيق Weather');
    expect(out).toContain('يُفتح تطبيق Weather…');
    expect(out).toContain('data-border="false"');
    setLocale('en');
  });
});

describe('a connector’s app where it can’t be drawn', () => {
  it('reads as one plain line in a transcript: the app, its tool, the tool’s words', () => {
    const msg = { role: 'agent' as const, status: 'complete' as const, parts: [part as Part, { type: 'text', text: 'Here is the weather.' } as Part] };
    expect(transcriptText(msg)).toBe('[Weather app (Show weather)] Sunny in Riyadh, 31°C\nHere is the weather.');
    expect(transcriptText({ ...msg, parts: [{ ...part, title: undefined, text: '' }] })).toBe('[Weather app (show_weather)]');
  });

  it('makes a reply more than a short one (it gets suggestions under it, as a page does)', () => {
    expect(shortReply([{ type: 'text', text: 'Done.' }])).toBe(true);
    expect(shortReply([part, { type: 'text', text: 'Done.' }])).toBe(false);
  });
});
