// LABIB: the other tests answer for Cua with fakes, so a tool Cua removed still "works" there (cua-driver 0.86 dropped
// seven that Labib called). This one asks the installed driver itself which tools it has.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

interface Tool { name: string; inputSchema?: { properties?: Record<string, unknown> } }

const source = ['cuaBackend.ts', 'cuaLinux.ts', 'cuaMac.ts', 'cuaWindows.ts'].map((f) => readFileSync(join(import.meta.dirname, f), 'utf8')).join('\n');
const called = [...new Set([...source.matchAll(/\b(?:call|callTool|deliver)\('([a-z_]+)'/g)].map((m) => m[1]!))].sort();

describe('the tools Labib calls on cua-driver', () => {
  it('are all in the installed driver, with the arguments that replaced the removed tools', async () => {
    const { CuaDriver } = await import('@trycua/cua-driver');
    const driver = CuaDriver.create({ embedded: true });
    try {
      const listed = JSON.parse(await driver.listToolsJson()) as unknown;
      const tools = listed as Tool[] | { tools: Tool[] };
      const byName = new Map((Array.isArray(tools) ? tools : tools.tools).map((t) => [t.name, t]));
      expect(called.length).toBeGreaterThan(10);
      expect(called.filter((name) => !byName.has(name))).toEqual([]);
      const takes = (name: string): string[] => Object.keys(byName.get(name)?.inputSchema?.properties ?? {});
      expect(takes('get_desktop_state')).toContain('metadata_only');
      expect(takes('press_key')).toContain('modifiers');
      expect(takes('hover')).toContain('scope');
    } finally {
      await driver.shutdown().catch(() => undefined);
    }
  }, 30_000);
});
