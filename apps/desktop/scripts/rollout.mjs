#!/usr/bin/env node
/**
 * LABIB: gives a new version to a part of the people first. The apps read `latest.yml`, `latest-mac.yml` and
 * `latest-linux.yml` of the newest release; with a `stagingPercentage` in them, electron-updater offers the update only
 * to that share of the computers (each keeps its own place, so a larger share later includes the first ones). 100 takes
 * the line out: everybody. 0 stops it: nobody else gets it; whoever has it already keeps it, so a bad version still
 * needs a newer one. The website's download buttons aren't held back by it.
 *
 * It only changes the files it is given: putting them on the release is a publish, and waits for the owner's yes.
 * Usage: node rollout.mjs <0-100> <latest.yml>...
 */
import { readFileSync, writeFileSync } from 'node:fs';

const [share, ...files] = process.argv.slice(2);
const percent = /^\d{1,3}$/.test(share ?? '') ? Number(share) : NaN;
if (!(percent >= 0 && percent <= 100) || !files.length) {
  console.error('usage: rollout.mjs <0-100> <latest.yml>...');
  process.exit(1);
}
// all are read before any is written: a wrong file leaves the others as they were
const read = files.map((f) => {
  const lines = readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trimEnd().split('\n');
  const version = lines.find((l) => l.startsWith('version: '))?.slice(9);
  if (!version || !lines.includes('files:')) throw new Error(`${f}: not an update file`);
  return { f, lines, version };
});
const odd = read.find((r) => r.version !== read[0].version);
if (odd) throw new Error(`${odd.f} is ${odd.version}, ${read[0].f} is ${read[0].version}`);
for (const { f, lines } of read) {
  const kept = lines.filter((l) => !l.startsWith('stagingPercentage:'));
  writeFileSync(f, `${[...kept, ...(percent === 100 ? [] : [`stagingPercentage: ${percent}`])].join('\n')}\n`);
}
console.log(`${read[0].version}: ${percent === 100 ? 'everybody' : percent === 0 ? 'nobody else' : `${percent}% of the computers`} (${files.length} file(s))`);
