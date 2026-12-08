/**
 * Share links (pure parts): the public document and its headers, and the words. The core side is `./host`, the bots'
 * tools `./bridge`.
 */
export { PUBLIC_CSP, PUBLIC_HEADERS, footerHtml, messageDocument, pagePreview, publicDocument, siteFor } from './document';
export { BUSY, DONT_SHARE, GONE, MADE_WITH, SHARE, SHARE_ERRORS, askShareText, dateText, dateTimeText, daysText, isShare, langOf, type ShareErrorCode, type ShareLang } from './strings';
export { SHARE_TOOLS, SHARE_TOOL_NAMES, type ShareToolName } from './spec';
export { AGENT_PAGE_CSP, AGENT_PAGE_HEADERS, AGENT_PAGE_WORDS, AUTO_MODE_WORDS, agentCardOf, agentDocument, agentPackageHeaders, readerLang, type AgentCard } from './agentPage';
