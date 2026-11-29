/**
 * `@labib/mcp-apps`: MCP Apps (the `io.modelcontextprotocol/ui` extension) on Labib's side. This entry has what any
 * client may use, with no Node and no DOM: the specification's names and shapes (spec.ts), the view's sandbox
 * (csp.ts), the host's side of the view's JSON-RPC (session.ts) and the theme variables (theme.ts).
 * `@labib/mcp-apps/host` is the main process's part (reading resources, serving them, the permission gate).
 */
export * from './spec';
export * from './csp';
export * from './session';
export * from './gate';
export * from './theme';
