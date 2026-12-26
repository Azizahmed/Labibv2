/**
 * A folder, chosen with the system's own folder picker (the owner's ask, 2026-11-30: "once the user presses a button,
 * he can pick it from the computer itself"): the chosen path on a line of its own, "Choose folder…" beside it, and
 * typing the path as the second way, behind "Type a path instead". Used by the bot wizard's Folder step and the
 * hire-a-team wizard's.
 *
 * `pick` is the window's picker (Electron's `dialog.showOpenDialog` with `openDirectory` and `createDirectory`). It is
 * absent when the computer on screen is another one (a Labib computer in the cloud): a picker on this machine would
 * hand back a path that doesn't exist there. That computer's own folders are listed instead (`browse`, FolderBrowser.tsx);
 * where it can't list them (an older Labib on it), the path is typed, and the field says why.
 */
import { useId, useState } from 'react';
import { t } from '@appubot/chat-core';
import { FolderBrowser, type BrowseFolder } from './FolderBrowser';
import { FolderIcon, splitPath } from './folderParts';
import { isFullPath } from './teamWizard';
import './ui.css';

export { splitPath } from './folderParts';
export type { BrowseFolder } from './FolderBrowser';

export interface FolderFieldProps {
  /** the path ('' while none is chosen, or for `emptyPath`) */
  value: string;
  onChange: (path: string) => void;
  /** the system's folder picker (a path, or null when cancelled); absent on another computer */
  pick?: () => Promise<string | null>;
  /** the folders of the computer on screen, listed in the field; used without `pick` */
  browse?: BrowseFolder;
  /** a folder was picked from the list (typing a path doesn't call it) */
  onPicked?: () => void;
  /** the list alone, open from the start (a card's button that opened it) */
  browsing?: boolean;
  /** what an empty value means, shown in its place (a bot's own folder) */
  emptyPath?: string;
  /** the field's name for assistive tech */
  label: string;
  /** a path that isn't full is shown as a problem once the person tried to go on, and while it is typed */
  checked?: boolean;
  /** the host says what is wrong itself (the hire-a-team wizard's footer) */
  quiet?: boolean;
}

export function FolderField({ value, onChange, pick, browse, browsing = false, onPicked, emptyPath, label, checked, quiet }: FolderFieldProps) {
  const id = useId();
  const [listing, setListing] = useState(browsing);
  // that computer couldn't list its folders
  const [blind, setBlind] = useState(false);
  const list = !pick && !blind ? browse : undefined;
  // with a picker or a list, typing is the second way and opens on demand; without either, it is the only way
  const [typing, setTyping] = useState(false);
  const [busy, setBusy] = useState(false);
  const typed = !(pick || list) || typing;
  const path = value.trim();
  const shown = path || emptyPath || '';
  const notFull = !!path && !isFullPath(path);
  const choose = async () => {
    if (list) { setListing((o) => !o); return; }
    if (!pick || busy) return;
    setBusy(true);
    try {
      const picked = await pick().catch(() => null);
      if (picked) onChange(picked);
    } finally { setBusy(false); }
  };
  return (
    <div className="lb-ff" role="group" aria-label={label}>
      {pick || (list && !browsing) ? (
        <div className="lb-ff-chosen">
          <FolderIcon />
          {shown ? (
            <PathText path={shown} />
          ) : <span className="lb-ff-path" data-empty="true">{t('labib.folder.none')}</span>}
          <button type="button" className="lb-btn" data-variant={list && listing ? undefined : 'primary'} disabled={busy} aria-expanded={list ? listing : undefined} onClick={() => void choose()}>
            {busy ? t('labib.folder.choosing') : t('labib.folder.choose')}
          </button>
        </div>
      ) : null}
      {list && listing ? (
        <FolderBrowser
          browse={list} start={path && isFullPath(path) ? path : undefined} onUnavailable={() => setBlind(true)}
          onPick={(picked) => { onChange(picked); setListing(false); onPicked?.(); }}
        />
      ) : null}
      {typed ? (
        <div className="lb-ff-typed">
          <label className="lb-label" htmlFor={id}>{t('labib.folder.typeLabel')}</label>
          <input
            id={id} className="lb-field lb-ff-input" dir="ltr" spellCheck={false} value={value} placeholder={emptyPath}
            autoFocus={typing} aria-invalid={notFull && checked ? true : undefined}
            onChange={(e) => onChange(e.target.value)}
          />
        </div>
      ) : (
        <button type="button" className="lb-link" onClick={() => setTyping(true)}>{t('labib.folder.type')}</button>
      )}
      {notFull && !quiet && (checked || typed) ? <p className="lb-error" role="alert">{t('labib.folder.notFull')}</p> : null}
      {!pick ? <p className="lb-ff-note">{t(list ? 'labib.folder.there' : 'labib.folder.remote')}</p> : null}
    </div>
  );
}

/** A path on one line, left to right in either language: a long one gives way from its start, never its folder's name. */
export function PathText({ path, className }: { path: string; className?: string }) {
  const { head, tail } = splitPath(path);
  return (
    <code className={`lb-ff-path ${className ?? ''}`} dir="ltr" title={path}>
      <span className="lb-ff-head">{head}</span><span className="lb-ff-tail">{tail}</span>
    </code>
  );
}
