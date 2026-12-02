/**
 * The workspace switcher at the top of the chats panel beside the rail: the shown workspace's mark and name and a
 * chevron, full width (findings #72, #73), or the mark alone where a strip is narrow. Its menu lists the workspaces (a ✓ on the one showing, a badge on a team's), then
 * Join a workspace and New workspace, then Workspace settings, Plan and Mute ›. It also draws the two dialogs, the busy
 * question and the switching moment, once per window.
 */
import { t } from '@appubot/chat-core';
import { useEffect, useId, useMemo, useState, type ReactNode } from 'react';
import type { Workspace } from '@appubot/protocol';
import type { Mark } from '@labib/workspaces/marks';
import { useLang } from '../lang';
import { createWorkspace, joinWorkspace, pickWorkspace, setMuted } from './actions';
import { openJoin, setWorkspacesUi, useWorkspacesUi, watchWorkspaces, type WorkspacesBridge, type WorkspacesKit } from './host';
import { Bell, BellOff, Check, ChevronDown, ChevronsUpDown, CreditCard, Gear, Lock, LogIn, Plus, User, Users } from './icons';
import { WorkspaceMark } from './Mark';
import { MarkPicker } from './MarkPicker';
import { iso, joinInput, nameList, newFormProblem, shownWorkspace, suggestMark, switcherItems, workspaceName } from './model';
import './workspaces.css';

/** the mark of a workspace with its logo where this window can show it */
export function MarkOf({ bridge, w, size, label }: { bridge: WorkspacesBridge; w: Workspace; size: number; label?: string }) {
  const url = w.mark.logo ? bridge.logoUrl(w.mark.logo) : null;
  return <WorkspaceMark mark={w.mark} size={size} logoUrl={url} {...(label !== undefined ? { label } : {})} />;
}

type TriggerProps = { onClick: () => void; 'aria-expanded': boolean; 'aria-haspopup': 'menu' };
const dim = (icon: ReactNode) => <span className="lb-ws-dim">{icon}</span>;

/**
 * The switcher. `layout`: `strip` sits in the sidebar's top strip and shows the mark alone when the room left beside
 * the strip's buttons is narrow (a container query); `row` fills a row of its own (where the strip has no room: Arabic
 * on Windows and Linux, whose window buttons sit over the strip's start); `panel` is a full-width button at the top of
 * the chats panel beside the rail: the mark, the name and a chevron down, the way the menu opens (findings #72, #73;
 * the rail's top is Labib's mark now). `hidden` draws no button, only the dialogs and the switching moment, for while
 * the chats panel is closed: a join link or a switch still shows.
 */
