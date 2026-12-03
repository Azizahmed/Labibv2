/**
 * Notes («الملاحظات»), the third view of the My tasks page, beside Tasks and Schedule (brought over from the owner's
 * gonote): the list on the start side (search, All notes / Pinned / a tag, New note; each note's title, first words,
 * date, picture and tags) and the open note on the other (its title, tags, pin, share and delete, the Markdown editor
 * with its slash menu, and the formatting bar at its foot). Loaded on the tab's first opening only (Page.tsx `lazy`),
 * so CodeMirror costs nothing until then. A checklist line goes to Tasks from its own button, the bar's Send to Tasks
 * or Ctrl+Shift+Enter (editor/send.ts), once, and keeps an In Tasks mark that opens its task.
 */
import { t, tn } from '@appubot/chat-core';
import { startCompletion } from '@codemirror/autocomplete';
import type { EditorView } from '@codemirror/view';
import type { NoteSummary } from '@appubot/protocol';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { useLang } from '../lang';
import { showTask, type TasksKit } from '../tasks/host';
import { clockStyle, dateLocale, timeWords } from '../tasks/model';
import { NoteEditor } from './editor/Editor';
import { insertLink, markdownForFile, toggleLines, toggleWrap, type LineKind, type Wrap } from './editor/commands';
import { iconSvg, type IconName } from './editor/icons';
import type { NotesEditorConfig } from './editor/config';
import { selectedLines, sendLinesToTasks, type SendResult } from './editor/send';
import {
  editNote, flushNote, markSentLater, newNote, reloadNotes, removeNote, selectNote, setNoteFlags, setNotesFilter, setNotesQuery, setNotesWords, shownNotes, useNotesUi,
  type NotesBridge, type NotesFilter,
} from './host';
import './notes.css';

export function Icon({ name, size = 16 }: { name: IconName; size?: number }) {
  return <span className="lb-notes-icon" aria-hidden dangerouslySetInnerHTML={{ __html: iconSvg(name, size) }} />;
}

