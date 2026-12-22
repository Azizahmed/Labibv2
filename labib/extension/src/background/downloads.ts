/**
 * The second lock on downloads. The first is the step itself (a link that saves, a file's address, a button that says
 * so). A page can still start one from a button that says something else: one that begins while an agent acts in a
 * shared tab is held until the person decides, and thrown away when they say no.
 */
import type { Gate } from './gate';
import type { Sharing } from './sharing';

type Item = Pick<chrome.downloads.DownloadItem, 'id' | 'url' | 'filename'> & { referrer?: string; finalUrl?: string };

export async function holdDownload(item: Item, sharing: Sharing, gate: Gate): Promise<'not-ours' | 'allowed' | 'refused'> {
  const by = sharing.downloader(item.referrer || item.finalUrl || item.url);
  if (!by) return 'not-ours';
  if (by.allowed) return 'allowed';
  await chrome.downloads.pause(item.id).catch(() => undefined);
  const name = item.filename.split(/[\\/]/).pop() || (() => { try { return decodeURIComponent(new URL(item.url).pathname.split('/').pop() || new URL(item.url).host); } catch { return 'file'; } })();
  let yes = false;
  try { yes = (await gate.ask({ kind: 'sensitive', what: 'download', label: name.slice(0, 160), tabId: by.tabId, botId: by.botId, botName: by.botName, site: by.site }, by.signal)) === 'once'; } catch { yes = false; }
  if (yes) { await chrome.downloads.resume(item.id).catch(() => undefined); return 'allowed'; }
  await chrome.downloads.cancel(item.id).catch(() => undefined);
  // one small enough to finish before it was held
  await chrome.downloads.removeFile(item.id).catch(() => undefined);
  await chrome.downloads.erase({ id: item.id }).catch(() => undefined);
  return 'refused';
}
