import { SITE } from '@labib/brand';

declare const __LABIB_API__: string | undefined;

/** the account server (a build for a local one sets `LABIB_API`, see README.md) */
export const API: string = (typeof __LABIB_API__ === 'string' && __LABIB_API__) || SITE.api;

export const PANEL_PORT = 'labib-panel';
export const PANEL_PAGE = 'panel.html';
export const MIC_PAGE = 'mic.html';

/** the panel's own bounds: what one browser may share at once */
export const MAX_SHARED_TABS = 20;
