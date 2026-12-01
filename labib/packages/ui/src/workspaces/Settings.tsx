/**
 * Settings › Workspace: the nav's group heading (the shown workspace's mark and name) and its General page: the name,
 * the kind, who uses it, the mark (colours, patterns, Upload logo, Shuffle), muting, the invite and the join requests
 * for a team's admins, the archived workspaces with Restore, and the danger zone. Drawn with the settings page's own
 * parts (`kit`).
 */
import { t, tn } from '@appubot/chat-core';
import { useEffect, useRef, useState } from 'react';
import type { MethodResult, Workspace } from '@appubot/protocol';
import type { Mark } from '@labib/workspaces/marks';
import { useLang } from '../lang';
import { deleteWorkspace, setMuted } from './actions';
import { useWorkspacesUi, watchWorkspaces, type WorkspacesBridge, type WorkspacesKit } from './host';
import { Copy, Upload } from './icons';
import { MarkPicker } from './MarkPicker';
import { MarkOf } from './Switcher';
import { archivedItems, deleteOutcome, iso, refusal, shortDate, shownWorkspace, sixMonthsAfter, workspaceName } from './model';

/** whether Settings shows the Workspace group (this computer has workspaces) */
export function useWorkspacesShown(bridge: WorkspacesBridge): boolean {
  useEffect(() => { void watchWorkspaces(bridge); }, [bridge]);
  return useWorkspacesUi((s) => s.loaded && s.items.length > 0);
}

/** the nav's group heading: the workspace's mark and name */
export function WorkspaceNavHeading({ bridge }: { bridge: WorkspacesBridge }) {
  useLang();
  const items = useWorkspacesUi((s) => s.items);
  const shown = shownWorkspace(items, bridge.useOnScreen());
  if (!shown) return null;
  return (
    <div className="lb-ws-nav-heading">
      <MarkOf bridge={bridge} w={shown} size={16} label="" />
      <span dir="auto">{workspaceName(shown)}</span>
    </div>
  );
}


function CopyRow({ kit, bridge, title, value, big }: { kit: WorkspacesKit; bridge: WorkspacesBridge; title: string; value: string; big?: boolean }) {
  const [copied, setCopied] = useState(false);
  return (
    <kit.SettingRow title={title} controlClassName="min-w-0">
      <bdi dir="ltr" className="lb-ws-copy-value selectable" data-big={big ? '' : undefined}>{value}</bdi>
      <kit.Button variant="secondary" size="xs" onClick={() => { bridge.copy(value); setCopied(true); setTimeout(() => setCopied(false), 1500); }}>
        <Copy size={13} />{copied ? t('labib.workspaces.invite.copied') : t('labib.workspaces.invite.copy')}
      </kit.Button>
    </kit.SettingRow>
  );
}

type Invite = MethodResult<'workspaces.invite'>;
type JoinRequest = MethodResult<'workspaces.requests'>['requests'][number];

