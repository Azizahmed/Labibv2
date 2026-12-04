import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { GatewayCall } from '@labib/catalogue';
import { HireGallery } from '../src/HireGallery';
import { HirePage } from '../src/HirePage';
import { TeamWizard } from '../src/TeamWizard';
import { bundledCatalogue } from '../src/catalogueData';
import { teamWizard } from '../src/hireActions';
import { goToStep, swapMember, type WizardStep } from '../src/teamWizard';
import { installTranslations } from '../src/i18n';
import type { HireBridge } from '../src/hireStore';

const bridge = (providers: HireBridge['providers'] = [{ id: 'claude-code', name: 'Claude Code', installed: true, enabled: true }]): HireBridge => ({
  call: (async () => { throw new Error('not called while rendering'); }) as unknown as GatewayCall,
  providers,
  defaultProviderId: 'claude-code',
});

beforeAll(() => {
  installTranslations();
  addTranslations(TRANSLATIONS);
});

describe('the Hire a team gallery', () => {
  it('shows the twelve teams as cards with faces, a title, a description and a hire button, in English', () => {
    setLocale('en');
    const out = renderToStaticMarkup(createElement(HireGallery, { bridge: bridge() }));
    expect(out.match(/<article class="lb-card"/g)).toHaveLength(12);
    expect(out).toContain('Hire a team');
    expect(out).toContain('Search teams');
    expect(out.match(/Hire this team/g)).toHaveLength(12);
    expect(out).toContain('5 agents');
    expect(out).toContain('Led by ');
    expect(out).toContain('class="ff-host"');
    expect(out).not.toContain('disabled=""><');
  });

  it('closes with one ✕ away from the window\'s own buttons, and no Close word beside it', () => {
    setLocale('en');
    const out = renderToStaticMarkup(createElement(HireGallery, { bridge: bridge() }));
    expect(out.match(/class="lb-close"/g)).toHaveLength(1);
    expect(out).toContain('data-place="away"');
    expect(out).toContain('title="Close (Esc)"');
    expect(out).not.toMatch(/>Close</);
  });

  it('shows them in Arabic, with Arabic cards and the page\'s own words', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = renderToStaticMarkup(createElement(HireGallery, { bridge: bridge() }));
    expect(out.match(/<article class="lb-card"/g)).toHaveLength(12);
    expect(out).toContain('وظّف فريقًا');
    expect(out).toContain('مكتب العمليات');
    expect(out).toContain('وظّف هذا الفريق');
    expect(out).toContain('بقيادة لمياء');
    expect(out).toContain('dir="rtl"');
    expect(out).toContain('5 وكلاء');
    setLocale('en');
  });

  it('says so, and does not let a team be hired, when no agent engine can run', () => {
    setLocale('en');
    const out = renderToStaticMarkup(createElement(HireGallery, { bridge: bridge([]) }));
    expect(out).toContain('No agent engine is installed');
    expect(out.match(/disabled=""/g)?.length).toBe(12);
  });
});

