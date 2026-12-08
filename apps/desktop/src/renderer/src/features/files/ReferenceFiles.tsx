// LABIB: an agent's reference files (labib/packages/knowledge), the Files tab's first section for the agent on screen:
// the documents it searches when it answers (its file_search, file_outline and file_read_section tools). Add files puts
// files there; a pin keeps one at the top of the list the agent is given with each new chat. Each row says whether the
// agent can search the file: Searchable, Indexing…, Image-only, Too large, Not searchable. No words from inside a file
// are shown or listed anywhere: only its name, kind and size.
import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { KnowledgeFile, KnowledgeStatus } from '@appubot/protocol';
import { bytes, fileKindLabel } from '@appubot/chat-core';
import { BookOpen, File, FileText, Pin, Plus, Trash2 } from '../../components/ui/icons';
import { Button, Icon, Spinner, Tooltip, cn } from '../../components/ui';
import { ROW_HOVER } from '../../components/layout/PanelChrome';
import { call } from '../../lib/actions';
import { upload } from '../../lib/gateway';
import { pushToast } from '../../lib/store';
import { t } from '../../lib/i18n';
import { iso } from '@labib/ui/appWords';
import { fileKindWords } from './fileWords';

/* ---------- the list, read again on `knowledge.changed` (lib/events.ts) ---------- */

const listeners = new Set<() => void>();
let version = 0;
/** an agent's reference files changed on the computer (`knowledge.changed`): the section on screen reads them again */
export function knowledgeChanged(_p: { botId: string }): void {
  version++;
  for (const l of listeners) l();
}
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
const useVersion = () => useSyncExternalStore(subscribe, () => version);

/** an agent's reference files, newest list from the computer on screen; `undefined` until read */
export function useReferenceFiles(botId: string | undefined): KnowledgeFile[] | undefined {
  const v = useVersion();
  const [items, setItems] = useState<{ botId: string; items: KnowledgeFile[] }>();
  useEffect(() => {
    if (!botId) return;
    let alive = true;
    void call('knowledge.list', { botId }, { errorTitle: t('labib.ft.files.ref.loadFailed') }).then((r) => {
      if (alive && r) setItems({ botId, items: r.items });
    });
    return () => { alive = false; };
  }, [botId, v]);
  return items && items.botId === botId ? items.items : undefined;
}

/* ---------- a row ---------- */

const STATUS_TONE: Record<KnowledgeStatus, string> = {
  ready: 'text-success',
  indexing: 'text-muted',
  image_only: 'text-warning',
  too_large: 'text-warning',
  unsupported: 'text-muted',
  failed: 'text-danger',
  blocked: 'text-muted',
};

function StatusWord({ status }: { status: KnowledgeStatus }) {
  const word = <span className={cn('inline-flex items-center gap-1 font-medium', STATUS_TONE[status])}>{status === 'indexing' ? <Spinner size={10} /> : null}{t(`labib.ft.files.ref.status.${status}`)}</span>;
  return status === 'ready' ? word : <Tooltip label={t(`labib.ft.files.ref.tip.${status}`)}>{word}</Tooltip>;
}

