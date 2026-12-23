/**
 * @labib/webmcp: a bot opens a web page in a Labib window and uses the tools the page offers (WebMCP) instead of
 * clicking through it.
 *  - `WEB_TOOLS` (./spec.ts): the bot's tools; `@labib/webmcp/bridge` puts them on AppuBot's MCP bridge.
 *  - `createWebMcpHost` (./host.ts): what the main process runs for `agent.web` (no Electron in it).
 *  - `@labib/webmcp/electron`: the browser windows, given to the host on the desktop.
 *  - `installWebMcp` / `preloadSource` (./page.ts): the page's side, in the window.
 *  - the page tools on any page: `pageTools` (./outline.ts, in the page's isolated world), `runAction` (./act.ts) and
 *    what the bot reads of them (./readout.ts).
 * The core's side is small and marked `// LABIB:` (docs/UPSTREAM.md): `CoreDeps.web` and the `agent.web` method.
 */
export * from './spec';
export { createWebMcpHost, answerText, normalizeUrl, type CallerContext, type CallOutcome, type TabInfo, type WebBrowser, type WebBounds, type WebCore, type WebMcpHostApi, type WebMcpHostOptions, type WebNavAction, type WebTabView } from './host';
export { validate, describeInputs, jsonType, type JsonSchema } from './schema';
export { readTool, readTools, MAX_TOOLS, TOOL_NAME, type PageTool, type PageToolAnnotations } from './registry';
export { SiteGrants, siteOf, type Decision } from './permissions';
export { installWebMcp, preloadSource, type PageApi } from './page';
export { pageTools, pageToolsCode, PAGE_TOOLS_WORLD, type OutlineItem, type PageRead, type PageOp, type OpAnswer, type SecretKind, type ElementLook } from './outline';
export { runAction, type PageDriver, type PageAction, type ActOutcome } from './act';
export { redactUrl, isSecretName, REDACTED } from './redact';
export { formatRead, outlineLine, secretRefusal, staleRef, stripBidi, MATERIAL_LINE } from './readout';
export { askActText, type PageAct, askSiteText, isAllow, langOf, windowTitle, needsYouTitle, ALLOW, DONT_ALLOW, type WebLang } from './strings';