export function WorkspaceSwitcher({ kit, bridge, layout = 'strip' }: { kit: WorkspacesKit; bridge: WorkspacesBridge; layout?: 'strip' | 'row' | 'panel' | 'hidden' }) {
  useLang();
  const items = useWorkspacesUi((s) => s.items);
  const loaded = useWorkspacesUi((s) => s.loaded);
  const on = bridge.useOnScreen();
  const plan = bridge.usePlan();
  useEffect(() => { void watchWorkspaces(bridge); }, [bridge]);
  const shown = shownWorkspace(items, on);
  if (!loaded || !shown) return null;
  if (layout === 'hidden') return <WorkspaceDialogs kit={kit} bridge={bridge} />;
  const name = workspaceName(shown);

  const check = (w: Workspace): ReactNode => (
    <span className="lb-ws-check">
      {w.kind === 'team' ? <span className="lb-ws-badge">{t('labib.workspaces.teamBadge')}</span> : null}
      <span className="lb-ws-tick">{w.id === shown.id ? <Check size={14} /> : null}</span>
    </span>
  );
  const menu = [
    ...switcherItems(items).map((w) => ({
      label: workspaceName(w),
      leading: <MarkOf bridge={bridge} w={w} size={20} label="" />,
      hint: check(w),
      current: w.id === shown.id,
      onSelect: () => void pickWorkspace(bridge, w, on),
    })),
    'separator' as const,
    { label: t('labib.workspaces.menu.join'), leading: dim(<LogIn />), onSelect: () => openJoin() },
    { label: t('labib.workspaces.menu.new'), leading: dim(<Plus />), onSelect: () => setWorkspacesUi({ dialog: 'new' }) },
    'separator' as const,
    { label: t('labib.workspaces.menu.settings'), leading: dim(<Gear />), onSelect: () => bridge.openSettings() },
    { label: t('labib.workspaces.menu.plan'), leading: dim(<CreditCard />), hint: <span className="lb-ws-plan">{plan.name}</span>, onSelect: () => bridge.openPlan() },
    {
      label: t('labib.workspaces.menu.mute'),
      leading: dim(shown.muted ? <BellOff /> : <Bell />),
      onSelect: () => {},
      items: [
        { label: t('labib.workspaces.menu.muteOn'), leading: dim(<BellOff />), hint: <span className="lb-ws-tick">{shown.muted ? <Check size={14} /> : null}</span>, onSelect: () => void setMuted(bridge, shown, true) },
        { label: t('labib.workspaces.menu.muteOff'), leading: dim(<Bell />), hint: <span className="lb-ws-tick">{shown.muted ? null : <Check size={14} />}</span>, onSelect: () => void setMuted(bridge, shown, false) },
      ],
    },
  ];

  const aria = t('labib.workspaces.switcher', { name: iso(name) });
  const trigger = (props: TriggerProps) => layout === 'panel' ? (
    <button type="button" {...props} aria-label={aria} className="lb-ws-trigger lb-ws-panelbtn ab-press no-drag">
      <MarkOf bridge={bridge} w={shown} size={24} label="" />
      <span className="lb-ws-name" dir="auto">{name}</span>
      {shown.muted ? dim(<BellOff size={13} />) : null}
      {dim(<ChevronDown size={16} />)}
    </button>
  ) : (
    <>
      <button type="button" {...props} aria-label={aria} title={name} className="lb-ws-trigger ab-press no-drag">
        <MarkOf bridge={bridge} w={shown} size={22} label="" />
        <span className="lb-ws-name" dir="auto">{name}</span>
        {shown.muted ? dim(<BellOff size={13} />) : null}
        {dim(<ChevronsUpDown size={14} />)}
      </button>
      {/* the narrow strip: the mark alone, in a round button like its neighbours */}
      {layout === 'strip' ? (
        <span className="lb-ws-compact">
          <button type="button" {...props} aria-label={aria} title={name} className={kit.stripButton}>
            <MarkOf bridge={bridge} w={shown} size={22} label="" />
          </button>
        </span>
      ) : null}
    </>
  );

  return (
    <div className={`lb-ws lb-ws-${layout}`}>
      <kit.Menu trigger={trigger} items={menu} align="start" anchorClassName="lb-ws-anchor" className="lb-ws-menu" scrollAfter={10} />
      <WorkspaceDialogs kit={kit} bridge={bridge} />
    </div>
  );
}

/* ---------- the dialogs and the switching moment ---------- */

function WorkspaceDialogs({ kit, bridge }: { kit: WorkspacesKit; bridge: WorkspacesBridge }) {
  const dialog = useWorkspacesUi((s) => s.dialog);
  const busy = useWorkspacesUi((s) => s.busy);
  const switching = useWorkspacesUi((s) => s.switching);
  const items = useWorkspacesUi((s) => s.items);
  const target = switching ? items.find((w) => workspaceName(w) === switching) : undefined;
  const on = bridge.useOnScreen();
  const close = () => setWorkspacesUi({ dialog: null, joinCode: null });
  return (
    <>
      {dialog === 'new' ? <NewWorkspaceDialog kit={kit} bridge={bridge} onClose={close} /> : null}
      {dialog === 'join' ? <JoinDialog kit={kit} bridge={bridge} onClose={close} /> : null}
      {busy ? (
        <kit.Dialog
          open
          size="sm"
          onClose={() => setWorkspacesUi({ busy: null })}
          title={t('labib.workspaces.busy.title')}
          description={t('labib.workspaces.busy.body', { names: nameList(busy.names) })}
          footer={(
            <>
              <kit.Button variant="ghost" onClick={() => setWorkspacesUi({ busy: null })}>{t('labib.workspaces.busy.wait')}</kit.Button>
              <kit.Button variant="danger" onClick={() => void pickWorkspace(bridge, busy.target, on, true)}>{t('labib.workspaces.busy.force')}</kit.Button>
            </>
          )}
        />
      ) : null}
      {switching ? <SwitchingMoment kit={kit} name={switching} target={target} bridge={bridge} /> : null}
    </>
  );
}

