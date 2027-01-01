import { describe, expect, it } from 'vitest';
import { renderIntroPrompt } from './bots';
import { actsInAccounts, bridgeTool, isOwnTool, isSetupTool, pickAllowOnce } from './policy';
import { BotSchema } from '@appubot/protocol';

describe('a new bot setting itself up', () => {
  it('may use only Labib’s own setup tools without an approval', () => {
    expect(bridgeTool('mcp__appubot__ask_user')).toBe('ask_user');
    expect(isSetupTool('ask_user')).toBe(true);
    expect(isSetupTool('Ask you')).toBe(false);
    for (const t of ['mcp__appubot__ask_user', 'mcp__appubot__remember', 'mcp__appubot__update_bot', 'appubot.save_skill']) expect(isSetupTool(t)).toBe(true);
    for (const t of ['mcp__appubot__computer_click', 'mcp__appubot__send_file', 'Bash', 'mcp__other__ask_user', 'Edit file']) expect(isSetupTool(t)).toBe(false);
    expect(pickAllowOnce([{ optionId: 'no', name: 'Reject', kind: 'reject_once' }, { optionId: 'yes', name: 'Allow', kind: 'allow_once' }])).toBe('yes');
  });

  it('sets itself up in a short chat: what it’s for, a follow-up, its name while it has none, and rules', () => {
    const bot = BotSchema.parse({ id: 'b', slug: 'new-bot', name: 'New Bot', providerId: 'claude-code', workspace: '/w', createdAt: 1, updatedAt: 1 });
    const p = renderIntroPrompt(bot);
    expect(p).toContain("What they'd like you for");
    expect(p).toContain('One follow-up that fits their answer');
    expect(p).toContain('What to call you');
    expect(p).toContain('always or never do');
    expect(p).toContain('Never more than 3 questions in all');
    expect(p).toContain('one at a time with the `ask_user` tool');
    expect(p).toContain('update_bot` with the name they picked, and your job (one short line), and your instructions');
  });

  // LABIB: the goal first (docs/LEARNING-PLAN.md, step 3)
  it('asks first for the result and how they will know, offers an interview, and keeps to a question or three', () => {
    const base = { id: 'b', slug: 'x', providerId: 'claude-code', workspace: '/w', createdAt: 1, updatedAt: 1 };
    const asked = (bot: object) => { const p = renderIntroPrompt(BotSchema.parse({ ...base, ...bot })); return { p, lines: p.split('\n').filter((l) => l.startsWith('- ')) }; };
    for (const bot of [{ name: 'New Bot' }, { name: 'Pip' }, { name: 'Ledger', job: 'Bookkeeping' }, { name: 'New Bot', job: 'Bookkeeping' }]) {
      const { p, lines } = asked(bot);
      expect(lines.length).toBeLessThanOrEqual('job' in bot ? 2 : 3);
      expect(lines[0]).toMatch(/result.*how (?:will you|they will) know it went well/);
      expect(p).toContain('ask you to interview them');
      expect(p).toMatch(/Never more than (?:one question|[23] questions) in all/);
      expect(p).toContain('If they give you a job instead of an answer, do the job.');
      expect(p).toContain('the result they want and how they will know it went well');
    }
    expect(asked({ name: 'New Bot' }).lines[0]).toContain('interview me');
  });

  it('asks a named bot nothing about its name, and fits a template’s job to the person', () => {
    const base = { id: 'b', slug: 'ada', providerId: 'claude-code', workspace: '/w', createdAt: 1, updatedAt: 1 };
    const named = renderIntroPrompt(BotSchema.parse({ ...base, name: 'Pip' }));
    expect(named).toContain("What they'd like you for");
    expect(named).not.toContain('What to call you');
    const template = renderIntroPrompt(BotSchema.parse({ ...base, name: 'Ledger', job: 'Bookkeeping', instructions: '- Ask first' }));
    expect(template).toContain('mentioning your job (Bookkeeping)');
    expect(template).toContain('fits your job (Bookkeeping) to them');
    expect(template).toContain('Never more than one question in all');
    expect(template).not.toContain("What they'd like you for");
    expect(template).not.toContain('What to call you');
    expect(template).toContain('keep the lines already there');
    expect(template).not.toContain('your job (one short line)');
  });
});

describe("OpenCode's names for Labib's tools", () => {
  it('reads "appubot_ask_user" as ask_user, one of its own tools', () => {
    expect(bridgeTool('appubot_ask_user')).toBe('ask_user');
    expect(isOwnTool('appubot_ask_user')).toBe(true);
    expect(isOwnTool('appubot_computer_click')).toBe(false);
    expect(actsInAccounts('appubot_apps_execute')).toBe(true);
  });
});

describe("Cursor's names for Labib's tools", () => {
  it('reads "appubot-ask_user: ask_user" as ask_user, one of its own tools', () => {
    expect(bridgeTool('appubot-ask_user: ask_user')).toBe('ask_user');
    expect(isOwnTool('appubot-ask_user: ask_user')).toBe(true);
    expect(bridgeTool('appubot-computer_click: computer_click')).toBe('computer_click');
    expect(isOwnTool('appubot-computer_click: computer_click')).toBe(false);
  });

  it('finds app tools and reads their inputs without asking, but running them acts in the user\'s accounts', () => {
    for (const t of ['mcp__appubot__apps_search', 'appubot-apps_tool_schemas: apps_tool_schemas']) expect(isOwnTool(t)).toBe(true);
    expect(isOwnTool('mcp__appubot__apps_execute')).toBe(false);
    expect(actsInAccounts('mcp__appubot__apps_execute')).toBe(true);
    expect(actsInAccounts('apps_execute')).toBe(true);
    expect(actsInAccounts('mcp__appubot__apps_search')).toBe(false);
  });

  it('takes the voice tools as its own (no approval to hear a file or send a voice message)', () => {
    for (const t of ['mcp__appubot__transcribe_audio', 'mcp__appubot__send_voice', 'appubot-send_voice: send_voice']) expect(isOwnTool(t)).toBe(true);
  });

  it('reads Claude "appubot: tool" titles without allowing spaces after other separators', () => {
    expect(bridgeTool('appubot: set_role')).toBe('set_role');
    expect(isOwnTool('appubot: set_role')).toBe(true);
    expect(actsInAccounts('appubot: apps_execute')).toBe(true);
    expect(bridgeTool('appubot_ set_role')).toBeUndefined();
    expect(bridgeTool('appubot- set_role')).toBeUndefined();
  });

  it('approves Labib UI cards, read-only web viewing, tasks, notes and reference search without prompting while keeping site actions gated', () => {
    for (const t of ['mcp__appubot__show_component', 'mcp__appubot__update_component', 'mcp__appubot__read_component', 'mcp__appubot__web_open', 'mcp__appubot__web_read', 'mcp__appubot__web_close', 'mcp__appubot__task_capture', 'mcp__appubot__note_list', 'mcp__appubot__file_search']) {
      expect(isOwnTool(t), t).toBe(true);
    }
    for (const t of ['mcp__appubot__web_click', 'mcp__appubot__web_type', 'mcp__appubot__web_call']) {
      expect(isOwnTool(t), t).toBe(false);
    }
  });
});
