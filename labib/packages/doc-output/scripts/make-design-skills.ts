/**
 * Writes src/designSkillsText.ts from the design skills' SKILL.md files (skills/<name>/SKILL.md), so the desktop app,
 * the cloud computer's esbuild bundle and tsx all carry the same text without a loader for Markdown:
 *   pnpm --filter @labib/doc-output design-skills
 * Commit what it writes; test/designSkills.test.ts fails while the committed file differs from the generator's output.
 */
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { designSkillsSource } from './designSkillsSource';

const file = join(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'designSkillsText.ts');
writeFileSync(file, designSkillsSource());
console.log(`wrote ${file}`);
