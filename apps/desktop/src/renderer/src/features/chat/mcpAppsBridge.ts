// LABIB: MCP Apps (labib/packages/mcp-apps, the card in @labib/ui): what a connector's app card needs of the window,
// from the window's own parts: the core's `mcpApps.*` methods, the gateway's address (a chat of another computer has
// none here, so its apps show as their words), the person's browser for links, and the chat's scheme.
import type { McpAppsBridge } from '@labib/ui/McpAppCard';
import { localGatewayUrl, rpc } from '../../lib/gateway';
import { native } from '../../lib/native';
import { useIsDark } from '../../lib/theme';

export const mcpAppsBridge: McpAppsBridge = {
  view: (appId) => rpc('mcpApps.view', { appId }),
  call: (appId, name, args) => rpc('mcpApps.call', { appId, name, arguments: args }),
  message: async (appId, content) => { await rpc('mcpApps.message', { appId, content }); },
  permission: async (appId, grant) => (await rpc('mcpApps.permission', { appId, ...(grant ? { grant: true } : {}) })).allowed,
  openLink: (url) => native().openExternal(url),
  frameUrl: (path) => localGatewayUrl(path),
  useDark: useIsDark,
  get hostInfo() { return { name: 'Labib', version: native().version || '0' }; },
};
