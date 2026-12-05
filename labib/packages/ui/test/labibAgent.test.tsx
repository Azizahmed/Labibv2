/**
 * Labib's own agent (the owner, item 49): the Office manager, named Labib, wears Labib's mark beside its name, known by
 * its id (`SystemInfo.officeManagerId`), never by a name; its name is fixed, so the bot wizard shows it read-only, with
 * the badge and a line saying why. Its words are in English and in Arabic.
 */
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { DEFAULT_FACE } from '@labib/avatar';
import { installTranslations } from '../src/i18n';
import { LABIB_AGENT_AR, LABIB_AGENT_EN, LabibAgentBadge, isLabibAgent } from '../src/labibAgent';
import { WizardBody, initialWizard } from '../src/botWizard';
import { MARK_URL } from '../src/rail/Mark';

beforeAll(() => { installTranslations(); addTranslations(TRANSLATIONS); });

describe('Labib’s own agent', () => {
  it('is the Office manager’s id, and nothing else: not a name, not a missing id', () => {
    expect(isLabibAgent('bot_office', 'bot_office')).toBe(true);
    expect(isLabibAgent('bot_other', 'bot_office')).toBe(false);
    expect(isLabibAgent('bot_office', undefined)).toBe(false); // a cloud computer: no Office manager
    expect(isLabibAgent(undefined, undefined)).toBe(false);
    expect(isLabibAgent('', '')).toBe(false);
  });

  it('wears Labib’s mark, its words in its tooltip and accessible name', () => {
    setLocale('en');
    const html = renderToStaticMarkup(createElement(LabibAgentBadge));
    expect(html).toContain('class="lb-agent-badge"');
    expect(html).toContain('role="img"');
    expect(html).toContain('aria-label="Labib’s own agent, the Office manager"');
    expect(html).toContain('title="Labib’s own agent, the Office manager"');
    expect(html).toContain(`src="${MARK_URL.replace(/&/g, '&amp;')}"`);
    expect(html).toContain('width="14"');
  });

  it('has its words in English and in Arabic, the role as Labib already says it', async () => {
    expect(Object.keys(LABIB_AGENT_AR).sort()).toEqual(Object.keys(LABIB_AGENT_EN).sort());
    setLocale('ar');
    await vi.waitFor(() => expect(t('labib.labibAgent.badge')).toBe('وكيل لبيب نفسه، مدير المكتب'));
    expect(t('labib.labibAgent.role')).toBe('مدير المكتب');
    expect(t('labib.labibAgent.nameFixed')).toBe('هذا وكيل لبيب نفسه، واسمه ثابت.');
    expect(t('labib.labibAgent.assistant')).toBe('المساعد');
    expect(renderToStaticMarkup(createElement(LabibAgentBadge))).toContain('aria-label="وكيل لبيب نفسه، مدير المكتب"');
    setLocale('en');
    expect(t('labib.labibAgent.role')).toBe('Office manager');
    expect(t('labib.labibAgent.assistant')).toBe('Assistant');
  });

  it('in the bot wizard: its name read-only with the badge and why, no dice; any other bot’s name is a field', () => {
    setLocale('en');
    const state = initialWizard('edit', { name: 'Labib', face: DEFAULT_FACE, instructions: 'x', skills: [], folder: '' });
    const locked = renderToStaticMarkup(createElement(WizardBody, { state, update: () => undefined, rerollName: () => 'Zed', nameLocked: true }));
    // its name as text, not a field, and no dice
    expect(locked).not.toMatch(/<input[^>]*value="Labib"/);
    expect(locked).toMatch(/class="lb-wz-name lb-wz-name-fixed"[^>]*><span dir="auto">Labib<\/span><span class="lb-agent-badge"/);
    expect(locked).toContain('lb-agent-badge');
    expect(locked).toContain('This is Labib’s own agent: its name stays as it is.');
    expect(locked).not.toContain('aria-label="Another name"');
    const open = renderToStaticMarkup(createElement(WizardBody, { state, update: () => undefined }));
    expect(open).toMatch(/<input[^>]*value="Labib"/);
    expect(open).not.toContain('lb-agent-badge');
    expect(open).not.toContain('its name stays as it is');
  });
});