/** a team admin's invite (asked for on demand: one code at a time per team) and the people asking to join */
function TeamAdmin({ kit, bridge, w }: { kit: WorkspacesKit; bridge: WorkspacesBridge; w: Workspace }) {
  const lang = useLang();
  const [invite, setInvite] = useState<Invite | null>(null);
  const [inviteBusy, setInviteBusy] = useState(false);
  const [requests, setRequests] = useState<JoinRequest[] | null>(null);
  const [answering, setAnswering] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    bridge.call('workspaces.requests', { id: w.id }).then((r) => { if (live) setRequests(r.requests); }, () => { if (live) setRequests([]); });
    return () => { live = false; };
  }, [bridge, w.id]);
  const show = async () => {
    setInviteBusy(true);
    try { setInvite(await bridge.call('workspaces.invite', { id: w.id })); } catch (e) { bridge.toast(refusal(e, workspaceName(w)), 'error'); }
    setInviteBusy(false);
  };
  const answer = async (r: JoinRequest, approve: boolean) => {
    setAnswering(r.id);
    try {
      await bridge.call('workspaces.answer', { id: w.id, requestId: r.id, approve });
      setRequests((list) => (list ?? []).filter((x) => x.id !== r.id));
      if (approve) bridge.toast(t('labib.workspaces.accepted', { who: iso(r.name || r.email) }), 'success');
    } catch (e) { bridge.toast(refusal(e, workspaceName(w)), 'error'); }
    setAnswering(null);
  };
  return (
    <>
      <kit.SettingsGroup title={t('labib.workspaces.invite')} description={t('labib.workspaces.inviteHint')}>
        {invite ? (
          <>
            <CopyRow kit={kit} bridge={bridge} title={t('labib.workspaces.invite.code')} value={invite.code} big />
            <CopyRow kit={kit} bridge={bridge} title={t('labib.workspaces.invite.link')} value={invite.link} />
            <kit.SettingRow title={t('labib.workspaces.invite.expires', { date: shortDate(invite.expiresAt, lang) })} />
          </>
        ) : (
          <kit.SettingRow title={t('labib.workspaces.invite.show')}>
            <kit.Button variant="secondary" size="sm" loading={inviteBusy} onClick={() => void show()}>{t('labib.workspaces.invite.show')}</kit.Button>
          </kit.SettingRow>
        )}
      </kit.SettingsGroup>
      <kit.SettingsGroup title={t('labib.workspaces.requests')} description={t('labib.workspaces.requests.seat')}>
        {requests === null ? (
          <kit.SettingRow title={<kit.Spinner size={14} className="lb-ws-muted" />} />
        ) : requests.length ? requests.map((r) => (
          <kit.SettingRow key={r.id} title={<bdi>{r.name || r.email}</bdi>} description={<>{r.name ? <bdi dir="ltr">{r.email}</bdi> : null}{r.name ? ' · ' : null}{t('labib.workspaces.requests.asked', { when: shortDate(r.at, lang) })}</>}>
            <kit.Button variant="ghost" size="sm" disabled={answering === r.id} onClick={() => void answer(r, false)}>{t('labib.workspaces.decline')}</kit.Button>
            <kit.Button variant="primary" size="sm" loading={answering === r.id} onClick={() => void answer(r, true)}>{t('labib.workspaces.accept')}</kit.Button>
          </kit.SettingRow>
        )) : (
          <kit.SettingRow title={<span className="lb-ws-none">{t('labib.workspaces.requests.none')}</span>} />
        )}
      </kit.SettingsGroup>
    </>
  );
}

