// LABIB: workspaces in the window (@labib/ui/workspaces): the switcher at the top of the chats panel beside the icon rail and
// Settings › Workspace, drawn with the app's own controls and reaching the app through this bridge. The calls go to this
// computer's own gateway, which keeps the registry whichever computer is on screen; a team workspace opens as that
// team's cloud computer through the app's computer switch (the core doesn't restart).
import { useMemo } from 'react';
import {
  WorkspaceGeneral, WorkspaceNavHeading, WorkspaceSwitcher, useWorkspacesShown, type WorkspacesBridge, type WorkspacesKit,
} from '@labib/ui/workspaces';
import { Button, Dialog, Input, Menu, Spinner, Switch, Tooltip } from '../../components/ui';
import { SettingRow, SettingsGroup } from '../settings/sections/shared';
import { localGateway } from '../../lib/gateway';
import { confirm } from '../../lib/actions';
import { native } from '../../lib/native';
import { pushToast, ui } from '../../lib/store';
import { switchComputer, useCloudLink } from '../cloud/cloudClient';
import { paywallStart, useCloud } from '../cloud/cloudAccount';
import { canConfirmEmail, openConfirmEmail } from '../cloud/emailAsk';
import { hasPersonalPlan } from '../cloud/cloudView';
import { accountPlan } from '../../components/layout/accountMenu';
import { BILLING_PLANS_TITLE, settingAnchorId } from '../settings/nav';
import { IS_WEB } from '../../lib/platform'; // LABIB

const PREVIEW = import.meta.env.VITE_APPUBOT_MOCK === '1';

export const workspacesBridge: WorkspacesBridge = {
  call: (method, params) => localGateway().call(method, params),
  onUpdated: (fn) => localGateway().onAny((event, payload) => {
    if (event === 'workspaces.updated') fn((payload as { items: Parameters<typeof fn>[0] }).items);
  }),
  useOnScreen: () => {
    const cloud = useCloudLink((s) => s.computer === 'cloud');
    const team = useCloudLink((s) => s.team);
    return useMemo(() => (team ? { cloud, team } : { cloud }), [cloud, team]);
  },
  usePlan: () => {
    const view = useCloud((s) => s.view);
    return useMemo(() => ({
      name: accountPlan(view).name,
      paid: hasPersonalPlan(view) || !!(view?.signedIn && view.teams?.some((t) => t.team.plan)),
    }), [view]);
  },
  useTeam: (team) => {
    const entry = useCloud((s) => (team ? s.view?.teams?.find((t) => t.team.id === team) : undefined));
    return useMemo(() => (entry ? { name: entry.team.name, members: entry.team.members, admin: entry.team.canManage } : undefined), [entry]);
  },
  openTeam: (team) => switchComputer('cloud', team),
  openLocal: () => switchComputer(IS_WEB ? 'cloud' : 'local'), // LABIB: on the web, the person's own is their cloud computer
  // Settings › Plan as the account menu's Upgrade opens it
  openPlan: () => {
    paywallStart.kind = 'work';
    ui.openSettings('billing', settingAnchorId(BILLING_PLANS_TITLE));
  },
  openTeamMembers: () => ui.openSettings('team'),
  openSettings: () => ui.openSettings('workspace'),
  openUrl: (url) => { void native().openExternal(url); },
  copy: (text) => { void navigator.clipboard?.writeText(text).catch(() => {}); },
  toast: (title, level = 'info', body) => { pushToast({ title, level, ...(body ? { body } : {}) }); },
  confirm,
  reloadsOnSwitch: !PREVIEW,
  confirmEmail: { can: canConfirmEmail, open: openConfirmEmail },
};

const SETTINGS_KIT: WorkspacesKit = { Menu, Dialog, Button, Input, Switch, Tooltip, Spinner, SettingsGroup, SettingRow };

/**
 * The switcher at the top of the chats panel beside the icon rail (findings #72, #73): a full-width button with the
 * shown workspace's name ("Personal") and a chevron, and no picture of the workspace (finding #75); the rail's top is
 * Labib's mark.
 */
export function WorkspacePanelSlot({ hidden = false }: { hidden?: boolean }) {
  // hidden (the chats panel closed): no button, but a join link's dialog and the switching moment still show
  return <WorkspaceSwitcher kit={SETTINGS_KIT} bridge={workspacesBridge} layout={hidden ? 'hidden' : 'panel'} />;
}

/** Settings › Workspace › General */
export function WorkspaceSettingsSection() {
  return <WorkspaceGeneral kit={SETTINGS_KIT} bridge={workspacesBridge} />;
}

/** the nav's Workspace heading: the shown workspace's name */
export function WorkspaceSettingsHeading() {
  return <WorkspaceNavHeading bridge={workspacesBridge} />;
}

/** whether Settings has the Workspace group (this computer keeps workspaces) */
export function useWorkspaceSettingsShown(): boolean {
  return useWorkspacesShown(workspacesBridge);
}
