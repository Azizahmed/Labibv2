#!/usr/bin/env node
/**
 * LABIB: write the owner's latest choice of OpenCode's free models (the admin panel, `GET /v1/free-models`) into the
 * built-in list the app falls back on (packages/protocol/src/freeModelsBuiltIn.ts), so each release carries it. Run it
 * by hand before pinning a release's commit, and commit the file if it changed. It sends nothing about this computer.
 * With no internet, no choice made yet or an answer it doesn't trust, it says so, changes nothing and still ends well:
 * a release never waits for it.
 *   node scripts/free-models.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FILE = fileURLToPath(new URL('../packages/protocol/src/freeModelsBuiltIn.ts', import.meta.url));
const FROM = 'https://run.labib.bot/v1/free-models';
/** always there, whatever the owner chose (OpenCode has offered it since 2025-10) */
const LAST = 'opencode/big-pickle';
/** as `freeModelChoice` (packages/protocol/src/freeModels.ts), whose test reads the list this writes */
const free = (id) => typeof id === 'string' && (id === LAST || /^opencode\/[a-z0-9][a-z0-9._-]{0,74}[a-z0-9]-free$/.test(id));

/** the file with this answer's models in its list; null when the answer names none, or anything that isn't free */
export function withChoice(source, answer) {
  const { first, second = null } = answer ?? {};
  if (!free(first) || (second !== null && !free(second))) return null;
  const ids = [...new Set([first, ...(second ? [second] : []), LAST])];
  const list = /(FREE_MODELS_PREFERRED: readonly string\[\] = \[\r?\n)[^\]]*(\];)/;
  if (!list.test(source)) throw new Error('the built-in list was not found in its file');
  return source.replace(list, (_, open, close) => `${open}${ids.map((id) => `  '${id}',\n`).join('')}${close}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  let answer;
  try {
    const res = await fetch(FROM, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(10_000) });
    if (!res.ok) throw new Error(`it answered ${res.status}`);
    answer = await res.json();
  } catch (e) {
    console.warn(`Couldn't read ${FROM} (${e.message}). The built-in list stays as it is.`);
  }
  if (answer) {
    const before = readFileSync(FILE, 'utf8');
    const after = withChoice(before, answer);
    if (after === null) console.warn(answer.first === null ? 'No choice was made in the admin panel yet. The built-in list stays as it is.' : 'The answer names something that is not a free model. The built-in list stays as it is.');
    else if (after === before) console.log(`The built-in list has the current choice already: ${answer.first}${answer.second ? `, ${answer.second}` : ''}`);
    else { writeFileSync(FILE, after); console.log(`Written: ${answer.first}${answer.second ? `, ${answer.second}` : ''}. Commit packages/protocol/src/freeModelsBuiltIn.ts with the release.`); }
  }
}