function ReferenceRow({ botId, f }: { botId: string; f: KnowledgeFile }) {
  const doc = f.mimeType === 'application/pdf' || f.mimeType.startsWith('text/');
  const pin = () => void call('knowledge.pin', { botId, fileId: f.fileId, pinned: !f.pinned });
  const remove = () => void call('knowledge.remove', { botId, fileId: f.fileId });
  return (
    <div className={cn('group flex items-center gap-2 rounded-row px-2 py-1.5', ROW_HOVER)}>
      <span className="ab-pill flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-surface-2 text-fg-2">
        <Icon icon={doc ? FileText : File} size={16} />
      </span>
      <span className="min-w-0 flex-1" title={f.name}>
        <span className="flex min-w-0 items-center gap-1">
          {f.pinned ? <Icon icon={Pin} size={12} className="shrink-0 text-accent" aria-label={t('labib.ft.files.ref.pinned')} /> : null}
          <span dir="auto" className="block min-w-0 truncate text-copy font-medium text-fg [text-align:match-parent]">{f.name}</span>
        </span>
        <span className="block truncate text-note text-muted">
          <StatusWord status={f.status} /> · {fileKindWords(fileKindLabel(f))} · <span className="tabular-nums">{iso(bytes(f.size))}</span>
        </span>
      </span>
      <div className="hidden shrink-0 items-center gap-0.5 group-focus-within:flex group-hover:flex">
        <Tooltip label={t(f.pinned ? 'labib.ft.files.ref.unpin' : 'labib.ft.files.ref.pin')}>
          <Button variant="ghost" size="icon-sm" icon={Pin} aria-pressed={f.pinned} aria-label={t(f.pinned ? 'labib.ft.files.ref.unpinName' : 'labib.ft.files.ref.pinName', { name: f.name })} onClick={pin} />
        </Tooltip>
        <Tooltip label={t('labib.ft.files.ref.remove')}>
          <Button variant="ghost" size="icon-sm" icon={Trash2} aria-label={t('labib.ft.files.ref.removeName', { name: f.name })} onClick={remove} />
        </Tooltip>
      </div>
    </div>
  );
}

/* ---------- the section ---------- */

/** The agent on screen's reference files, with Add files; above the tab's own sections. */
export function ReferenceFiles({ bot }: { bot: { id: string; name: string } }) {
  const items = useReferenceFiles(bot.id);
  const input = useRef<HTMLInputElement>(null);
  const [adding, setAdding] = useState(false);

  const add = async (files: FileList | null) => {
    if (!files?.length) return;
    setAdding(true);
    try {
      const ids: string[] = [];
      for (const f of Array.from(files)) ids.push((await upload(f, f.name)).id);
      await call('knowledge.add', { botId: bot.id, fileIds: ids }, { errorTitle: t('labib.ft.files.ref.addFailed') });
    } catch (e) {
      pushToast({ title: t('labib.ft.files.ref.addFailed'), body: e instanceof Error ? e.message : String(e), level: 'error' });
    } finally {
      setAdding(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <section aria-labelledby="ref-files-title" className="pb-2">
      <div className="flex items-center gap-2.5 px-2 py-1.5">
        <span className="ab-pill flex size-8 shrink-0 items-center justify-center rounded-[8px] bg-surface-2 text-fg-2"><Icon icon={BookOpen} size={16} /></span>
        <span id="ref-files-title" className="min-w-0 flex-1 truncate text-copy font-medium text-fg">{t('labib.ft.files.ref.title')}</span>
        {items?.length ? <span className="shrink-0 text-ui text-muted tabular-nums">{items.length}</span> : null}
        <Button variant="secondary" size="xs" icon={Plus} loading={adding} disabled={adding} onClick={() => input.current?.click()}>
          {t(adding ? 'labib.ft.files.ref.adding' : 'labib.ft.files.ref.add')}
        </Button>
        <input ref={input} type="file" multiple hidden onChange={(e) => void add(e.currentTarget.files)} />
      </div>
      {items === undefined ? null : items.length === 0 ? (
        <p className="px-2 pb-1 text-note text-muted">{t('labib.ft.files.ref.empty', { name: bot.name })}</p>
      ) : (
        <ul className="flex flex-col gap-px ps-1">
          {items.map((f) => <li key={f.fileId}><ReferenceRow botId={bot.id} f={f} /></li>)}
        </ul>
      )}
    </section>
  );
}

/** A document row's action: make it one of the agent on screen's reference files (a pin adds it), or say it is one. */
export function KeepAsReference({ bot, file, refs }: { bot: { id: string; name: string }; file: { id: string; name: string }; refs: KnowledgeFile[] | undefined }) {
  if (refs?.some((r) => r.fileId === file.id)) return null;
  return (
    <Tooltip label={t('labib.ft.files.ref.keep', { name: bot.name })}>
      <Button variant="ghost" size="icon-sm" icon={Pin} aria-label={t('labib.ft.files.ref.keepName', { file: file.name, name: bot.name })} onClick={() => void call('knowledge.pin', { botId: bot.id, fileId: file.id, pinned: true })} />
    </Tooltip>
  );
}
