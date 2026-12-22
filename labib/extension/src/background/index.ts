/** The service worker. Listeners are set in the first turn, as Chrome asks; each waits until what was kept is read. */
import { z } from 'zod';
import type { FromTab } from '../shared/types';
import { App } from './app';
import { holdDownload } from './downloads';
import { lockStorage } from './storage';

// zod writes its own parsers with `new Function` where it may; an extension's pages may not
z.config({ jitless: true });

const app = new App();
const ready = lockStorage().then(() => app.start());
const then = (f: () => unknown): void => { void ready.then(f); };

chrome.runtime.onInstalled.addListener(() => { void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }); });
chrome.runtime.onStartup.addListener(() => { void chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }); });
chrome.runtime.onConnect.addListener((port) => then(() => app.onConnect(port)));
chrome.runtime.onMessage.addListener((m: FromTab, sender, reply) => { then(() => reply(app.onMessage(m, sender))); return true; });
chrome.tabs.onUpdated.addListener((id, change, tab) => then(() => app.sharing.onUpdated(id, change, tab)));
chrome.tabs.onRemoved.addListener((id) => then(() => app.sharing.onRemoved(id)));
chrome.tabs.onReplaced.addListener((added, removed) => then(() => app.sharing.onReplaced(added, removed)));
chrome.downloads.onCreated.addListener((item) => then(() => (item.state === 'interrupted' || Date.now() - new Date(item.startTime).getTime() > 60_000 ? undefined : holdDownload(item, app.sharing, app.gate))));
chrome.permissions.onRemoved.addListener((p) => then(() => app.onAccessRemoved(p.origins ?? [])));
chrome.debugger.onEvent.addListener((from, method, params) => then(() => app.debug.onEvent(from.tabId, method, params)));
chrome.debugger.onDetach.addListener((from, reason) => then(() => app.debug.onDetach(from.tabId, reason)));
chrome.alarms.onAlarm.addListener((a) => then(() => app.onAlarm(a.name)));
self.addEventListener('online', () => then(() => app.onOnline()));