/** a note's day in the list: the time today, Yesterday, the day this year, the date before */
export function noteDate(at: number, now: number, lang: 'en' | 'ar'): string {
  const d = new Date(at);
  const today = new Date(now);
  const sameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString();
  // today: the time, on the clock the person chose in Appearance (12-hour by default), Latin digits in Arabic too
  if (sameDay(d, today)) return timeWords(`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, lang, clockStyle());
  const y = new Date(now - 86_400_000);
  if (sameDay(d, y)) return t('labib.notes.yesterday');
  return new Intl.DateTimeFormat(dateLocale(lang), { day: 'numeric', month: 'short', ...(d.getFullYear() === today.getFullYear() ? {} : { year: 'numeric' }) }).format(d);
}

const filterKey = (f: NotesFilter): string => (f.kind === 'tag' ? `tag:${f.tag}` : f.kind);

export function NotesView({ bridge, kit }: { bridge: NotesBridge; kit: TasksKit }) {
  const loaded = useNotesUi((s) => s.loaded);
  const unavailable = useNotesUi((s) => s.unavailable);
  const selected = useNotesUi((s) => s.selected);
  useEffect(() => {
    setNotesWords({ saveFailed: t('labib.notes.saveFailed'), changedElsewhere: t('labib.notes.changedElsewhere') });
    void reloadNotes(bridge);
    // leaving the tab (or the page) writes what is waiting
    return () => { void flushNote(bridge); };
  }, [bridge]);
  if (unavailable) return <p className="lb-tasks-empty">{t('labib.notes.unavailable')}</p>;
  if (!loaded) return <p className="lb-tasks-empty">{t('labib.notes.loading')}</p>;
  return (
    <div className="lb-notes">
      <NoteList bridge={bridge} kit={kit} />
      <section className="lb-notes-pane" aria-label={t('labib.notes.list')}>
        {selected ? <NotePane key={selected} bridge={bridge} kit={kit} /> : <p className="lb-notes-pick">{t('labib.notes.pick')}</p>}
      </section>
    </div>
  );
}

function NoteList({ bridge, kit }: { bridge: NotesBridge; kit: TasksKit }) {
  const lang = useLang();
  const items = useNotesUi((s) => shownNotes(s));
  const tags = useNotesUi((s) => s.tags);
  const query = useNotesUi((s) => s.query);
  const filter = useNotesUi((s) => s.filter);
  const selected = useNotesUi((s) => s.selected);
  const bots = bridge.useBots();
  // the search is read from the computer a moment after the typing stops
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    const id = setTimeout(() => { void reloadNotes(bridge); }, 220);
    return () => clearTimeout(id);
  }, [query, bridge]);
  const now = Date.now();
  const filters: { f: NotesFilter; label: string }[] = [
    { f: { kind: 'all' }, label: t('labib.notes.all') },
    { f: { kind: 'pinned' }, label: t('labib.notes.pinnedOnly') },
    ...tags.map((tag) => ({ f: { kind: 'tag', tag } as NotesFilter, label: `# ${tag}` })),
  ];
  const current = filters.find((x) => filterKey(x.f) === filterKey(filter)) ?? filters[0]!;
  return (
    <aside className="lb-notes-side">
      <div className="lb-notes-sidehead">
        <kit.Menu
          align={lang === 'ar' ? 'end' : 'start'}
          trigger={(p) => (
            <button type="button" className="lb-notes-filter" aria-label={t('labib.notes.filter')} {...p}>
              <span dir="auto">{current.label}</span><span className="lb-notes-caret" aria-hidden>▾</span>
            </button>
          )}
          items={filters.map((x) => ({ label: x.label, current: filterKey(x.f) === filterKey(filter), onSelect: () => setNotesFilter(x.f) }))}
        />
        <button type="button" className="lb-notes-new" onClick={() => { void newNote(bridge, t('labib.notes.addFailed')); }}>
          <Icon name="plus" size={15} />{t('labib.notes.new')}
        </button>
      </div>
      <label className="lb-notes-search">
        <Icon name="search" size={15} />
        <input type="search" dir="auto" value={query} placeholder={t('labib.notes.search')} aria-label={t('labib.notes.search')} onChange={(e) => setNotesQuery(e.target.value)} />
      </label>
      <ul className="lb-notes-items" role="listbox" aria-label={t('labib.notes.list')}>
        {items.length === 0 ? <li className="lb-tasks-empty">{query || filter.kind !== 'all' ? t('labib.notes.noMatch') : t('labib.notes.empty')}</li> : null}
        {items.map((n) => (
          <NoteRow key={n.id} n={n} on={n.id === selected} date={noteDate(n.updatedAt, now, lang)} bridge={bridge} botName={n.source.kind === 'bot' ? bots.find((b) => b.id === n.source.id)?.name : undefined} />
        ))}
      </ul>
    </aside>
  );
}

function NoteRow({ n, on, date, bridge, botName }: { n: NoteSummary; on: boolean; date: string; bridge: NotesBridge; botName: string | undefined }) {
  const img = n.image ? bridge.fileUrl(n.image) : '';
  return (
    <li role="option" aria-selected={on}>
      <button type="button" className="lb-notes-row" data-on={on ? '' : undefined} onClick={() => { void selectNote(bridge, n.id); }}>
        <span className="lb-notes-rowtext">
          <span className="lb-notes-rowtitle" dir="auto">{n.pinned ? <Icon name="pin" size={12} /> : null}{n.title || t('labib.notes.untitled')}</span>
          {n.preview ? <span className="lb-notes-rowpreview" dir="auto">{n.preview}</span> : null}
          <span className="lb-notes-rowmeta">
            <span>{date}</span>
            {n.source.kind === 'bot' ? <span className="lb-notes-bybot"><Icon name="bot" size={12} />{t('labib.notes.byBot', { name: botName ?? t('labib.notes.aBot') })}</span> : null}
            {n.shared ? <Icon name="users" size={12} /> : null}
            {n.tags.slice(0, 3).map((tag) => <span key={tag} className="lb-notes-tag" dir="auto">{tag}</span>)}
          </span>
        </span>
        {img ? <img className="lb-notes-thumb" src={img} alt="" loading="lazy" draggable={false} /> : null}
      </button>
    </li>
  );
}

