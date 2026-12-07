/**
 * Settings › Agent capabilities › Folders: the folders agents may open on this computer besides their own folder and
 * working folder (`Settings.fileAccess`, enforced by the core: labib/packages/file-access). Each folder is for every
 * agent or for one; nothing asks again. Under the list, how well this computer keeps agents to them
 * (`fileAccess.status`): everything they run (Linux with bubblewrap), or only Claude Code's, OpenCode's and Labib's own
 * tools, said plainly. The window gives the settings parts it draws with (`FoldersKit`) and how it reaches the
 * computer (`FoldersBridge`), as Shared pages does.
 */
import { useEffect, useState, type ComponentType, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import type { FileAccessStatus, FolderRule } from '@appubot/protocol';

export { FOLDERS_AR, FOLDERS_EN } from './strings';

/* eslint-disable @typescript-eslint/no-explicit-any */
export interface FoldersKit {
  SettingsGroup: ComponentType<{ title?: string; description?: ReactNode; bare?: boolean; anchor?: string; children: ReactNode }>;
  Button: ComponentType<any>;
  Select: ComponentType<any>;
  icons: { add: any; remove: any; folder: any; warn: any };
  Icon: ComponentType<any>;
  /** a settings card with dividers between its rows */
  card: string;
  row: string;
  rowTitle: string;
  rowDescription: string;
}
/* eslint-enable @typescript-eslint/no-explicit-any */

export interface FoldersBridge {
  /** saves the whole list; false when the computer refused (the window has said why) */
  save(next: FolderRule[]): Promise<boolean>;
  /** this computer's folder picker; absent while another computer is on screen */
  pick?: () => Promise<string | null>;
  status(): Promise<FileAccessStatus>;
}

export interface AgentName { id: string; name: string }

/** who a folder is for, in the person's language: every agent, or the agents named */
export function ruleFor(rule: FolderRule, agents: readonly AgentName[]): string {
  if (!rule.botIds?.length) return t('labib.folders.everyAgent');
  const names = rule.botIds.map((id) => agents.find((a) => a.id === id)?.name ?? id);
  return t('labib.folders.onlyAgent', { name: names.join(t('labib.folders.listJoin')) });
}

/**
 * `rules` with `path` allowed for `botId` (empty: every agent). A folder already there is widened rather than listed
 * twice; `already` when nothing changes.
 */
export function addFolder(rules: readonly FolderRule[], path: string, botId: string): { rules: FolderRule[]; already: boolean } {
  const at = rules.findIndex((r) => r.path === path);
  if (at < 0) return { rules: [...rules, botId ? { path, botIds: [botId] } : { path }], already: false };
  const was = rules[at]!;
  if (!was.botIds?.length || (botId && was.botIds.includes(botId))) return { rules: [...rules], already: true };
  const next: FolderRule = botId ? { path, botIds: [...was.botIds, botId] } : { path };
  return { rules: rules.map((r, i) => (i === at ? next : r)), already: false };
}

/** the line under the list: how well agents are kept to these folders here */
export function statusLine(s: FileAccessStatus | null): { text: string; warn: boolean } | null {
  if (!s) return null;
  if (s.level === 'sandboxed') return { text: t('labib.folders.sandboxed'), warn: false };
  if (s.level === 'cloud') return { text: t('labib.folders.cloud'), warn: false };
  return { text: s.why === 'missing' ? `${t('labib.folders.rulesOnly')} ${t('labib.folders.missing')}` : t('labib.folders.rulesOnly'), warn: true };
}

export function FoldersSettings({ kit, bridge, rules, agents }: { kit: FoldersKit; bridge: FoldersBridge; rules: readonly FolderRule[]; agents: readonly AgentName[] }) {
  const { SettingsGroup, Button, Select, Icon } = kit;
  const [status, setStatus] = useState<FileAccessStatus | null>(null);
  const [forBot, setForBot] = useState('');
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    bridge.status().then((s) => { if (live) setStatus(s); }, () => undefined);
    return () => { live = false; };
  }, [bridge]);

  const add = async (): Promise<void> => {
    if (!bridge.pick) return;
    const path = await bridge.pick();
    if (!path) return;
    const next = addFolder(rules, path, forBot);
    if (next.already) { setNote(t('labib.folders.already')); return; }
    setNote(null);
    await bridge.save(next.rules);
  };
  const remove = (i: number): void => { setNote(null); void bridge.save(rules.filter((_, j) => j !== i)); };
  const line = statusLine(status);

  return (
    <SettingsGroup title={t('labib.folders.title')} anchor="Folders agents may use" description={t('labib.folders.intro')} bare>
      <div className={kit.card} data-folders>
        {rules.length === 0 ? (
          <div className={kit.row}><p className={`${kit.rowDescription} text-start`}>{t('labib.folders.empty')}</p></div>
        ) : rules.map((r, i) => (
          <div key={`${r.path}-${i}`} className={kit.row} data-folder={r.path}>
            <div className="flex items-center gap-3">
              <Icon icon={kit.icons.folder} size={17} className="shrink-0 text-fg-2" />
              <div className="min-w-0 flex-1 space-y-0.5 text-start">
                <p className={`${kit.rowTitle} truncate`} title={r.path}><bdi dir="ltr">{r.path}</bdi></p>
                <p className={kit.rowDescription}><bdi>{ruleFor(r, agents)}</bdi></p>
              </div>
              <Button size="sm" variant="ghost" icon={kit.icons.remove} aria-label={t('labib.folders.removeLabel', { path: r.path })} onClick={() => remove(i)}>{t('labib.folders.remove')}</Button>
            </div>
          </div>
        ))}
        <div className={kit.row}>
          {bridge.pick ? (
            <div className="flex flex-wrap items-center gap-2">
              <label className="flex min-w-0 items-center gap-2">
                <span className={kit.rowDescription}>{t('labib.folders.for')}</span>
                <Select fit value={forBot} onChange={(e: { target: { value: string } }) => setForBot(e.target.value)} aria-label={t('labib.folders.for')}>
                  <option value="">{t('labib.folders.everyAgent')}</option>
                  {agents.map((a) => <option key={a.id} value={a.id}>{a.name}</option>)}
                </Select>
              </label>
              <Button size="sm" variant="outline" icon={kit.icons.add} onClick={() => void add()}>{t('labib.folders.add')}</Button>
            </div>
          ) : <p className={`${kit.rowDescription} text-start`}>{t('labib.folders.pickOnComputer')}</p>}
          {note ? <p className={`${kit.rowDescription} mt-2 text-start`} role="status">{note}</p> : null}
        </div>
      </div>
      <p className="px-[13px] text-[13px] leading-4 text-muted text-start">{t('labib.folders.restartNote')}</p>
      {line ? (
        <div className={`flex items-start gap-2 px-[13px] text-[13px] leading-5 text-start ${line.warn ? 'text-warning' : 'text-muted'}`} role={line.warn ? 'note' : undefined} data-folders-status={status?.level}>
          {line.warn ? <Icon icon={kit.icons.warn} size={15} className="mt-0.5 shrink-0" /> : null}
          <span>{line.text}</span>
        </div>
      ) : null}
    </SettingsGroup>
  );
}
