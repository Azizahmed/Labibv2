/** A SKILL.md's frontmatter, read alike by the wizard (files.ts) and by uploaded skills (skillPackage.ts). No imports: the computer's core uses it too. */

/** A SKILL.md's frontmatter (name, description) and its text (the same reading as the computer's `parseSkillMd`). */
export function parseSkillMd(raw: string): { name?: string; description: string; body: string } {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(raw);
  if (!m) return { description: '', body: raw.replace(/^﻿/, '') };
  const fm: Record<string, string> = {};
  for (const line of m[1]!.split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+):\s*(.*)$/.exec(line);
    if (!kv) continue;
    let v = kv[2]!.trim();
    if (v.startsWith('"') && v.endsWith('"')) { try { v = JSON.parse(v) as string; } catch { v = v.slice(1, -1); } }
    else if (v.startsWith("'") && v.endsWith("'")) v = v.slice(1, -1).replace(/''/g, "'");
    fm[kv[1]!] = v;
  }
  return { ...(fm.name ? { name: fm.name } : {}), description: fm.description ?? '', body: m[2] ?? '' };
}
