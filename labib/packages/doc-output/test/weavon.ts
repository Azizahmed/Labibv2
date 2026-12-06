/**
 * The pinned Weavon release for the golden tests: the version and SHA-256 in labib/images/computer/Dockerfile (the one
 * place they are pinned), the binary found or fetched once into <repo>/builds/.cache/ (builds/ is never committed).
 *
 * Where it looks, in order:
 *   1. LABIB_WEAVON=/path/to/weavon (must report the pinned version, or the tests fail: it is a set-up mistake);
 *   2. the cache, builds/.cache/weavon-v<version>-<triple>/weavon;
 *   3. a download of the pinned release from GitHub into the cache, checked against the pinned SHA-256
 *      (LABIB_WEAVON_DOWNLOAD=0 turns it off).
 * When none of these gives a binary (no network, another OS), the golden tests are skipped with the reason; they never
 * fail for want of a network. A download whose hash does not match does fail: the pin and the release disagree.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { arch, platform } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..');
export const DOCKERFILE = join(REPO, 'labib', 'images', 'computer', 'Dockerfile');

export type Pin = { version: string; sha256: { amd64: string; arm64: string } };

/** the Weavon pin, as the Dockerfile states it */
export function readPin(dockerfile = readFileSync(DOCKERFILE, 'utf8')): Pin {
  const arg = (name: string) => {
    const v = new RegExp(`^ARG ${name}=(\\S+)$`, 'm').exec(dockerfile)?.[1];
    if (!v) throw new Error(`the Dockerfile has no ARG ${name}`);
    return v;
  };
  return { version: arg('WEAVON_VERSION'), sha256: { amd64: arg('WEAVON_SHA256_AMD64'), arm64: arg('WEAVON_SHA256_ARM64') } };
}

const TRIPLES: Record<string, { triple: string; key: keyof Pin['sha256'] }> = {
  x64: { triple: 'x86_64-unknown-linux-gnu', key: 'amd64' },
  arm64: { triple: 'aarch64-unknown-linux-gnu', key: 'arm64' },
};

export type Found = { bin: string; version: string } | { skip: string };

const versionOf = (bin: string) => execFileSync(bin, ['--version'], { encoding: 'utf8', timeout: 10_000 }).split('\n')[0] ?? '';

/** finds or fetches the pinned binary */
export async function findWeavon(pin = readPin()): Promise<Found> {
  const own = process.env.LABIB_WEAVON;
  if (own) {
    const line = versionOf(own);
    if (!line.includes(pin.version)) throw new Error(`LABIB_WEAVON=${own} is "${line}", but the Dockerfile pins Weavon ${pin.version}`);
    return { bin: own, version: line };
  }
  const t = platform() === 'linux' ? TRIPLES[arch()] : undefined;
  if (!t) return { skip: `the pinned Weavon release has no build for ${platform()} ${arch()}; set LABIB_WEAVON to run the golden tests` };
  const name = `weavon-v${pin.version}-${t.triple}`;
  const dir = join(REPO, 'builds', '.cache', name);
  const bin = join(dir, 'weavon');
  if (!existsSync(bin)) {
    if (process.env.LABIB_WEAVON_DOWNLOAD === '0') return { skip: `Weavon ${pin.version} is not in ${dir} and LABIB_WEAVON_DOWNLOAD=0` };
    const url = `https://github.com/weavon/weavon/releases/download/v${pin.version}/${name}.tar.gz`;
    let data: Buffer;
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(60_000) });
      if (!res.ok) return { skip: `could not download Weavon ${pin.version} (${url}: HTTP ${res.status})` };
      data = Buffer.from(await res.arrayBuffer());
    } catch (e) {
      return { skip: `could not download Weavon ${pin.version} (${url}: ${e instanceof Error ? e.message : String(e)})` };
    }
    const sum = createHash('sha256').update(data).digest('hex');
    if (sum !== pin.sha256[t.key]) throw new Error(`${url} has SHA-256 ${sum}, but the Dockerfile pins ${pin.sha256[t.key]}`);
    mkdirSync(dirname(dir), { recursive: true });
    const tmp = mkdtempSync(join(dirname(dir), '.weavon-'));
    try {
      writeFileSync(join(tmp, 'weavon.tar.gz'), data);
      execFileSync('tar', ['-xzf', join(tmp, 'weavon.tar.gz'), '-C', tmp], { timeout: 60_000 });
      chmodSync(join(tmp, name, 'weavon'), 0o755);
      rmSync(dir, { recursive: true, force: true });
      renameSync(join(tmp, name), dir);
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  }
  const line = versionOf(bin);
  if (!line.includes(pin.version)) throw new Error(`${bin} is "${line}", but the Dockerfile pins Weavon ${pin.version}`);
  return { bin, version: line };
}
