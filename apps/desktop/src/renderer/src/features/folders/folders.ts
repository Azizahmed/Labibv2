/**
 * The sidebar's folders (chat-core `rosterFolders.ts`): filing a bot or group in one, and making, renaming and
 * removing them. Stored in `Settings.rosterFolders` and `Bot.rosterFolder` / `Group.rosterFolder` (kept separate
 * from Labib's working-directory `folder`).
 */
import type { Bot, Group } from '@appubot/protocol';
import { cleanFolderName, keptFolders, sameFolder } from '@appubot/chat-core';
import { updateBot } from '../../lib/actions';
import { updateSettings } from '../../lib/choices';
import { getState } from '../../lib/store';
import { t } from '../../lib/i18n';
import { updateGroup } from '../groups/groups';

export type FiledRow = { key: string; here: boolean } & ({ bot: Bot } | { group: Group });

export const keptHere = (): string[] => keptFolders(getState().settings?.rosterFolders);

async function keep(names: readonly string[]): Promise<void> {
  const now = keptHere();
  if (now.length === names.length && now.every((n, i) => n === names[i])) return;
  await updateSettings({ rosterFolders: [...names] });
}

async function fileRow(row: FiledRow, folder: string): Promise<void> {
  const name = 'bot' in row ? row.bot.name : row.group.name;
  if ('bot' in row) await updateBot(row.bot, { rosterFolder: folder }, { errorTitle: t('folders.error.move', { name }) });
  else await updateGroup(row.group.id, { rosterFolder: folder });
}

export async function moveToFolder(row: FiledRow, folder: string): Promise<void> {
  const name = cleanFolderName(folder);
  const kept = keptHere();
  if (name && !kept.some((n) => sameFolder(n, name))) await keep([...kept, name]);
  await fileRow(row, name);
}

export async function newFolder(name: string, row?: FiledRow): Promise<boolean> {
  const clean = cleanFolderName(name);
  if (!clean) return true;
  if (row) { await moveToFolder(row, clean); return true; }
  const kept = keptHere();
  if (kept.some((n) => sameFolder(n, clean))) return false;
  await keep([...kept, clean]);
  return true;
}

export async function renameFolder(from: string, to: string, rows: readonly FiledRow[]): Promise<void> {
  const clean = cleanFolderName(to);
  if (!clean || clean === from) return;
  const kept = keptHere();
  const at = kept.findIndex((n) => sameFolder(n, from));
  await keep(at < 0 ? [...kept, clean] : kept.map((n, i) => (i === at ? clean : n)).filter((n, i) => i === at || !sameFolder(n, clean)));
  await Promise.all(rows.filter((r) => inFolder(r, from)).map((r) => fileRow(r, clean)));
}

export async function removeFolder(name: string, rows: readonly FiledRow[]): Promise<void> {
  await Promise.all(rows.filter((r) => inFolder(r, name)).map((r) => fileRow(r, '')));
  await keep(keptHere().filter((n) => !sameFolder(n, name)));
}

export async function orderFolders(names: readonly string[]): Promise<void> {
  await keep(keptFolders(names));
}

export function inFolder(row: FiledRow, name: string): boolean {
  const f = 'bot' in row ? row.bot.rosterFolder : row.group.rosterFolder;
  return !!f && sameFolder(cleanFolderName(f), name);
}

const FOLDED_KEY = 'appubot.foldedFolders';

export function readFoldedFolders(): Set<string> {
  try {
    const raw = JSON.parse(localStorage.getItem(FOLDED_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(raw) ? raw.filter((x): x is string => typeof x === 'string') : []);
  } catch { return new Set(); }
}

export function writeFoldedFolders(set: ReadonlySet<string>): void {
  try { localStorage.setItem(FOLDED_KEY, JSON.stringify([...set])); } catch { /* ignore */ }
}
