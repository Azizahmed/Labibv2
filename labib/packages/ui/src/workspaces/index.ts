/** Workspaces in the window: the switcher at the top of the sidebar, its dialogs, and Settings › Workspace. */
export { WorkspaceSwitcher, NewWorkspaceDialog, JoinDialog, SwitchingMoment } from './Switcher';
export { WorkspaceGeneral, WorkspaceNavHeading, useWorkspacesShown } from './Settings';
export { createWorkspace, deleteWorkspace, joinWorkspace, pickWorkspace, setMuted } from './actions';
export * from './host';
export * from './model';