function ToolButton({ icon, label, onClick, kit, children }: { icon?: IconName; label: string; onClick: () => void; kit: TasksKit; children?: ReactNode }) {
  return (
    <kit.Tooltip label={label} side="top">
      <button type="button" className="lb-notes-tool" aria-label={label} onMouseDown={(e) => e.preventDefault()} onClick={onClick}>
        {icon ? <Icon name={icon} size={16} /> : children}
      </button>
    </kit.Tooltip>
  );
}

/**
 * What Send to Tasks says once it is done: sent (and how many of the lines were in Tasks already), failed, or nothing
 * sent, either because the line is in Tasks already (with Open the task when it is one) or because no checklist line was
 * there to send.
 */
export function sentNotice({ sent, failed, already }: SendResult, bridge: Pick<NotesBridge, 'toast'>, openTask: (taskId: string) => void): void {
  if (sent) bridge.toast(already.length ? tn('labib.notes.sentSomeAlready', already.length) : t('labib.notes.sentToTasks'), 'success');
  else if (already.length === 1) bridge.toast(t('labib.notes.alreadyInTasks'), 'info', { label: t('labib.notes.openTask'), onClick: () => openTask(already[0]!) });
  else if (already.length) bridge.toast(tn('labib.notes.allInTasks', already.length), 'info');
  if (failed) bridge.toast(t('labib.notes.sendFailed'), 'error');
  if (!sent && !failed && !already.length) bridge.toast(t('labib.notes.sendNone'), 'info');
}