describe('the new-agent page', () => {
  it('starts on the Job step: a blank start and the fifteen ready-made agents, with three steps in the bar', () => {
    setLocale('en');
    const out = renderToStaticMarkup(createElement(HirePage, { bridge: bridge() }));
    expect(out).toContain('1. Job');
    expect(out).toContain('2. Who');
    expect(out).toContain('3. How it works');
    expect(out).toContain('aria-current="step"');
    expect(out).toContain('Start from scratch');
    expect(out.match(/data-starter="/g)).toHaveLength(15);
    expect(out).toContain('Give it a name to hire it.');
    expect(out).toMatch(/disabled=""[^>]*>Hire</);
    // one ✕ and, on the first step, Back to the gallery (no second Back in the bar)
    expect(out.match(/class="lb-close"/g)).toHaveLength(1);
    expect(out.match(/>Back</g)).toHaveLength(1);
    expect(out).not.toMatch(/>Close</);
  });

  it('is in Arabic when the interface is', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = renderToStaticMarkup(createElement(HirePage, { bridge: bridge() }));
    expect(out).toContain('وكيل جديد');
    expect(out).toContain('1. الوظيفة');
    expect(out).toContain('ابدأ من الصفر');
    expect(out).toContain('أعطه اسمًا ليمكن توظيفه.');
    expect(out).toContain('aria-label="إغلاق"');
    setLocale('en');
  });
});

describe('the hire-a-team wizard', () => {
  const withBots = (): HireBridge => ({
    ...bridge(), homeDir: '/home/sara', pickFolder: async () => null,
    bots: [{ id: 'bot-nour', name: 'Nour', job: 'Writes the weekly report', shape: 'circle', color: '#f60' }],
  });
  const draw = (step: WizardStep, lang: 'en' | 'ar' = 'en', b = withBots()) => {
    let w = goToStep(teamWizard(b, bundledCatalogue(), 'operations-office', lang), step);
    if (step === 'review') w = swapMember(w, w.members[1]!.key, b.bots![0]!);
    return renderToStaticMarkup(createElement(TeamWizard, { bridge: b, teamId: 'operations-office', initial: w }));
  };

  it('opens on the team: what it does, who leads, the room’s rules, with four steps, one ✕ and Back to the gallery', () => {
    setLocale('en');
    const out = draw('team');
    expect(out).toContain('Hire Operations office');
    for (const s of ['1. The team', '2. The agents', '3. The folder', '4. Review']) expect(out).toContain(s);
    expect(out).toContain('What this team does');
    expect(out).toContain('Lamia leads the team');
    expect(out).toContain('up to 4 messages');
    // one close: the ✕ (CloseButton.tsx), no Close or Cancel words beside it; Back on the first step goes to the gallery
    expect(out.match(/class="lb-close"/g)).toHaveLength(1);
    expect(out).toContain('aria-label="Close"');
    expect(out).not.toMatch(/>(Close|Cancel)</);
    expect(out).toContain('>Back<');
    expect(out).toContain('nothing is hired');
    expect(out).not.toContain('Hire the team');
  });

  it('shows each agent’s role and skills, with Swap, Remove, Make lead and Add one of yours', () => {
    setLocale('en');
    const out = draw('agents');
    expect(out.match(/data-member="/g)).toHaveLength(5);
    expect(out.match(/class="lb-tw-skill"/g)!.length).toBeGreaterThan(5);
    expect(out.match(/>Swap</g)).toHaveLength(5);
    expect(out.match(/>Remove</g)).toHaveLength(5);
    expect(out.match(/>Make lead</g)).toHaveLength(4);
    expect(out).toContain('Add one of your agents');
  });

  it('offers the team’s own folder and the folder picker, typing the path being the second way', () => {
    setLocale('en');
    const out = draw('folder');
    expect(out).toContain('/home/sara/Labib Teams/Operations office');
    expect(out).toContain('Choose folder…');
    expect(out).toContain('Type a path instead');
    expect(out).not.toContain('computer in the cloud');
    // on a cloud computer this machine's picker can't reach its folders: the path is typed, and the page says why
    const remote = draw('folder', 'en', { ...withBots(), pickFolder: undefined });
    expect(remote).not.toContain('Choose folder…');
    expect(remote).toContain('value="/home/sara/Labib Teams/Operations office"');
    expect(remote).toContain('your computer in the cloud');
  });

  it('reviews what hiring makes, then Hire', () => {
    setLocale('en');
    const out = draw('review');
    expect(out).toContain('4 new agents, with their skills');
    expect(out).toContain('1 of your agents joins the room');
    expect(out).toContain('/home/sara/Labib Teams/Operations office');
    expect(out).toContain('Already yours');
    expect(out).toContain('Hire the team');
  });

  it('is in Arabic, right to left, with the folder’s path left to right', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    expect(draw('team', 'ar')).toContain('لمياء يقود الفريق');
    expect(draw('agents', 'ar')).toContain('استبدل');
    const folder = draw('folder', 'ar');
    expect(folder).toContain('dir="ltr"');
    expect(folder).toContain('مكتب العمليات');
    const review = draw('review', 'ar');
    expect(review).toContain('وظّف الفريق');
    expect(review).toContain('4 وكلاء جدد');
    expect(review).toContain('dir="rtl"');
    setLocale('en');
  });
});