/** "Switching to Studio…" over the whole window until it reloads on that workspace */
export function SwitchingMoment({ kit, bridge, name, target }: { kit: WorkspacesKit; bridge: WorkspacesBridge; name: string; target?: Workspace | undefined }) {
  return (
    <div role="status" aria-live="polite" className="lb-ws-moment">
      <div className="lb-ws-moment-card">
        {target ? <MarkOf bridge={bridge} w={target} size={52} label="" /> : null}
        <div className="lb-ws-moment-title">
          <kit.Spinner size={15} className="lb-ws-muted" />
          <span>{t('labib.workspaces.switching', { name: iso(name) })}</span>
        </div>
        <p className="lb-ws-p">{t('labib.workspaces.switchingHint')}</p>
      </div>
    </div>
  );
}

/** one of the two "who uses it" choices */
function WhoOption({ on, onPick, icon, title, hint, locked }: { on: boolean; onPick: () => void; icon: ReactNode; title: string; hint: string; locked?: boolean }) {
  return (
    <button type="button" role="radio" aria-checked={on} onClick={onPick} className="lb-ws-who-option">
      <span className="lb-ws-who-icon">{icon}</span>
      <span className="lb-ws-who-text">
        <span className="lb-ws-who-title">{title}{locked ? dim(<Lock size={12} />) : null}</span>
        <span className="lb-ws-who-hint">{hint}</span>
      </span>
    </button>
  );
}

export function NewWorkspaceDialog({ kit, bridge, onClose }: { kit: WorkspacesKit; bridge: WorkspacesBridge; onClose: () => void }) {
  const items = useWorkspacesUi((s) => s.items);
  const on = bridge.useOnScreen();
  const plan = bridge.usePlan();
  const first = useMemo(() => suggestMark(items), []); // eslint-disable-line react-hooks/exhaustive-deps -- one suggestion per opening
  const [name, setName] = useState('');
  const [who, setWho] = useState<'me' | 'team'>('me');
  const [mark, setMark] = useState<Mark>(first);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const id = useId();
  const problem = newFormProblem({ name, who, mark }, items, plan.paid);
  const create = async () => {
    if (problem || busy) return;
    setBusy(true);
    setError(null);
    const said = await createWorkspace(bridge, { name, who, mark }, on);
    setBusy(false);
    if (said) setError(said);
    else onClose();
  };
  return (
    <kit.Dialog
      open
      onClose={onClose}
      title={t('labib.workspaces.new.title')}
      description={t('labib.workspaces.new.lead')}
      footer={(
        <>
          {error ? <p role="alert" className="lb-ws-footer-error">{error}</p> : null}
          {/* no Cancel: the dialog's ✕ and Esc close it (one close button) */}
          <kit.Button variant="primary" disabled={!!problem} loading={busy} onClick={() => void create()}>{t('labib.workspaces.create')}</kit.Button>
        </>
      )}
    >
      <form className="lb-ws-form" onSubmit={(e) => { e.preventDefault(); void create(); }}>
        {/* the preview: the mark as it will show in the switcher, with the name */}
        <div className="lb-ws-preview">
          <WorkspaceMark mark={mark} size={40} />
          <div className="lb-ws-preview-text">
            <span dir="auto" className="lb-ws-preview-name" data-empty={name.trim() ? undefined : ''}>{name.trim() || t('labib.workspaces.new.title')}</span>
            <span className="lb-ws-preview-kind">{who === 'team' ? t('labib.workspaces.kind.team') : t('labib.workspaces.kind.local')}</span>
          </div>
        </div>
        <div className="lb-ws-field">
          <label htmlFor={`${id}-name`} className="lb-ws-label">{t('labib.workspaces.name')}</label>
          <kit.Input id={`${id}-name`} autoFocus dir="auto" maxLength={60} value={name} placeholder={t('labib.workspaces.namePlaceholder')} onChange={(e: { target: { value: string } }) => setName(e.target.value)} />
        </div>
        <div className="lb-ws-field">
          <span className="lb-ws-label">{t('labib.workspaces.who')}</span>
          <div role="radiogroup" aria-label={t('labib.workspaces.who')} className="lb-ws-who">
            <WhoOption on={who === 'me'} onPick={() => setWho('me')} icon={<User />} title={t('labib.workspaces.who.me')} hint={t('labib.workspaces.who.meHint')} />
            <WhoOption on={who === 'team'} onPick={() => setWho('team')} icon={<Users />} title={t('labib.workspaces.who.team')} hint={t('labib.workspaces.who.teamHint')} locked={!plan.paid} />
          </div>
          {who === 'team' && !plan.paid ? (
            <div className="lb-ws-locked">
              <span>{t('labib.workspaces.who.teamLocked')}</span>
              <kit.Button variant="accent" size="xs" onClick={() => { onClose(); bridge.openPlan(); }}>{t('labib.workspaces.upgrade')}</kit.Button>
            </div>
          ) : null}
        </div>
        <div className="lb-ws-field">
          <span className="lb-ws-label">{t('labib.workspaces.mark')}</span>
          <MarkPicker kit={kit} value={mark} onChange={setMark} others={items} />
        </div>
      </form>
    </kit.Dialog>
  );
}

