/**
 * The English left on AppuBot's own screens in Arabic (release check 6cb8435, Found A–C): what the core and the agents
 * send in English said in Arabic (modes, efforts, a sign-in's plan, the working row's step, a failed turn, the clock),
 * and each screen's own words through `t()`. The screens' sources are read here, so a literal that comes back fails.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { TRANSLATIONS, addTranslations, setLocale, t, turnFailure } from '@appubot/chat-core';
import { FREE_MODELS_ACCOUNT, FREE_MODELS_NOTE } from '@appubot/protocol';
import { refusalText } from '@labib/outward';
import { installTranslations } from '../src/i18n';
import { jobWords } from '../src/chatWords';
import { ASSISTANT_NAME, OFFICE_MANAGER_NAMES, effortWords, failureWords, firstBotName, modeKindName, modeWords, planWords, setupBot, stepWords, workWords } from '../src/appWords';

beforeAll(async () => { installTranslations(); addTranslations(TRANSLATIONS); setLocale('ar'); await new Promise((r) => setTimeout(r, 50)); });
afterEach(() => { setLocale('ar'); });

const RENDERER = join(__dirname, '../../../../apps/desktop/src/renderer/src');
// LF always: a Windows checkout (core.autocrlf) has CRLF on disk, and the patterns below match \n
const read = (f: string): string => readFileSync(join(RENDERER, f), 'utf8').replace(/\r\n/g, '\n');
const arabic = (s: string): boolean => /[؀-ۿ]/.test(s);
/** without the marks that keep a name in its own reading order */
const plain = (s: string): string => s.replace(/[\u2068\u2069]/g, '');
const RUNTIME = readFileSync(join(__dirname, '../../../../packages/agent-runtime/src/providers.ts'), 'utf8');

describe('permission modes', () => {
  const CHOICES = ['default', 'acceptEdits', 'auto', 'bypassPermissions'] as const;

  it('name the four choices the same way on every engine, in Arabic and English', () => {
    // Codex's own ids for them, as the runtime sends them in English
    const codex = ['read-only', 'workspace-write', 'agent', 'agent-full-access'].map((id) => ({ id, name: id, description: 'engine words' }));
    expect(codex.map((m) => modeWords(m, 'ar').name)).toEqual(['يستأذن أولا', 'قبول التعديلات', 'تلقائي', 'وصول كامل']);
    expect(modeWords(codex[2]!, 'ar').description).toBe('يمضي في الخطوات الآمنة وحده، ويسألك عن الباقي.');
    // an engine's own mode that is none of the four keeps its words
    const plan = { id: 'plan', name: 'Plan', description: 'Plans first' };
    expect(modeWords(plan, 'ar')).toBe(plan);
    expect(modeKindName('bypassPermissions')).toBe('وصول كامل');
    setLocale('en');
    expect(codex.map((m) => modeWords(m).name)).toEqual(['Ask first', 'Accept edits', 'Auto', 'Full access']);
    expect(CHOICES.map((c) => t(`labib.app.mode.desc.${c}`))).toEqual([
      'Asks before changing files or running commands.',
      'Changes files freely. Asks before anything else.',
      'Goes ahead with safe actions on its own and asks you about the rest.',
      'Runs everything without asking.',
    ]);
    expect(modeKindName('auto')).toBe('Auto');
  });

  it('say what the choices do: no rules the person sets, no sandbox, in either language', () => {
    for (const lang of ['en', 'ar'] as const) {
      setLocale(lang);
      for (const c of CHOICES) expect(t(`labib.app.mode.desc.${c}`)).not.toMatch(/rules|sandbox|قواعد|عزل|صندوق/i);
    }
    setLocale('ar');
  });

  it('the runtime writes the same English words the window says', () => {
    setLocale('en');
    for (const c of CHOICES) {
      expect(RUNTIME).toContain(`'${t(`labib.app.mode.${c}`)}'`);
      expect(RUNTIME).toContain(`'${t(`labib.app.mode.desc.${c}`)}'`);
    }
    setLocale('ar');
  });

  it('the Settings line says when a new agent asks first', () => {
    expect(t('labib.app.settings.permissionsDesc')).toContain('يستأذنك');
    expect(read('features/settings/sections/General.tsx')).toContain("description={t('labib.app.settings.permissionsDesc')}");
  });

  it('the picker has no English of its own', () => {
    const src = read('features/providers/PermissionPicker.tsx');
    expect(src).not.toMatch(/'Bypass'|'Auto'|'Ask first'|'Accept edits'|"Agent's default"|'Loading…'|label = 'Permissions'/);
    expect(src).toContain('modeWords(m)');
  });
});

