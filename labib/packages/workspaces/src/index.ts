/**
 * Workspaces on one computer (BACKLOG §2, contract 2A): the core-free part. The registry (`workspaces.json`), the
 * paths of each workspace, the marks, the delete, archive and purge rules, the plan gate, and the hand-over of the
 * computer's own state between workspaces. The core's host is `@labib/workspaces/host`, the in-process switch
 * `@labib/workspaces/switcher`, and the desktop app's side `@labib/workspaces/electron`.
 */
export * from './marks';
export * from './registry';
export * from './paths';
export * from './rules';
export * from './plan';
export * from './carry';
export * from './teams';
export * from './links';
export * from './importNotes';
