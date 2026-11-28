import { afterEach, describe, expect, it, vi } from 'vitest';

type Report = NodeJS.ProcessReport & { excludeNetwork: boolean };
const report = process.report as Report;

describe('telling glibc from musl', () => {
  const was = report.excludeNetwork;
  afterEach(() => { report.excludeNetwork = was; vi.restoreAllMocks(); vi.resetModules(); });

  it('asks Node\'s report once, and without its network part (a reverse DNS lookup per open connection)', async () => {
    report.excludeNetwork = false;
    const seen: boolean[] = [];
    const real = process.report.getReport.bind(process.report);
    const spy = vi.spyOn(process.report, 'getReport').mockImplementation((e?: Error) => { seen.push(report.excludeNetwork); return real(e); });
    const { muslLinux, agentBuild } = await import('./nativeInstall');
    const first = muslLinux('linux');
    agentBuild('copilot', 'linux', 'x64');
    agentBuild('opencode', 'linux', 'x64');
    expect(muslLinux('linux')).toBe(first);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(seen).toEqual([true]);
    expect(muslLinux('darwin')).toBe(false);
  });
});