export function WorkspaceGeneral({ kit, bridge }: { kit: WorkspacesKit; bridge: WorkspacesBridge }) {
  const lang = useLang();
  const items = useWorkspacesUi((s) => s.items);
  const on = bridge.useOnScreen();
  useEffect(() => { void watchWorkspaces(bridge); }, [bridge]);
  const w = shownWorkspace(items, on);
  const team = bridge.useTeam(w?.kind === 'team' ? w.team : undefined);
  const [draft, setDraft] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  // a different workspace on screen: the draft starts again
  useEffect(() => { setDraft(null); }, [w?.id]);
  if (!w) return null;

  const name = workspaceName(w);
  const value = draft ?? name;
  const dirty = draft !== null && draft.trim() !== name && draft.trim().length > 0;
  const save = async () => {
    if (!dirty) return;
    setSaving(true);
    try { await bridge.call('workspaces.update', { id: w.id, name: value.trim() }); setDraft(null); bridge.toast(t('labib.workspaces.saved'), 'success'); } catch (e) { bridge.toast(refusal(e, name), 'error'); }
    setSaving(false);
  };
  const setMark = async (mark: Mark) => {
    try { await bridge.call('workspaces.update', { id: w.id, mark }); } catch (e) { bridge.toast(refusal(e, name), 'error'); }
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    setUploading(true);
    try { const logo = await bridge.uploadLogo(f); await setMark({ colour: w.mark.colour, pattern: w.mark.pattern, logo }); } catch { bridge.toast(t('labib.workspaces.logo.failed'), 'error'); }
    setUploading(false);
    if (file.current) file.current.value = '';
  };
  const archived = archivedItems(items);
  const outcome = deleteOutcome(w);
  const kindKey = w.id === 'personal' ? 'personal' : w.kind === 'team' ? 'team' : 'local';

  return (
    <>
      <kit.SettingsGroup>
        <kit.SettingRow title={t('labib.workspaces.name')} description={t('labib.workspaces.nameHint')} controlClassName="lb-ws-name-field">
          <kit.Input dir="auto" maxLength={60} value={value} aria-label={t('labib.workspaces.name')} onChange={(e: { target: { value: string } }) => setDraft(e.target.value)} onKeyDown={(e: { key: string }) => { if (e.key === 'Enter') void save(); }} />
          {dirty ? <kit.Button variant="primary" size="sm" loading={saving} onClick={() => void save()}>{t('labib.workspaces.save')}</kit.Button> : null}
        </kit.SettingRow>
        <kit.SettingRow title={t('labib.workspaces.kind')} description={t(`labib.workspaces.kind.${kindKey}Hint`)}>
          <span className="lb-ws-value">{t(`labib.workspaces.kind.${kindKey}`)}</span>
        </kit.SettingRow>
        <kit.SettingRow title={t('labib.workspaces.who')}>
          {w.kind === 'team' ? (
            <>
              {team ? <span className="lb-ws-value">{tn('labib.workspaces.members', team.members)}</span> : null}
              {w.team ? <kit.Button variant="secondary" size="sm" onClick={() => bridge.openTeamMembers(w.team!)}>{t('labib.workspaces.teamMembers')}</kit.Button> : null}
            </>
          ) : <span className="lb-ws-value">{t('labib.workspaces.justYou')}</span>}
        </kit.SettingRow>
      </kit.SettingsGroup>

      <kit.SettingsGroup title={t('labib.workspaces.mark')} description={t('labib.workspaces.markHint')}>
        <div className="lb-ws-mark-card">
          <div className="lb-ws-mark-big">
            <MarkOf bridge={bridge} w={w} size={56} />
            <span dir="auto">{name}</span>
          </div>
          <div className="lb-ws-grow">
            <MarkPicker
              kit={kit}
              value={w.mark}
              onChange={(m) => void setMark(m)}
              others={items}
              exceptId={w.id}
              extra={(
                <>
                  <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" hidden onChange={(e) => void upload(e.target.files?.[0])} />
                  <kit.Button variant="secondary" size="sm" loading={uploading} onClick={() => file.current?.click()}><Upload size={14} />{t('labib.workspaces.logo.upload')}</kit.Button>
                  {w.mark.logo ? <kit.Button variant="ghost" size="sm" onClick={() => void setMark({ colour: w.mark.colour, pattern: w.mark.pattern })}>{t('labib.workspaces.logo.remove')}</kit.Button> : null}
                </>
              )}
            />
          </div>
        </div>
      </kit.SettingsGroup>

      <kit.SettingsGroup title={t('labib.workspaces.notifications')}>
        <kit.SettingRow title={t('labib.workspaces.mute')} description={t('labib.workspaces.muteHint')}>
          <kit.Switch checked={w.muted} label={t('labib.workspaces.mute')} onChange={(v) => void setMuted(bridge, w, v)} />
        </kit.SettingRow>
      </kit.SettingsGroup>

      {w.kind === 'team' && team?.admin ? <TeamAdmin kit={kit} bridge={bridge} w={w} /> : null}

      {archived.length ? (
        <kit.SettingsGroup title={t('labib.workspaces.archived')}>
          {archived.map((a) => (
            <kit.SettingRow
              key={a.id}
              title={<span className="lb-ws-row-title"><MarkOf bridge={bridge} w={a} size={18} label="" /><bdi>{workspaceName(a)}</bdi></span>}
              description={a.archivedAt ? t('labib.workspaces.archived.line', { date: shortDate(a.archivedAt, lang), purge: shortDate(sixMonthsAfter(a.usedAt && a.usedAt > a.archivedAt ? a.usedAt : a.archivedAt), lang) }) : undefined}
            >
              <kit.Button variant="secondary" size="sm" onClick={() => void bridge.call('workspaces.restore', { id: a.id }).then(() => bridge.toast(t('labib.workspaces.restored', { name: iso(workspaceName(a)) }), 'success'), (e: unknown) => bridge.toast(refusal(e, workspaceName(a)), 'error'))}>{t('labib.workspaces.restore')}</kit.Button>
            </kit.SettingRow>
          ))}
        </kit.SettingsGroup>
      ) : null}

      <kit.SettingsGroup title={t('labib.workspaces.danger')}>
        <kit.SettingRow title={t('labib.workspaces.delete')} description={outcome === 'forbidden' ? t('labib.workspaces.delete.personal') : t('labib.workspaces.delete.hint')}>
          <kit.Button variant="danger" size="sm" disabled={outcome === 'forbidden'} onClick={() => deleteWorkspace(bridge, w)}>{t('labib.workspaces.delete')}</kit.Button>
        </kit.SettingRow>
      </kit.SettingsGroup>
    </>
  );
}
