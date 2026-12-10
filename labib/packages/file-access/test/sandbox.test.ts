import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { ENGINE_HOME_ENTRIES, REFUSAL, claudeFileSettings, confineLaunch, engineDirs, folderPolicy, lockedFolders, programPaths, openCodeExternalDirectory, programRoot, sandboxArgs, sandboxStatus, sessionFolders, withOpenCodeFolders, type FolderPolicy } from '../src/index';

const root = mkdtempSync(join(tmpdir(), 'labib-sb-'));
const home = join(root, 'person');
const bot = join(home, 'Labib', 'helper');
const downloads = join(home, 'Downloads');
const projects = join(home, 'Projects');
for (const d of [bot, join(home, 'Labib', 'writer'), downloads, projects, join(home, '.codex')]) mkdirSync(d, { recursive: true });
writeFileSync(join(downloads, 'bank.pdf'), 'secret');
writeFileSync(join(projects, 'plan.md'), 'the plan');
writeFileSync(join(home, '.codex', 'config.toml'), 'model = "x"');
afterAll(() => rmSync(root, { recursive: true, force: true }));

const policy: FolderPolicy = { hidden: [home], folders: [bot, projects], tools: [join(home, '.codex')], readOnly: [] };

describe('the sandbox an agent runs in', () => {
  it('locks every folder beside the way to a kept one', () => {
    const locked = lockedFolders([home], [bot, projects, join(home, '.codex')]);
    expect(locked).toContain(downloads);
    expect(locked).toContain(join(home, 'Labib', 'writer'));
    expect(locked).not.toContain(bot);
    expect(locked).not.toContain(projects);
  });

  it('builds bubblewrap arguments that hide the private place and mount the kept folders', () => {
    const args = sandboxArgs(policy, bot);
    expect(args.slice(0, 3)).toEqual(['--dev-bind', '/', '/']);
    expect(args).toEqual(expect.arrayContaining(['--tmpfs', home]));
    const lock = args.indexOf(downloads);
    expect(args.slice(lock - 3, lock)).toEqual(['--perms', '0000', '--dir']);
    expect(args.join(' ')).toContain(`--bind-try ${bot} ${bot}`);
    expect(args.slice(-3)).toEqual(['--chdir', bot, '--']);
  });

  it('keeps a whole npm package or pnpm store a program runs from', () => {
    expect(programRoot('/r/node_modules/.pnpm/a@1/node_modules/a/dist/index.js')).toBe('/r/node_modules');
    expect(programRoot('/h/.bun/install/global/node_modules/@anthropic-ai/claude-code/cli.js')).toBe('/h/.bun/install/global/node_modules/@anthropic-ai/claude-code');
    expect(programRoot('/h/.local/share/claude/versions/2.1.0')).toBe('/h/.local/share/claude');
    expect(programRoot('/opt/tool/bin/tool')).toBe('/opt/tool/bin');
  });

  it('never opens a private place or a folder right in one for a program, even one on the PATH', () => {
    mkdirSync(join(home, 'bin'), { recursive: true });
    mkdirSync(join(home, '.tool', 'bin'), { recursive: true });
    const kept = programPaths([root], [], [home, join(home, 'bin'), join(home, '.tool', 'bin')].join(':'));
    expect(kept).not.toContain(home);
    expect(kept).not.toContain(root);
    expect(kept).toContain(join(home, '.tool', 'bin'));
  });

  it('leaves the program as it is where there is no sandbox', () => {
    expect(confineLaunch(policy, { command: 'ls', args: ['-la'] }, bot, { ok: false, why: 'platform' })).toEqual({ command: 'ls', args: ['-la'] });
  });

  const real = sandboxStatus();
  it.runIf(real.ok)('refuses a shell command reading outside the allowed folders, and runs one inside them (real bubblewrap)', () => {
    const run = (script: string) => {
      const l = sessionFolders(policy, 'codex', bot, real).wrap({ command: '/bin/sh', args: ['-c', script] }, bot);
      return spawnSync(l.command, l.args, { encoding: 'utf8' });
    };
    const refused = run(`ls ${downloads}`);
    expect(refused.status).not.toBe(0);
    expect(refused.stderr).toMatch(/Permission denied/);
    expect(run(`cat ${join(downloads, 'bank.pdf')}`).status).not.toBe(0);
    expect(run(`ls ${join(home, 'Labib', 'writer')}`).status).not.toBe(0);

    const allowed = run(`cat ${join(projects, 'plan.md')} && pwd && echo hi > ${join(bot, 'made.txt')} && cat ${join(home, '.codex', 'config.toml')}`);
    expect(allowed.stderr).toBe('');
    expect(allowed.stdout).toContain('the plan');
    expect(allowed.stdout).toContain(bot);
    expect(allowed.status).toBe(0);
  });

  it('gives Claude Code deny rules for the locked folders and the allowed ones as extra folders', () => {
    const s = claudeFileSettings(policy, bot);
    expect(s.deny).toContain(`Read(/${downloads}/**)`);
    expect(s.deny).toContain(`Edit(/${downloads}/**)`);
    expect(s.deny.some((r) => r.includes(projects))).toBe(false);
    expect(s.additionalDirectories).toEqual([projects]);
    expect(sessionFolders(policy, 'claude-code', bot, { ok: false, why: 'platform' }).claude?.deny).toEqual(s.deny);
  });

  it('gives OpenCode its external folders denied but the allowed ones, keeping the config Labib gives it', () => {
    const rules = openCodeExternalDirectory(policy);
    expect(Object.keys(rules)[0]).toBe('*');
    expect(rules['*']).toBe('deny');
    expect(rules[`${projects}/**`]).toBe('allow');
    const merged = JSON.parse(withOpenCodeFolders(JSON.stringify({ permission: { execute: 'deny', bash: { '*': 'allow' } } }), policy));
    expect(merged.permission.execute).toBe('deny');
    expect(merged.permission.bash).toEqual({ '*': 'allow' });
    expect(merged.permission.external_directory[`${bot}/**`]).toBe('allow');
    const env = sessionFolders(policy, 'opencode', bot, { ok: false, why: 'platform' }).env({ OPENCODE_CONFIG_CONTENT: '{}' });
    expect(JSON.parse(env.OPENCODE_CONFIG_CONTENT!).permission.external_directory['*']).toBe('deny');
    expect(sessionFolders(policy, 'codex', bot).env({ A: '1' })).toEqual({ A: '1' });
  });

  it('says the refusal in both languages', () => {
    expect(REFUSAL.en).toBe('I can’t open that folder. You can allow it in Settings.');
    expect(REFUSAL.ar).toBe('لا أستطيع فتح هذا المجلد. يمكنك السماح به من الإعدادات.');
  });

  it('includes existing engine subdirs under custom XDG_CACHE_HOME and XDG_CONFIG_HOME inside homes', () => {
    const customCache = join(home, '.custom-cache');
    const customConfig = join(home, '.custom-config');
    const outsideCache = join(root, 'outside-cache');
    for (const d of [
      join(home, '.cache', 'opencode'),
      join(customCache, 'opencode'),
      join(customCache, 'uv'),
      join(customCache, 'private-other'),
      join(customConfig, 'opencode'),
      join(customConfig, 'git'),
      join(outsideCache, 'opencode'),
    ]) mkdirSync(d, { recursive: true });

    const dirs = engineDirs([home], ENGINE_HOME_ENTRIES, {
      XDG_CACHE_HOME: customCache,
      HOST_XDG_CACHE_HOME: join(home, '.cache'),
      XDG_CONFIG_HOME: customConfig,
      XDG_DATA_HOME: outsideCache,
    });
    expect(dirs).toContain(join(home, '.cache', 'opencode'));
    expect(dirs).toContain(join(customCache, 'opencode'));
    expect(dirs).toContain(join(customCache, 'uv'));
    expect(dirs).toContain(join(customConfig, 'opencode'));
    expect(dirs).toContain(join(customConfig, 'git'));
    // non-engine folders inside custom XDG stay excluded, and paths outside homes are ignored
    expect(dirs).not.toContain(join(customCache, 'private-other'));
    expect(dirs).not.toContain(join(outsideCache, 'opencode'));

    const customPolicy = folderPolicy({
      own: [bot],
      botId: 'bot-1',
      homes: [home],
      env: { XDG_CACHE_HOME: customCache, XDG_CONFIG_HOME: customConfig },
    });
    const args = sandboxArgs(customPolicy, bot).join(' ');
    expect(args).toContain(`--bind-try ${join(customCache, 'opencode')} ${join(customCache, 'opencode')}`);
    expect(args).toContain(`--bind-try ${join(customConfig, 'opencode')} ${join(customConfig, 'opencode')}`);
    expect(args).not.toContain(`--bind-try ${join(customCache, 'private-other')}`);
  });
});
