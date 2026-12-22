import { createElement } from 'react';
import { readFileSync } from 'node:fs';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale } from '@appubot/chat-core';
import type { GatewayCall } from '@labib/catalogue';
import { HireGallery } from '../src/HireGallery';
import { HirePage, SCRATCH_FACE, startingHire } from '../src/HirePage';
import { CURATED, DEFAULT_FACE, body, sameBody, sameStyle } from '@labib/avatar';
import { TeamWizard } from '../src/TeamWizardView';
import { bundledCatalogue } from '../src/catalogueData';
import { teamWizard } from '../src/hireActions';
import { goToStep, swapMember, type WizardStep } from '../src/teamWizard';
import { APPROVALS, APPROVAL_MODE, goTo, initialHire, openInterview, openLibrary, pickScratch, pickStarter, setApproval, setProvider, starterCards, type Approval, type HireState } from '@labib/catalogue';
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
  it('shows the fourteen teams as cards with faces, a title, a description and a hire button, in English', () => {
    setLocale('en');
    const out = renderToStaticMarkup(createElement(HireGallery, { bridge: bridge() }));
    expect(out.match(/<article class="lb-card"/g)).toHaveLength(14);
    expect(out).toContain('Hire a team');
    expect(out).toContain('Search teams');
    expect(out.match(/Hire this team/g)).toHaveLength(14);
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
    expect(out.match(/<article class="lb-card"/g)).toHaveLength(14);
    expect(out).toContain('وظّف فريقا');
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
    expect(out.match(/disabled=""/g)?.length).toBe(14);
  });
});