export function JoinDialog({ kit, bridge, onClose }: { kit: WorkspacesKit; bridge: WorkspacesBridge; onClose: () => void }) {
  const items = useWorkspacesUi((s) => s.items);
  const joinCode = useWorkspacesUi((s) => s.joinCode);
  const on = bridge.useOnScreen();
  const shown = shownWorkspace(items, on);
  // a join link's code, already in the field (and updated if another join link arrives while open)
  const [raw, setRaw] = useState(() => joinCode ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ status: 'pending' | 'joined'; name?: string } | null>(null);
  useEffect(() => {
    if (!joinCode) return;
    setRaw(joinCode);
    setError(null);
    setDone(null);
  }, [joinCode]);
  const id = useId();
  const ask = async () => {
    const code = joinInput(raw);
    if (!code) { setError(t('labib.workspaces.join.bad')); return; }
    setBusy(true);
    setError(null);
    const r = await joinWorkspace(bridge, code);
    setBusy(false);
    if ('error' in r) setError(r.error);
    else setDone(r);
  };
  return (
    <kit.Dialog
      open
      size="sm"
      onClose={onClose}
      title={t('labib.workspaces.join.title')}
      footer={done ? (
        <kit.Button variant="primary" onClick={onClose}>{t('labib.workspaces.join.done')}</kit.Button>
      ) : (
        // no Cancel: the dialog's ✕ and Esc close it (one close button)
        <kit.Button variant="primary" disabled={!raw.trim()} loading={busy} onClick={() => void ask()}>{t('labib.workspaces.join.ask')}</kit.Button>
      )}
    >
      {done ? (
        <p role="status" className="lb-ws-p" style={{ color: 'var(--ab-fg)' }}>
          {done.status === 'pending' ? t('labib.workspaces.join.pending') : t('labib.workspaces.join.joined', { name: done.name ?? '' })}
        </p>
      ) : (
        <form className="lb-ws-field" onSubmit={(e) => { e.preventDefault(); void ask(); }}>
          <label htmlFor={`${id}-code`} className="lb-ws-label">{t('labib.workspaces.join.field')}</label>
          {/* a link or a code reads left to right, whatever the interface's direction */}
          <kit.Input
            id={`${id}-code`}
            autoFocus
            dir={raw ? 'ltr' : 'auto'}
            spellCheck={false}
            autoCapitalize="off"
            value={raw}
            maxLength={300}
            placeholder={t('labib.workspaces.join.placeholder')}
            aria-invalid={!!error}
            onChange={(e: { target: { value: string } }) => { setRaw(e.target.value); setError(null); }}
            className={raw ? 'lb-ws-code' : undefined}
          />
          {error ? <p role="alert" className="lb-ws-error">{error}</p> : null}
          <p className="lb-ws-p" style={{ fontSize: 12 }}>{t('labib.workspaces.join.beside', { current: iso(shown ? workspaceName(shown) : t('labib.workspaces.personal')) })}</p>
        </form>
      )}
    </kit.Dialog>
  );
}