function NotePane({ bridge, kit }: { bridge: NotesBridge; kit: TasksKit }) {
  const lang = useLang();
  const open = useNotesUi((s) => s.open);
  const docKey = useNotesUi((s) => s.docKey);
  const save = useNotesUi((s) => s.save);
  const bots = bridge.useBots();
  const [view, setView] = useState<EditorView | null>(null);
  const [asking, setAsking] = useState<string | null>(null);
  const [tagDraft, setTagDraft] = useState('');
  const askRef = useRef<HTMLButtonElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const fileInput = useRef<{ kind: 'image' | 'file'; view: EditorView } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  // the open note's id, for Send to Tasks (the pane is the one note's: Notes keys it by the note)
  const noteId = useRef(open?.id);
  if (open?.id) noteId.current = open.id;

  // a new note starts at its title
  useEffect(() => { if (open && !open.title && !open.body) titleRef.current?.focus(); }, [open?.id]);

  const addFiles = (v: EditorView, files: File[], at: number) => {
    const mark = '⏳ …';
    v.dispatch({ changes: { from: at, insert: mark } });
    void (async () => {
      const parts: string[] = [];
      for (const f of files) {
        try { parts.push(markdownForFile(await bridge.upload(f))); } catch { bridge.toast(t('labib.notes.uploadFailed'), 'error'); }
      }
      const text = v.state.doc.toString();
      const pos = text.indexOf(mark, Math.max(0, at - 200));
      if (pos >= 0) v.dispatch({ changes: { from: pos, to: pos + mark.length, insert: parts.join('\n') } });
    })();
  };

  const config: NotesEditorConfig = useMemo(() => {
    const openTask = (taskId: string) => {
      void flushNote(bridge);
      if (!showTask(taskId)) bridge.toast(t('labib.notes.taskGone'), 'info');
    };
    return {
      t: (k, p) => t(k, p),
      fileUrl: (s) => bridge.fileUrl(s),
      openLink: (h) => bridge.openLink(h),
      askAi: (_v, selection) => setAsking(selection),
      attach: (v, kind) => {
        fileInput.current = { kind, view: v };
        if (picker.current) { picker.current.accept = kind === 'image' ? 'image/*' : ''; picker.current.click(); }
      },
      // each line one task of the person's, titled from its words, linked back to this note; then marked In Tasks
      sendToTasks: (v, lines) => {
        const id = noteId.current;
        if (!id) return;
        void sendLinesToTasks(v, lines, {
          add: (title, done) => bridge.addTask({ title, note: id, ...(done ? { status: 'done' as const } : {}) }),
          markLater: (index, title, taskId) => markSentLater(bridge, id, index, title, taskId),
          sendingLabel: t('labib.notes.sending'),
        }).then((r) => sentNotice(r, bridge, openTask));
      },
      openTask,
    };
  }, [bridge]);

  if (!open) return <p className="lb-tasks-empty">{t('labib.notes.loading')}</p>;
  const title = open.title || t('labib.notes.untitled');
  const run = (fn: (v: EditorView) => void) => () => { if (view) { fn(view); view.focus(); } };
  const wrap = (w: Wrap) => run((v) => v.dispatch(toggleWrap(v.state, w)));
  const lines = (k: LineKind) => run((v) => v.dispatch(toggleLines(v.state, k)));
  const addTag = () => {
    const tag = tagDraft.trim().replace(/^#+/, '');
    setTagDraft('');
    if (tag && !open.tags.includes(tag)) void setNoteFlags(bridge, open.id, { tags: [...open.tags, tag] }, t('labib.notes.saveFailed'));
  };
  const ask = (botId: string) => {
    const text = asking
      ? t('labib.notes.askAiSelection', { title, id: open.id, text: asking.length > 4000 ? `${asking.slice(0, 4000)}…` : asking })
      : t('labib.notes.askAiNote', { title, id: open.id });
    setAsking(null);
    void flushNote(bridge).then(() => bridge.askBot(botId, text));
  };

  return (
    <div className="lb-notes-doc">
      <div className="lb-notes-dochead">
        <input
          ref={titleRef}
          className="lb-notes-title"
          dir="auto"
          value={open.title}
          placeholder={t('labib.notes.titlePlaceholder')}
          aria-label={t('labib.notes.titlePlaceholder')}
          maxLength={300}
          onChange={(e) => editNote({ title: e.target.value }, bridge)}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter' || e.key === 'ArrowDown') { e.preventDefault(); view?.focus(); } }}
        />
        <div className="lb-notes-actions">
          <span className="lb-notes-save" aria-live="polite">{save === 'saving' ? t('labib.notes.saving') : save === 'saved' ? t('labib.notes.saved') : save === 'failed' ? t('labib.notes.saveFailed') : ''}</span>
          <ToolButton kit={kit} icon="pin" label={open.pinned ? t('labib.notes.unpin') : t('labib.notes.pin')} onClick={() => { void setNoteFlags(bridge, open.id, { pinned: !open.pinned }, t('labib.notes.saveFailed')); }} />
          {open.owner || open.shared ? (
            <ToolButton kit={kit} icon="users" label={open.shared ? t('labib.notes.unshare') : t('labib.notes.share')} onClick={() => { void setNoteFlags(bridge, open.id, { shared: !open.shared }, t('labib.notes.saveFailed')); }} />
          ) : null}
          <ToolButton
            kit={kit}
            icon="trash"
            label={t('labib.notes.delete')}
            onClick={() => bridge.confirm({
              title: t('labib.notes.deleteTitle', { title }), body: t('labib.notes.deleteBody'), confirmLabel: t('labib.notes.deleteConfirm'), danger: true,
              onConfirm: () => removeNote(bridge, open.id, t('labib.notes.deleteFailed')),
            })}
          />
        </div>
      </div>
      <div className="lb-notes-tags" aria-label={t('labib.notes.tags')}>
        {open.pinned ? <span className="lb-notes-flag"><Icon name="pin" size={12} />{t('labib.notes.pinnedOnly')}</span> : null}
        {open.shared ? <span className="lb-notes-flag"><Icon name="users" size={12} />{t('labib.notes.shared')}</span> : null}
        {open.tags.map((tag) => (
          <span key={tag} className="lb-notes-tag" dir="auto">
            {tag}
            <button type="button" aria-label={t('labib.notes.removeTag', { tag })} onClick={() => { void setNoteFlags(bridge, open.id, { tags: open.tags.filter((x) => x !== tag) }, t('labib.notes.saveFailed')); }}>×</button>
          </span>
        ))}
        <input
          className="lb-notes-taginput"
          dir="auto"
          value={tagDraft}
          placeholder={`+ ${t('labib.notes.addTag')}`}
          aria-label={t('labib.notes.addTag')}
          maxLength={40}
          onChange={(e) => setTagDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addTag(); } }}
          onBlur={addTag}
        />
      </div>
      <div className="lb-notes-body">
        <NoteEditor
          doc={open.body}
          docKey={docKey}
          config={config}
          placeholder={t('labib.notes.bodyPlaceholder')}
          label={title}
          onChange={(body) => editNote({ body }, bridge)}
          onView={setView}
          addFiles={addFiles}
        />
      </div>
      <div className="lb-notes-toolbar" role="toolbar" aria-label={t('labib.notes.toolbar')}>
        <ToolButton kit={kit} icon="bold" label={t('labib.notes.fmt.bold')} onClick={wrap('bold')} />
        <ToolButton kit={kit} icon="italic" label={t('labib.notes.fmt.italic')} onClick={wrap('italic')} />
        <ToolButton kit={kit} icon="strike" label={t('labib.notes.fmt.strike')} onClick={wrap('strike')} />
        <ToolButton kit={kit} icon="code" label={t('labib.notes.fmt.code')} onClick={wrap('code')} />
        <ToolButton kit={kit} icon="link" label={t('labib.notes.fmt.link')} onClick={run((v) => v.dispatch(insertLink(v.state)))} />
        <span className="lb-notes-sep" aria-hidden />
        <ToolButton kit={kit} icon="heading" label={t('labib.notes.fmt.heading')} onClick={lines('heading')} />
        <ToolButton kit={kit} icon="list" label={t('labib.notes.fmt.bullet')} onClick={lines('bullet')} />
        <ToolButton kit={kit} icon="listOrdered" label={t('labib.notes.fmt.numbered')} onClick={lines('numbered')} />
        <ToolButton kit={kit} icon="checklist" label={t('labib.notes.fmt.checklist')} onClick={lines('checklist')} />
        <ToolButton kit={kit} icon="listPlus" label={t('labib.notes.sendToTasksHint')} onClick={run((v) => config.sendToTasks(v, selectedLines(v.state)))} />
        <ToolButton kit={kit} icon="quote" label={t('labib.notes.fmt.quote')} onClick={lines('quote')} />
        <span className="lb-notes-sep" aria-hidden />
        <ToolButton kit={kit} icon="image" label={t('labib.notes.fmt.image')} onClick={run((v) => config.attach(v, 'image'))} />
        <ToolButton kit={kit} icon="paperclip" label={t('labib.notes.fmt.attach')} onClick={run((v) => config.attach(v, 'file'))} />
        <ToolButton
          kit={kit}
          label={t('labib.notes.fmt.slash')}
          onClick={run((v) => {
            const at = v.state.selection.main.head;
            const line = v.state.doc.lineAt(at);
            const insert = line.text.trim() ? '\n/' : '/';
            v.dispatch({ changes: { from: line.to, insert }, selection: { anchor: line.to + insert.length } });
            startCompletion(v);
          })}
        >
          <span className="lb-notes-slashkey" aria-hidden>/</span>
        </ToolButton>
        <span className="lb-notes-grow" />
        <button ref={askRef} type="button" className="lb-notes-ask" onMouseDown={(e) => e.preventDefault()} onClick={() => { const r = view?.state.selection.main; setAsking(r && view ? view.state.sliceDoc(r.from, r.to) : ''); }}>
          <Icon name="sparkles" size={15} />{t('labib.notes.askAi')}
        </button>
      </div>
      <kit.Popover open={asking !== null} onClose={() => setAsking(null)} anchor={askRef} side="top" align={lang === 'ar' ? 'start' : 'end'} className="lb-notes-askpop" label={t('labib.notes.askAiPick')}>
        <p className="lb-notes-askhead">{t('labib.notes.askAiPick')}</p>
        {bots.length === 0 ? <p className="lb-notes-askempty">{t('labib.notes.askAiNoBots')}</p> : (
          <ul className="lb-notes-asklist">
            {bots.slice(0, 12).map((b) => (
              <li key={b.id}><button type="button" dir="auto" onClick={() => ask(b.id)}>{b.name}</button></li>
            ))}
          </ul>
        )}
      </kit.Popover>
      <input
        ref={picker}
        type="file"
        multiple
        hidden
        onChange={(e) => {
          const files = [...(e.target.files ?? [])];
          const target = fileInput.current;
          e.target.value = '';
          if (target && files.length) addFiles(target.view, files, target.view.state.selection.main.from);
        }}
      />
    </div>
  );
}

export default NotesView;
