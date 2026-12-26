/**
 * The folders of the computer on screen, opened one inside another, for choosing one of them. For a computer that isn't
 * the one in front of the person (a Labib computer in the cloud), where the system's own folder window can't look.
 */
import { useEffect, useRef, useState } from 'react';
import { t } from '@appubot/chat-core';
import type { MethodResult } from '@appubot/protocol';
import { FolderIcon, splitPath } from './folderParts';

/** One folder of that computer with the folders in it (`folders.browse`); no path: where it starts. */
export type BrowseFolder = (path?: string) => Promise<MethodResult<'folders.browse'>>;

export function FolderBrowser({ browse, start, onPick, onUnavailable }: {
  browse: BrowseFolder;
  /** the folder to open on; one that isn't there opens the start */
  start?: string;
  onPick: (path: string) => void;
  /** that computer can't list its folders (an older Labib on it) */
  onUnavailable: () => void;
}) {
  const [at, setAt] = useState<MethodResult<'folders.browse'> | null>(null);
  const [busy, setBusy] = useState(true);
  const [failed, setFailed] = useState(false);
  const turn = useRef(0);
  const open = async (path?: string, orStart = false) => {
    const mine = ++turn.current;
    setBusy(true);
    setFailed(false);
    let next = await browse(path).catch(() => null);
    if (!next && orStart && path) next = await browse().catch(() => null);
    if (mine !== turn.current) return;
    setBusy(false);
    if (next) setAt(next);
    else if (orStart) onUnavailable();
    else setFailed(true);
  };
  useEffect(() => {
    void open(start || undefined, true);
    return () => { turn.current++; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const name = at ? splitPath(at.path).tail || at.path : '';
  return (
    <div className="lb-fb" aria-busy={busy}>
      <div className="lb-fb-top">
        <button type="button" className="lb-fb-up" disabled={busy || !at?.parent} aria-label={t('labib.folder.up')} title={t('labib.folder.up')} onClick={() => void open(at?.parent)}>
          <svg width="14" height="14" viewBox="0 0 16 16" aria-hidden><path d="M8 13V3M4 7l4-4 4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
        <strong title={at?.path}><bdi>{at && !at.parent ? t('labib.folder.home') : name}</bdi></strong>
      </div>
      <div className="lb-fb-list">
        {at?.folders.map((f) => (
          <button key={f.path} type="button" className="lb-fb-row" disabled={busy} title={f.path} onClick={() => void open(f.path)}>
            <FolderIcon /><bdi>{f.name}</bdi>
          </button>
        ))}
        {!at ? <p>{t('labib.folder.loading')}</p> : at.folders.length === 0 ? <p>{t('labib.folder.empty')}</p> : at.more ? <p>{t('labib.folder.more')}</p> : null}
      </div>
      {failed ? <p className="lb-error" role="alert">{t('labib.folder.failed')}</p> : null}
      <button type="button" className="lb-btn" data-variant="primary" disabled={busy || !at} onClick={() => { if (at) onPick(at.path); }}>{t('labib.folder.this')}</button>
    </div>
  );
}
