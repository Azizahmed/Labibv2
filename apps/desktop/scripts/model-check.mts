/**
 * LABIB: asks a model the short tasks of src/main/core/testing/modelCheck.ts and says which got worse. Run it by hand
 * before a new default model, or when one starts to act oddly. IT COSTS MONEY (tasks × times requests, each with an
 * agent's whole instructions): ask the owner first. Nothing about a person or this computer is sent.
 *   MODEL_CHECK_KEY=… pnpm -C apps/desktop model-check <model> [--times 3] [--url https://openrouter.ai/api/v1] [--before old.json] [--save new.json] --yes
 * Without --yes it says what it would do and stops. The key is read from the environment only and never shown.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { CASES, check, worse, type Report } from '../src/main/core/testing/modelCheck';

const { values: o, positionals: [model] } = parseArgs({
  allowPositionals: true,
  options: { times: { type: 'string', default: '3' }, url: { type: 'string', default: 'https://openrouter.ai/api/v1' }, before: { type: 'string' }, save: { type: 'string' }, yes: { type: 'boolean', default: false } },
});
const times = Number(o.times), key = process.env.MODEL_CHECK_KEY ?? '';
if (!model || !Number.isInteger(times) || times < 1 || times > 10) { console.error('usage: model-check <model> [--times 1-10] [--url …] [--before old.json] [--save new.json] --yes'); process.exit(1); }
console.log(`${CASES.length} tasks × ${times} = ${CASES.length * times} paid requests to ${model} at ${new URL(o.url).host}`);
if (!o.yes) { console.log('Nothing was sent. Add --yes to run it.'); process.exit(0); }
if (!key) { console.error('MODEL_CHECK_KEY is not set.'); process.exit(1); }

const before = o.before ? (JSON.parse(readFileSync(o.before, 'utf8')) as Report) : undefined;
const now = await check({ url: o.url, key, model }, { times });
const bad = worse(now, before);
for (const c of CASES) {
  const s = now.scores[c.id]!, was = before?.scores[c.id];
  console.log(`${bad.includes(c.id) ? 'WORSE' : '  ok '} ${c.id.padEnd(18)} ${s.passed}/${s.of}${was ? ` (before ${was.passed}/${was.of})` : ''}${s.wrong.length ? `  ${[...new Set(s.wrong)].join('; ')}` : ''}${bad.includes(c.id) ? `\n      ${c.why}` : ''}`);
}
if (o.save) writeFileSync(o.save, `${JSON.stringify(now, null, 2)}\n`);
process.exit(bad.length ? 2 : 0);
