/**
 * Files the computer holds, on the phone: a picture the bot sent drawn inline, a file it sent opened in the app that
 * opens its kind. The bytes come through the connection's route (inside the encrypted channel; the computer answers
 * nothing else from the network) and are kept in the app's cache folder, so a picture loads once per session and an
 * Android app can open the file by its own URI.
 */
import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import type { FileAttachment } from '@appubot/protocol';
import { fetchFileBytes } from './app';
import { codedError } from '../core/conn';

const held = new Map<string, Promise<string>>();

/** A folder per file (by its id), so the file keeps its own name where another app sees it. */
function folder(id: string): Directory {
  const d = new Directory(Paths.cache, 'labib-files', id.replace(/[^A-Za-z0-9_-]/g, '_') || 'file');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

/** A name safe for the phone's file system that keeps the file's extension (an app picks the file up by it). */
export function safeName(name: string): string {
  return name.replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '').slice(-80) || 'file';
}

/** The file on the phone (fetched the first time): its `file://` URI. */
export function localFile(file: Pick<FileAttachment, 'id' | 'name' | 'url'>): Promise<string> {
  const key = `${file.id}|${file.url}`;
  let p = held.get(key);
  if (!p) {
    p = (async () => {
      const f = new File(folder(file.id), safeName(file.name));
      if (f.exists && (f.size ?? 0) > 0) return f.uri;
      const { bytes } = await fetchFileBytes(file);
      f.create({ overwrite: true });
      f.write(bytes);
      return f.uri;
    })();
    // a failure isn't kept: the next try fetches again
    p.catch(() => held.delete(key));
    held.set(key, p);
  }
  return p;
}

/** Opens a file the bot sent in the phone's app for its kind; where none previews it, the share sheet ("Open with…"). */
export async function openFile(file: Pick<FileAttachment, 'id' | 'name' | 'url' | 'mimeType'>): Promise<void> {
  const uri = await localFile(file);
  const f = new File(uri);
  try {
    if (await f.canPreview({ mimeType: file.mimeType || undefined })) {
      await f.preview({ mimeType: file.mimeType || undefined, title: file.name });
      return;
    }
  } catch { /* the share sheet then */ }
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: file.mimeType || undefined, dialogTitle: file.name });
  else throw codedError('no_opener');
}