describe('the new-agent page', () => {
  const catalogue = () => bundledCatalogue();
  const card = (id: string, lang: 'en' | 'ar' = 'en') => starterCards(catalogue(), lang).find((c) => c.id === id)!;
  const draw = (state?: HireState, b = bridge()) => renderToStaticMarkup(createElement(HirePage, { bridge: b, ...(state ? { initial: state } : {}) }));

  it('opens on two ways in: Start from scratch and Browse the library, with one ✕ and no steps yet', () => {
    setLocale('en');
    const out = draw();
    expect(out).toContain('How do you want to start?');
    expect(out).toContain('data-way="scratch"');
    expect(out).toContain('Start from scratch');
    expect(out).toContain('data-way="library"');
    expect(out).toContain('Browse the library');
    expect(out).not.toContain('1. Job');
    expect(out).not.toMatch(/>Hire</);
    expect(out.match(/class="lb-close"/g)).toHaveLength(1);
    // opened straight from New agent there is nothing to go back to; from Hire a team, Back returns there
    expect(out).not.toMatch(/>Back</);
    expect(renderToStaticMarkup(createElement(HirePage, { bridge: bridge(), fromGallery: true }))).toMatch(/>Back</);
  });

  it('lists the library by category with search, each card with its job and its four parts', () => {
    setLocale('en');
    const out = draw(openLibrary(initialHire('en')));
    expect(out).toContain('1. Job');
    expect(out).toContain('3. How it works');
    expect(out.match(/data-starter="/g)).toHaveLength(24);
    for (const c of ['creators', 'business', 'work', 'study', 'home']) expect(out).toContain(`data-id="${c}"`);
    expect(out).toContain('Search the library');
    expect(out.match(/data-part="skills"/g)).toHaveLength(24);
    expect(out.match(/data-part="knowledge"/g)).toHaveLength(24);
    expect(out.match(/data-part="routines"/g)).toHaveLength(24);
    expect(out.match(/data-part="apps"/g)).toHaveLength(24);
    // the researcher's card says when it works and what it reads
    const researcher = out.slice(out.indexOf('data-starter="creator-researcher"'), out.indexOf('data-starter="creator-news-radar"'));
    expect(researcher).toContain('Morning research · Every day at 07:00');
    expect(researcher).toContain('X in your browser');
    expect(researcher).toContain('3 lines it starts with');
    expect(out).toContain('Use this agent');
  });

  it('shows the library in Arabic', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = draw(openLibrary(initialHire('ar')));
    expect(out).toContain('المكتبة');
    expect(out).toContain('صنّاع المحتوى');
    expect(out).toContain('كل يوم الساعة 07:00');
    expect(out).toContain('إكس في متصفحك');
    expect(out).toContain('يبدأ بـ3 أسطر');
    expect(out).toContain('اختر هذا الوكيل');
    const choose = draw();
    expect(choose).toContain('ابدأ من الصفر');
    expect(choose).toContain('تصفّح المكتبة');
    setLocale('en');
  });

  it('opens the builder\'s interview for Start from scratch, with Fill it in myself beside it', () => {
    setLocale('en');
    const out = draw(openInterview(initialHire('en')));
    expect(out).toContain('data-builder');
    expect(out).toContain('What should your new agent do?');
    expect(out).toContain('Runs on Claude Code');
    expect(out).toContain('Fill it in myself');
  });

  it('puts the two ways in the middle of the page, under a centred question', () => {
    setLocale('en');
    const out = draw();
    expect(out).toContain('class="lb-body" data-centred="true"');
    expect(out).toContain('<div class="lb-opening"><h2 class="lb-opening-title">How do you want to start?</h2><div class="lb-ways">');
    // the longer pages keep to the top: the library and the form scroll from there
    expect(draw(openLibrary(initialHire('en')))).not.toContain('data-centred');
    expect(draw(pickStarter(openLibrary(initialHire('en')), card('creator-sponsorship-hunter')))).not.toContain('data-centred');
  });

  it('shows Start from scratch with a curated face waiting to be built, not the default face', () => {
    setLocale('en');
    const out = draw();
    const scratch = out.slice(out.indexOf('data-way="scratch"'), out.indexOf('data-way="library"'));
    expect(scratch).toContain('class="ff-host"');
    expect(scratch).toContain(`d="${body('hexagon').d}"`);
    expect(scratch).not.toContain(`d="${body('owl').d}"`);
    expect(sameBody(SCRATCH_FACE, DEFAULT_FACE)).toBe(false);
    expect(CURATED.some((c) => sameStyle(c, SCRATCH_FACE))).toBe(true);
    expect(SCRATCH_FACE).toMatchObject({ shape: 'hexagon', colour: 7, expression: 'attentive' });
  });

  it('centres the interview, with the answer box and Send side by side and Fill it in myself an outlined button', () => {
    setLocale('en');
    const out = draw(openInterview(initialHire('en')));
    expect(out).toContain('class="lb-body" data-centred="true"');
    expect(out).toContain('<div class="lb-interview-head"><h2 class="lb-opening-title">Tell the agent builder what you need</h2>');
    expect(out).toMatch(/<form class="lb-compose"><textarea class="lb-field lb-compose-field"[^>]*rows="1"[^>]*><\/textarea><button type="submit" class="lb-btn" data-variant="primary"[^>]*>Send<\/button><\/form>/);
    expect(out).toMatch(/<button type="button" class="lb-btn" data-variant="outline" data-manual="true">Fill it in myself<\/button>/);
  });

  it('draws the interview in Arabic with the same pieces', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const out = draw(openInterview(initialHire('ar')));
    expect(out).toContain('class="lb-body" data-centred="true"');
    expect(out).toContain('أخبر باني الوكلاء بما تحتاج');
    expect(out).toMatch(/data-variant="outline" data-manual="true">سأملؤه بنفسي<\/button>/);
    expect(out).toMatch(/data-variant="primary"[^>]*>أرسل<\/button>/);
    expect(draw()).toContain('<h2 class="lb-opening-title">كيف تريد أن تبدأ؟</h2>');
    setLocale('en');
  });

  it('styles the outlined button and the answer row as the app does, in logical properties only', () => {
    const ui = readFileSync(new URL('../src/ui.css', import.meta.url), 'utf8');
    const lib = readFileSync(new URL('../src/library/library.css', import.meta.url), 'utf8');
    // the app's outline button (components/ui/Button.tsx): transparent, a 1px ring, the surface on hover
    expect(ui).toMatch(/\.lb-btn\[data-variant='outline'\] \{ background: transparent; box-shadow: inset 0 0 0 1px var\(--ab-border\); \}/);
    // the app's field focus (components/ui/Input.tsx): an ink ring, not the accent
    expect(ui).toMatch(/\.lb-field:focus \{ box-shadow: inset 0 0 0 1\.5px color-mix\(in srgb, var\(--ab-fg\) 26%, transparent\); \}/);
    // the answer box and Send are the same height, Send at the box's foot as it grows
    expect(lib).toMatch(/\.lb-compose \{[^}]*align-items: flex-end;/);
    expect(lib).toMatch(/\.lb-compose > \.lb-compose-field \{[^}]*min-block-size: 40px;/);
    expect(lib).toMatch(/\.lb-compose > \.lb-btn \{[^}]*height: 40px;/);
    expect(ui).toMatch(/\.lb-body\[data-centred\] > \.lb-wrap \{[^}]*margin-block: auto;/);
    expect(lib).not.toMatch(/(?:margin|padding)-(?:left|right)|text-align: (?:left|right)|\b(?:left|right):/);
  });

  it('goes straight to the form when no engine can run the builder', () => {
    setLocale('en');
    // the interview asked for, but no engine: the form shows instead of the interview
    const out = draw(openInterview(initialHire('en')), bridge([]));
    expect(out).not.toContain('data-builder');
  });

  it('fills every part from a pick, still open to change: instructions, knowledge, routines and apps', () => {
    setLocale('en');
    const s = pickStarter(openLibrary(initialHire('en')), card('creator-sponsorship-hunter'));
    const who = draw(s);
    expect(who).toContain('value="Bandar"');
    expect(who).toContain('Instructions');
    expect(who).toContain('Mawthooq');
    const work = draw(goTo(s, 'work'));
    expect(work).toContain('What it starts knowing');
    expect(work).toContain('data-routine="0"');
    expect(work).toContain('value="Weekly sponsor hunt"');
    expect(work).toContain('Every Sunday at 09:00');
    expect(work).toContain('data-app="gmail"');
    expect(work).toContain('data-app="site:linkedin.com"');
    expect(work).toContain('Add a routine');
    expect(work).toContain('Add an app or a site');
    expect(work).toMatch(/data-variant="primary"[^>]*>Hire</);
  });

  it('shows the form in Arabic', async () => {
    setLocale('ar');
    await new Promise((r) => setTimeout(r, 50));
    const s = pickStarter(openLibrary(initialHire('ar')), card('creator-invoice-chaser', 'ar'));
    const work = draw(goTo(s, 'work'));
    expect(work).toContain('ما يبدأ بمعرفته');
    expect(work).toContain('في اليوم 1 من كل شهر الساعة 10:00');
    expect(work).toContain('التطبيقات التي يحتاجها');
    expect(work).toContain('جداول');
    expect(draw(goTo(s, 'who'))).toContain('التعليمات');
    setLocale('en');
  });

  describe('Full access on an engine whose commands skip the countdown', () => {
    const engines: HireBridge['providers'] = [
      { id: 'claude-code', name: 'Claude Code', installed: true, enabled: true },
      { id: 'codex', name: 'Codex', installed: true, enabled: true },
      { id: 'opencode', name: 'OpenCode', installed: true, enabled: true },
    ];
    const work = (approval: Approval, providerId?: string) => setApproval(setProvider(goTo(pickStarter(openLibrary(initialHire('en')), card('creator-sponsorship-hunter')), 'work'), providerId), approval);

    it('warns under the approvals for Codex on Full access, naming it and what keeps the countdown, and blocks nothing', () => {
      setLocale('en');
      const out = draw(work('full', 'codex'), bridge(engines));
      expect(out).toContain('role="note"');
      expect(out).toContain('No countdown for \u2068Codex\u2069’s commands');
      expect(out).toContain('terminal commands and scripts without asking, so one could send, post, pay or delete');
      expect(out).toContain('Ask first asks you before every command, and Claude Code and OpenCode hold them with Undo');
      expect(out).toMatch(/data-variant="primary"[^>]*>Hire</);
      expect(out).not.toMatch(/data-variant="primary"[^>]*disabled/);
    });

    it('says nothing on Auto, or for Claude Code and OpenCode on Full access', () => {
      setLocale('en');
      expect(draw(work('auto', 'codex'), bridge(engines))).not.toContain('No countdown');
      expect(draw(work('full', 'claude-code'), bridge(engines))).not.toContain('No countdown');
      expect(draw(work('full', 'opencode'), bridge(engines))).not.toContain('No countdown');
    });

    it('offers the four permission choices as cards, the chosen one checked, each made its own mode', () => {
      setLocale('en');
      const out = draw(work('edits', 'codex'), bridge(engines));
      const radios = [...out.matchAll(/role="radio" aria-checked="(true|false)"[^>]*class="lb-perm"/g)].map((m) => m[1]);
      expect(radios).toEqual(['false', 'true', 'false', 'false']);
      for (const name of ['Ask first', 'Accept edits', 'Auto', 'Full access']) expect(out).toContain(`<span class="lb-perm-name">${name}</span>`);
      expect(out).toContain('Changes files freely. Asks before anything else.');
      expect(APPROVALS.map((a) => APPROVAL_MODE[a])).toEqual(['default', 'acceptEdits', 'auto', 'bypassPermissions']);
    });

    it('says the four in Arabic', async () => {
      setLocale('ar');
      await new Promise((r) => setTimeout(r, 50));
      const out = draw(work('ask', 'codex'), bridge(engines));
      for (const name of ['يستأذن أولا', 'قبول التعديلات', 'تلقائي', 'وصول كامل']) expect(out).toContain(`<span class="lb-perm-name">${name}</span>`);
      expect(out).toContain('يستأذنك قبل أن يغيّر الملفات أو يشغّل الأوامر.');
      setLocale('en');
    });

    it('starts on Settings’ permission for new bots, not on Auto', () => {
      setLocale('en');
      const checked = (out: string) => [...out.matchAll(/role="radio" aria-checked="(true|false)"[^>]*class="lb-perm"/g)].map((m) => m[1]);
      const opened = (defaultModeId: string | undefined, way: (s: HireState) => HireState) =>
        draw(goTo(way(startingHire('en', { ...bridge(engines), defaultModeId })), 'work'), bridge(engines));
      expect(checked(opened('acceptEdits', pickScratch))).toEqual(['false', 'true', 'false', 'false']);
      expect(checked(opened('default', (s) => pickStarter(openLibrary(s), card('creator-sponsorship-hunter'))))).toEqual(['true', 'false', 'false', 'false']);
      expect(checked(opened('bypassPermissions', pickScratch))).toEqual(['false', 'false', 'false', 'true']);
      // a computer from before Settings had the choice: Auto, as before
      expect(checked(opened(undefined, pickScratch))).toEqual(['false', 'false', 'true', 'false']);
    });

    it('warns about Settings’ default engine when none is picked', () => {
      setLocale('en');
      const b = { ...bridge(engines), defaultProviderId: 'codex' };
      expect(draw(work('full'), b)).toContain('No countdown for \u2068Codex\u2069’s commands');
      expect(draw(work('full'), { ...b, defaultProviderId: 'claude-code' })).not.toContain('No countdown');
    });

    it('says it in Arabic', async () => {
      setLocale('ar');
      await new Promise((r) => setTimeout(r, 50));
      const out = draw(work('full', 'codex'), bridge(engines));
      expect(out).toContain('أوامر \u2068Codex\u2069 لا تنتظر العدّ التنازلي');
      expect(out).toContain('يشغّل \u2068Codex\u2069 أوامر الطرفية والسكربتات دون أن يسأل');
      expect(out).toContain('ومع «يستأذن أولا» يُطلب إذنك قبل كل أمر');
      setLocale('en');
    });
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
    expect(out).toContain('up to 15 messages (3 for each agent)'); // five agents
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
