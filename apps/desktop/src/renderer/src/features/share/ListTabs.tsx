// LABIB: the top bar's tabs in Pages and in the Dashboard (feedback 2026-12-21 #1, 2026-12-29 #5): the list first, then a
// tab for each one open, the one shown joined to the panel; a tab closes with its ×, a middle click, Delete or Ctrl+W, and
// ← → Home End move between them. A right click on a tab opens that one's menu; a name being changed is typed in its tab.
import { heading } from '@labib/ui/kashida';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { X, type LucideIcon } from '../../components/ui/icons';
import { Icon, contextMenu, type MenuItems } from '../../components/ui';
import '../pages/pages.css';

export interface ListTab { id: string; title: string }

export function ListTabs({ label, listLabel, icon, tabs, active, onShow, onClose, closeLabel, menuOf, renaming, renameLabel, onRename }: {
  /** what the tabs are, for screen readers, and the list's own name */
  label: string; listLabel: string; icon: LucideIcon;
  tabs: readonly ListTab[]; active: string | null;
  onShow: (id: string | null) => void; onClose: (id: string) => void; closeLabel: (name: string) => string;
  menuOf?: (id: string) => MenuItems;
  /** the one whose name is being typed; `onRename` with null leaves it as it was */
  renaming?: string | null; renameLabel?: string; onRename?: (id: string, name: string | null) => void;
}) {
  const list = useRef<HTMLDivElement>(null);
  const ids: (string | null)[] = [null, ...tabs.map((f) => f.id)];
  const focusAt = (i: number) => requestAnimationFrame(() => list.current?.querySelectorAll<HTMLElement>('[role="tab"]')[i]?.focus());
  const onKey = (e: KeyboardEvent<HTMLButtonElement>, at: number) => {
    const id = ids[at];
    if (id && (e.key === 'Delete' || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'w'))) {
      e.preventDefault();
      onClose(id);
      focusAt(Math.min(at, ids.length - 2));
      return;
    }
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    e.preventDefault();
    const back = (e.key === 'ArrowLeft') !== (document.dir === 'rtl');
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? ids.length - 1 : (at + (back ? -1 : 1) + ids.length) % ids.length;
    onShow(ids[next] ?? null);
    focusAt(next);
  };
  const tab = (id: string | null, at: number, name: string) => {
    const on = active === id;
    return (
      <div
        key={id ?? 'list'} className="page-tab pages-tab" data-joined={on ? '' : undefined} data-page-tab={id ? '' : undefined}
        onContextMenu={id && menuOf ? contextMenu(() => menuOf(id)) : undefined}
      >
        <span className="page-tab-shape" aria-hidden />
        {id && renaming === id && onRename ? (
          <span className="pages-tab-main">
            <span className="page-tab-icon"><Icon icon={icon} size={14} /></span>
            <NameField name={name} label={renameLabel ?? name} onDone={(v) => { onRename(id, v); focusAt(at); }} />
          </span>
        ) : (
          <button
            type="button" role="tab" aria-label={id ? undefined : name} aria-selected={on} tabIndex={on ? 0 : -1} className="pages-tab-main"
            onClick={() => onShow(id)} onKeyDown={(e) => onKey(e, at)}
            onAuxClick={id ? (e) => { if (e.button === 1) { e.preventDefault(); onClose(id); } } : undefined}
          >
            <span className="page-tab-icon"><Icon icon={icon} size={14} /></span>
            {/* the list's own name in the display face; an open one keeps its title as it is */}
            <span dir="auto" className={id ? 'page-tab-title' : 'page-tab-title lb-title'}>{id ? name : heading(name).children}</span>
          </button>
        )}
        {id ? (
          <button type="button" tabIndex={-1} className="pages-tab-close" aria-label={closeLabel(name)} onClick={() => onClose(id)}>
            <Icon icon={X} size={12} />
          </button>
        ) : null}
      </div>
    );
  };
  return (
    <div ref={list} role="tablist" aria-label={label} className="page-tabs pages-tabs">
      {tab(null, 0, listLabel)}
      {tabs.map((f, i) => tab(f.id, i + 1, f.title))}
    </div>
  );
}

/** a name typed in its own place: Enter or leaving it keeps it, Escape or nothing typed leaves it as it was */
export function NameField({ name, label, onDone, className }: { name: string; label: string; onDone: (name: string | null) => void; className?: string }) {
  const [draft, setDraft] = useState(name);
  const field = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  useEffect(() => { const at = requestAnimationFrame(() => { field.current?.focus(); field.current?.select(); }); return () => cancelAnimationFrame(at); }, []);
  const done = (keep: boolean) => {
    if (settled.current) return;
    settled.current = true;
    const next = draft.trim();
    onDone(keep && next && next !== name ? next : null);
  };
  return (
    <input
      ref={field} type="text" dir="auto" maxLength={60} value={draft} aria-label={label} className={className ?? 'pages-name-field'}
      onChange={(e) => setDraft(e.target.value)} onBlur={() => done(true)} onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && !e.nativeEvent.isComposing) { e.preventDefault(); done(true); }
        if (e.key === 'Escape') { e.preventDefault(); done(false); }
      }}
    />
  );
}