describe('what the agents send', () => {
  it('says efforts in Arabic, keeping one it doesn’t know', () => {
    expect(effortWords({ id: 'medium', name: 'Medium' }, 'ar')).toBe('متوسط');
    expect(effortWords({ id: 'xhigh', name: 'Extra high' }, 'ar')).toBe('مرتفع جدا');
    expect(effortWords({ id: 'turbo', name: 'Turbo' }, 'ar')).toBe('Turbo');
    expect(effortWords({ id: 'medium', name: 'Medium' }, 'en')).toBe('Medium');
  });

  it('says a sign-in’s plan line: the free agent’s and an API key’s', () => {
    expect(planWords(FREE_MODELS_NOTE, 'ar')).toBe('لا يلزم حساب');
    expect(planWords(FREE_MODELS_ACCOUNT, 'ar')).toBe('نماذج مجانية');
    expect(planWords('API key', 'ar')).toBe('مفتاح API');
    expect(planWords('Max', 'ar')).toBe('Max');
    expect(planWords(FREE_MODELS_NOTE, 'en')).toBe('No account needed');
    const login = readFileSync(join(__dirname, '../../../../packages/agent-runtime/src/login.ts'), 'utf8');
    for (const plan of new Set([...login.matchAll(/plan: '([^']+)'/g)].map((m) => m[1]!).filter((p) => !/GitHub|Amazon|Google/.test(p)))) {
      expect(arabic(planWords(plan, 'ar')!), plan).toBe(true);
    }
    expect(read('features/onboarding/AgentsStep.tsx')).toContain('planWords(p.auth?.plan)');
  });

  it('says the working row’s step, names kept whole, and never English', () => {
    expect(stepWords('Searching the web', 'ar')).toBe('يبحث في الويب');
    expect(stepWords('Reading report.md', 'ar')).toBe('يقرأ ⁨report.md⁩');
    expect(stepWords('Searching the web for “labib”', 'ar')).toBe('يبحث في الويب عن «⁨labib⁩»');
    expect(stepWords('Typing…', 'ar')).toBe('يكتب…');
    expect(stepWords('Working', 'ar')).toBe('يعمل');
    expect(stepWords('Sent Anna a message on Gmail', 'ar')).toBe('يعمل');
    expect(stepWords('Reading report.md', 'en')).toBe('Reading report.md');
    // every fixed step chat-core writes has its Arabic
    const steps = readFileSync(join(__dirname, '../../../../packages/chat-core/src/liveStep.ts'), 'utf8');
    for (const s of new Set([...steps.matchAll(/(?:return|:) '([A-Z][^'{$]+)'/g)].map((m) => m[1]!))) {
      const said = stepWords(s, 'ar');
      expect(arabic(said), s).toBe(true);
      if (s !== 'Working') expect(said, s).not.toBe('يعمل');
    }
  });

  it('says a face at work in one word, its own or another agent’s', () => {
    const doing = [{ turn: 'thinking' }, { turn: 'working' }, { turn: 'writing' }, { waiting: true }] as const;
    setLocale('ar');
    expect(doing.map((d) => workWords(d))).toEqual(['يفكّر', 'يعمل', 'يكتب', 'ينتظرك']);
    expect(doing.map((d) => plain(workWords(d, 'سارة')))).toEqual(['سارة يفكّر', 'سارة يعمل', 'سارة يكتب', 'سارة ينتظرك']);
    setLocale('en');
    expect(doing.map((d) => workWords(d))).toEqual(['Thinking', 'Working', 'Writing', 'Waiting for you']);
    expect(doing.map((d) => plain(workWords(d, 'Sara')))).toEqual(['Sara is thinking', 'Sara is working', 'Sara is writing', 'Sara is waiting for you']);
    setLocale('ar');
  });
});

describe('a turn that failed', () => {
  it('says each kind in Arabic, with the agent’s words under it', () => {
    for (const error of ['command not found: opencode', 'model not found', 'usage limit reached', 'prompt is too long', 'ECONNRESET', 'agent crashed', 'weird']) {
      const f = failureWords(turnFailure(error, { botName: 'Labib', agentName: 'OpenCode', asked: true }), { botName: 'Labib', agentName: 'OpenCode', asked: true }, 'ar');
      expect(arabic(f.title), error).toBe(true);
      expect(f.title, error).not.toMatch(/stopped|couldn|isn|reached|connection/);
      expect(f.agentsLabel === '' || arabic(f.agentsLabel), error).toBe(true);
    }
    const en = turnFailure('ECONNRESET', { botName: 'Labib' });
    expect(failureWords(en, { botName: 'Labib' }, 'en')).toBe(en);
  });

  it('says the network hold’s full pool in Arabic under the card', () => {
    const error = refusalText('netPoolFull', { n: 64 });
    const f = failureWords(turnFailure(error, { botName: 'لبيب' }), { botName: 'لبيب' }, 'ar');
    expect(f.title).toBe('تعذّر على ⁨لبيب⁩ أن ينهي عمله');
    expect(f.detail).toContain('بلغ كمبيوترك السحابي حدّه من جلسات الوكلاء');
    expect(f.detail).not.toMatch(/[A-Za-z]/);
  });

  it('the card draws through it', () => {
    const src = read('features/chat/FailureCard.tsx');
    expect(src).toContain('failureWords(turnFailure(');
    expect(src).not.toContain('>New thread<');
    expect(src).not.toContain('text-muted">Model<');
  });
});

describe('the first bot', () => {
  it('is «لبيب» on an Arabic first run, and stays Labib in English or once renamed', () => {
    expect(firstBotName([{ name: 'Labib' }], undefined, 'ar')).toBe('لبيب');
    expect(firstBotName([{ name: 'Labib' }], undefined, 'en')).toBeUndefined();
    expect(firstBotName([{ name: 'رائد' }], undefined, 'ar')).toBeUndefined();
    expect(firstBotName([{ name: 'Labib' }, { name: 'Ledger' }], undefined, 'ar')).toBeUndefined();
    const core = readFileSync(join(__dirname, '../../../../apps/desktop/src/main/core/services/bots.ts'), 'utf8');
    expect(core).toContain("DEFAULT_BOT = { name: 'Labib'");
  });

  // release check a3af6a0, Found A: setup makes the Office manager beside it, so «لبيب» never came
  it('does not count the Office manager setup makes beside it, and still leaves a bot the person named', () => {
    const manager = { id: 'mgr', name: 'مدير المكتب' };
    const first = { id: 'b1', name: 'Labib' };
    expect(firstBotName([manager, first], 'mgr', 'ar')).toBe('لبيب');
    expect(firstBotName([first, manager], 'mgr', 'ar')).toBe('لبيب');
    expect(setupBot([manager, first], 'mgr')).toBe(first);
    // before the window knows its id, the manager is known by its name
    expect(firstBotName([{ id: 'm', name: 'Office manager' }, first], undefined, 'ar')).toBe('لبيب');
    expect(setupBot([{ id: 'm', name: 'Office manager' }, first])).toBe(first);
    // the person named it, or made another: left as it is
    expect(firstBotName([manager, { id: 'b1', name: 'رائد' }], 'mgr', 'ar')).toBeUndefined();
    expect(firstBotName([manager, first, { id: 'b2', name: 'Ledger' }], 'mgr', 'ar')).toBeUndefined();
    expect(firstBotName([manager, first], 'mgr', 'en')).toBeUndefined();
    // the names it falls back on are the manager's own
    const office = readFileSync(join(__dirname, '../../office-mcp/src/manager.ts'), 'utf8');
    // LABIB: its names before it was Labib (item 49), which an install from before still has until it starts
    expect(office).toContain(`MANAGER_ROLE = { ar: '${OFFICE_MANAGER_NAMES[1]}', en: '${OFFICE_MANAGER_NAMES[0]}' }`);
    // setup renames and moves that bot, never bots[0] (which may be the manager)
    const step = read('features/onboarding/AgentsStep.tsx');
    expect(step.match(/const first = setupBot\(bots, system\?\.officeManagerId\);/g)?.length).toBe(2);
    expect(step.match(/firstBotName\(bots, system\?\.officeManagerId\)/g)?.length).toBe(2);
    expect(step).not.toContain('getState().bots[0]');
  });

  // item 49: beside Labib's own agent (the manager, named Labib) the core's first bot is the Assistant
  it('names the Assistant «المساعد» on an Arabic first run, beside Labib\'s own agent', () => {
    const labib = { id: 'mgr', name: 'Labib' };
    const assistant = { id: 'b1', name: 'Assistant' };
    expect(firstBotName([assistant, labib], 'mgr', 'ar')).toBe('المساعد');
    expect(setupBot([labib, assistant], 'mgr')).toBe(assistant);
    expect(firstBotName([assistant, labib], 'mgr', 'en')).toBeUndefined();
    expect(firstBotName([{ id: 'b1', name: 'المساعد' }, labib], 'mgr', 'ar')).toBeUndefined();
    // the name office-mcp gives it
    const office = readFileSync(join(__dirname, '../../office-mcp/src/manager.ts'), 'utf8');
    expect(office).toContain(`ASSISTANT_NAME = { ar: 'المساعد', en: '${ASSISTANT_NAME}' }`);
  });

  // release check 3a7306c, Found A: the core names it «المساعد» itself, so setup gave no name and never sent the job, and
  // Marketplace › Your agents read «المساعد — General assistant on this computer»
  it('says the Assistant\'s job in Arabic beside «المساعد», and in English in English', () => {
    expect(jobWords('General assistant on this computer', 'ar')).toBe('مساعد عام على هذا الجهاز');
    expect(jobWords('General assistant on this computer', 'en')).toBe('General assistant on this computer');
    expect(jobWords('يقرأ فواتيري', 'ar')).toBe('يقرأ فواتيري');
    // the core writes the same Arabic job when it names the bot «المساعد» (and on an install it already named so)
    const office = readFileSync(join(__dirname, '../../office-mcp/src/manager.ts'), 'utf8');
    expect(office).toContain(`ASSISTANT_JOB_AR = '${jobWords('General assistant on this computer', 'ar')}'`);
    // setup sends the job even when the name needs no change
    const step = read('features/onboarding/AgentsStep.tsx');
    expect(step).not.toContain('name ? firstBotJob(');
    expect(step.match(/const job = first \? firstBotJob\(first\.job\)/g)?.length).toBe(2);
    // Your agents shows a stored English default in the window's language
    const market = read('features/apps/MarketAgents.tsx');
    expect(market).toContain('line={jobWords(bot.job');
    expect(market).not.toContain('line={bot.job');
  });
});

describe('the screens’ own words', () => {
  it('the side panel’s tabs and Details rows', () => {
    const panel = read('components/layout/RightPanel.tsx');
    expect(panel).toContain("items={said(ADVANCED)");
    expect(panel).toMatch(/const tops = said\(/);
    for (const k of ['threads', 'computer', 'advanced', 'details', 'skills', 'memory', 'routines', 'files']) expect(panel).toContain(`'labib.app.panel.${k}'`);
    expect(t('labib.app.panel.threads')).toBe('المحادثات');
    const bot = read('features/bots/BotPanel.tsx');
    expect(bot).not.toMatch(/label="(Model|Permissions|Computer use|Chief|Context|Logins|Mac access)"/);
    expect(bot).not.toMatch(/>(Apps|Instructions)</);
    expect(bot).not.toContain("'None yet'");
    expect(t('labib.app.bot.chief')).toBe('القائد');
  });

  it('the question card, the working row and the waiting line', () => {
    const q = read('features/chat/QuestionCard.tsx');
    expect(q).not.toMatch(/asks`|asked`|"Type your own answer"|>This question ended/);
    expect(t('labib.app.q.asks', { bot: 'لبيب' })).toBe('يسأل لبيب');
    const turn = read('features/chat/AgentTurn.tsx');
    expect(turn).not.toMatch(/is waiting for you`|is working`|\n\s*Working for </);
    expect(turn).toContain('workWords(activity, other)');
    expect(read('features/chat/WorkTrail.tsx')).not.toContain("'Waiting for you'");
    expect(read('features/chat/ThreadView.tsx')).not.toContain('Waiting for you in <span');
    expect(read('features/groups/GroupView.tsx')).not.toContain('is working ·');
    expect(read('lib/events.ts')).not.toContain("title: 'Question for you'");
  });

  it('the model picker and the computer menu', () => {
    const picker = read('features/providers/ModelPicker.tsx');
    expect(picker).not.toMatch(/(name: |withDefault \? )"Agent's default"|'Favourites'|"Search models…"|'Set by the model'|>Effort<|'\$1% left'|`\$\{curLimits\.left\}% left`/);
    // the efforts by their word, made again when the language changes (#83: features/providers/effortNames.ts)
    expect(picker).toContain('useEffortNames(');
    expect(read('features/providers/effortNames.ts')).toMatch(/effortWords\(e\)[^\n]*\[efforts, words\]/);
    const menu = read('features/cloud/ComputerMenu.tsx');
    expect(menu).not.toMatch(/ADD_COMPUTER_LABEL|`Computer: |`Settings for: /);
    expect(t('labib.app.computer.add')).toBe('إضافة كمبيوتر سحابي');
  });

  it('setup’s Claude Code name keeps its width beside the badge', () => {
    expect(read('features/onboarding/AgentsStep.tsx')).toContain('<span dir="auto" className="max-w-full shrink-0 truncate text-copy font-medium text-fg">{p.name}</span>');
  });

  it('Usage’s figures read left to right with their units', () => {
    expect(read('components/rare/AnimatedCounter.tsx')).toMatch(/<AnimatedCounter\n(\s*\/\/[^\n]*\n)*\s*dir="ltr"/);
  });
});

describe('the agent runtime’s key labels', () => {
  it('every key a login asks for has its Arabic label, and English keeps the runtime’s', async () => {
    const { authVarLabel } = await import('../src/onboarding/agentLogin');
    const runtime = ['process.ts', 'providers.ts'].map((f) => readFileSync(join(__dirname, '../../../../packages/agent-runtime/src', f), 'utf8')).join('\n');
    const vars = [...runtime.matchAll(/\{ name: '([A-Z_]+)', label: '([^']+)'/g)].map((m) => ({ name: m[1]!, label: m[2]! }));
    expect(vars.map((v) => v.name)).toEqual(expect.arrayContaining(['GOOGLE_API_KEY', 'GEMINI_API_KEY', 'GOOGLE_CLOUD_PROJECT', 'GOOGLE_CLOUD_LOCATION', 'ANTHROPIC_API_KEY']));
    for (const v of vars) {
      expect(arabic(authVarLabel(v, 'ar')!), v.name).toBe(true);
      expect(authVarLabel(v, 'en'), v.name).toBe(v.label);
    }
    expect(authVarLabel({ name: 'GOOGLE_API_KEY', label: 'API key' }, 'ar')).toBe('مفتاح API');
  });
});
