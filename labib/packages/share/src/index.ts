/**
 * Share links (pure parts): the public document and its headers, and the words. The core side is `./host`, the bots'
 * tools `./bridge`.
 */
export { PUBLIC_CSP, PUBLIC_HEADERS, footerHtml, messageDocument, publicDocument, siteFor } from './document';
export { BUSY, DONT_SHARE, GONE, MADE_WITH, SHARE, askShareText, dateText, daysText, isShare, langOf, type ShareLang } from './strings';
export { SHARE_TOOLS, SHARE_TOOL_NAMES, type ShareToolName } from './spec';
