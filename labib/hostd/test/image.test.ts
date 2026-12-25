import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { BASH, shPath } from './sh';

/**
 * The computer image hostd runs (labib/images/computer): what it promises the host about the browser's sandbox, its
 * foreground process and its build context. The image itself is built and run only with LABIB_HOSTD_DOCKER=1.
 */
const IMAGE = join(__dirname, '../../images/computer');
const read = (f: string) => readFileSync(join(IMAGE, f), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'labib-image-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** /etc/chromium.d/labib as setup.sh writes it, with the fallback's marker file at `marker` */
function chromiumFlags(marker: string, withMarker: boolean): string {
  const setup = read('setup.sh');
  const m = /cat > \/etc\/chromium\.d\/labib <<'CONF'\n([\s\S]*?)\nCONF/.exec(setup);
  expect(m).not.toBeNull();
  const file = join(dir, 'chromium.d');
  writeFileSync(file, m![1]!.replaceAll('/run/labib/chromium-no-sandbox', shPath(marker)));
  if (withMarker) writeFileSync(marker, ''); else rmSync(marker, { force: true });
  return execFileSync(BASH, ['-c', `unset CHROMIUM_FLAGS; . "${shPath(file)}"; printf %s "$CHROMIUM_FLAGS"`], { encoding: 'utf8' });
}

describe('the computer image', () => {
  it('runs Chromium with its sandbox; --no-sandbox only with the documented fallback', () => {
    const marker = join(dir, 'chromium-no-sandbox');
    const on = chromiumFlags(marker, false);
    expect(on).not.toContain('--no-sandbox');
    expect(on).toContain('--disable-dev-shm-usage');
    expect(chromiumFlags(marker, true)).toContain('--no-sandbox');
  });

  it('leaves the fallback marker only when the host asks for it (LABIB_CHROMIUM_NO_SANDBOX=1)', () => {
    const script = read('labib-computer');
    expect(script).toMatch(/if \[ "\$\{LABIB_CHROMIUM_NO_SANDBOX:-0\}" = 1 \]; then touch "\$RUN\/chromium-no-sandbox"; else rm -f "\$RUN\/chromium-no-sandbox"; fi/);
  });

  it('keeps no root process in the foreground: the logs are followed as labib-core with no capabilities', () => {
    expect(read('Dockerfile')).toMatch(/CMD \["bash", "-c", "labib-computer start && exec labib-computer follow"\]/);
    const follow = /follow\(\) \{\n\s*exec (setpriv [^\n]*)\n/.exec(read('labib-computer'))?.[1] ?? '';
    for (const flag of ['--reuid=labib-core', '--inh-caps=-all', '--ambient-caps=-all', '--bounding-set=-all', '--no-new-privs']) expect(follow).toContain(flag);
  });

  it('tells the core to stop, and waits for it, when the computer is stopped', async () => {
    const program = /\nFOLLOW='([\s\S]*?)'\n\n/.exec(read('labib-computer'))![1]!.replaceAll(`'"'"'`, "'");
    const at = mkdtempSync(join(tmpdir(), 'labib-follow-'));
    writeFileSync(join(at, 'a.log'), 'a line\n');
    // a core that takes a moment to put its things away, and what follows the logs beside it
    writeFileSync(join(at, 'core.sh'), 'trap "sleep 0.5; echo saved > \\"$1/saved\\"; exit" TERM; echo $$ > "$1/core.pid"; while :; do sleep 0.1; done\n');
    writeFileSync(join(at, 'follow.sh'), program);
    const d = shPath(at);
    execFileSync(BASH, ['-c', `bash "${d}/core.sh" "${d}" & while [ ! -s "${d}/core.pid" ]; do sleep 0.05; done; bash "${d}/follow.sh" "${d}" "${d}/core.pid" > "${d}/out" 2>&1 & f=$!; sleep 0.7; kill -TERM $f; wait $f`], { timeout: 15_000 });
    expect(readFileSync(join(at, 'saved'), 'utf8')).toBe('saved\n');
    expect(readFileSync(join(at, 'out'), 'utf8')).toContain('a line');
    rmSync(at, { recursive: true, force: true });
  }, 20_000);

  it('never copies a .env into the image', () => {
    const ignore = read('Dockerfile.dockerignore').split('\n');
    expect(ignore).toContain('**/.env');
    expect(ignore).toContain('**/.env.*');
  });
});
