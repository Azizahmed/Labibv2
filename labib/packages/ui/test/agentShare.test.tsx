/**
 * Sharing an agent: the view both dialogs draw shows the instructions and every skill file in full (the receiver reads
 * what becomes orders to their agent), lists what never goes and what stayed behind for the sharer, and says a refusal
 * by its code in English and Arabic. Settings › Shared pages says which kind each link is.
 */
import { createElement as h, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t } from '@appubot/chat-core';
import { installTranslations } from '../src/i18n';
import { AGENT_SHARE_AR, AGENT_SHARE_EN, AgentContentsView, agentShareError, arrivesText, previewSharedAgent, skillsText } from '../src/agentShare';
import { SharesSettings, previewShares, type SharesKit } from '../src/shares';

beforeAll(async () => {
  installTranslations();
  addTranslations(TRANSLATIONS);
  setLocale('ar');
  await vi.waitFor(() => expect(t('labib.agentShare.row')).toBe('مشاركة الوكيل'));
  setLocale('en');
});
afterEach(() => setLocale('en'));

describe('a shared agent, in full', () => {
  it('shows its instructions and every skill’s text whole', () => {
    const c = previewSharedAgent(0);
    const long = `${'Line of orders. '.repeat(400)}THE END`;
    const html = renderToStaticMarkup(h(AgentContentsView, { preview: { ...c, instructions: long } }));
    expect(html).toContain('THE END');
    expect(html).toContain('Put it in Invoices/&lt;year&gt;/&lt;month&gt;.');
    expect(html).toContain('Invoice for {{client}}');
    expect(html).toContain('اجمع الفواتير ثم احسب الضريبة.');
    expect(html).toContain('dir="auto"');
    // the receiver's view has no sharer's lists
    expect(html).not.toContain('Never goes');
  });

  it('tells the sharer what never goes and what stayed behind, in both languages', () => {
    const c = previewSharedAgent(0);
    const en = renderToStaticMarkup(h(AgentContentsView, { preview: c, contents: c }));
    expect(en).toContain('Never goes');
    expect(en).toContain('Sign-ins and model logins');
    expect(en).toContain('file-invoice/.env');
    expect(en).toContain('looks like a secret');
    setLocale('ar');
    const ar = renderToStaticMarkup(h(AgentContentsView, { preview: c, contents: c }));
    expect(ar).toContain('لا يُرسَل أبدًا');
    expect(ar).toContain('ذاكرته');
    expect(ar).toContain('يبدو سرًّا');
    expect(skillsText(2)).toBe('مهارتان');
    expect(skillsText(3)).toBe('3 مهارات');
  });

  it('says a refusal by its code, else as it came', () => {
    expect(agentShareError({ code: 'agent_share_gone', message: 'x' }, 'f')).toBe('That link has expired or was revoked.');
    setLocale('ar');
    expect(agentShareError({ code: 'agent_share_link' }, 'f')).toContain('ليس رابطًا لوكيل مشترك');
    expect(agentShareError({ code: 'something_else', message: 'As it came' }, 'f')).toBe('As it came');
    expect(agentShareError(null, 'fallback')).toBe('fallback');
  });

  it('has Arabic for every English line, with the same placeholders', () => {
    for (const [k, v] of Object.entries(AGENT_SHARE_EN)) {
      if (k.endsWith('_zero') || k.endsWith('_one') || k.endsWith('_other')) continue;
      expect(AGENT_SHARE_AR[k], k).toBeTruthy();
      expect((AGENT_SHARE_AR[k]!.match(/\{\w+\}/g) ?? []).sort(), k).toEqual((v.match(/\{\w+\}/g) ?? []).sort());
    }
    // an agent is «وكيل», never «بوت»
    expect(Object.values(AGENT_SHARE_AR).join(' ')).not.toContain('بوت');
  });
});

describe('Settings › Shared pages', () => {
  const KIT: SharesKit = {
    SettingsGroup: ({ title, children }: { title?: string; children: ReactNode }) => h('section', null, h('h2', null, title), children),
    Button: ({ children }: { children: ReactNode }) => h('button', null, children),
    icons: { copy: null, revoke: null }, row: 'row', rowTitle: 'row-title', rowDescription: 'row-desc',
  };
  it('says whether a link is a page or an agent', () => {
    const items = previewShares(Date.UTC(2026, 11, 8));
    const html = renderToStaticMarkup(h(SharesSettings, { kit: KIT, bridge: { list: async () => items, revoke: async () => true, copy: () => undefined, confirm: () => undefined }, initial: items }));
    expect(html).toContain('<bdi>Agent</bdi>');
    expect(html).toContain('<bdi>Page</bdi>');
    setLocale('ar');
    const ar = renderToStaticMarkup(h(SharesSettings, { kit: KIT, bridge: { list: async () => items, revoke: async () => true, copy: () => undefined, confirm: () => undefined }, initial: items }));
    expect(ar).toContain('<bdi>وكيل</bdi>');
    expect(ar).toContain('<bdi>صفحة</bdi>');
  });
});

describe('how an added agent arrives', () => {
  it('says Auto and Full access in the permission picker’s own words, in both languages', () => {
    expect(arrivesText()).toBe('It arrives on Auto: Goes ahead with safe actions on its own and asks you about the rest. It never starts on Full access, runs on your own model login, and doesn’t use the computer until you turn that on.');
    setLocale('ar');
    expect(arrivesText()).toBe('يصل على «تلقائي»: يمضي في الخطوات الآمنة وحده، ويسألك عن الباقي. ولا يبدأ أبدًا على «وصول كامل»، ويعمل بحساب النموذج الخاص بك، ولا يستخدم الكمبيوتر حتى تفعّل ذلك.');
    expect(arrivesText()).toContain(t('labib.app.mode.desc.auto'));
  });
});
