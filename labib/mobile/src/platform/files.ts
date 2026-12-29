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

export interface CachedLocalFile {
  id: string;
  name: string;
  uri: string;
  size: number;
  modifiedAt: number;
}

const held = new Map<string, Promise<string>>();

/** Root cache directory holding downloaded files from agents. */
function rootFolder(): Directory {
  const d = new Directory(Paths.cache, 'labib-files');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

/** A folder per file (by its id), so the file keeps its own name where another app sees it. */
function folder(id: string): Directory {
  const d = new Directory(rootFolder(), id.replace(/[^A-Za-z0-9_-]/g, '_') || 'file');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

/** A name safe for the phone's file system that keeps the file's extension (an app picks the file up by it). */
export function safeName(name: string): string {
  return name.replace(/[^\p{L}\p{N}._ -]/gu, '_').replace(/^\.+/, '').slice(-80) || 'file';
}

/** Returns the local `file://` URI immediately if already downloaded on the phone, else null (never hits the network). */
export function cachedLocalUri(file: Pick<FileAttachment, 'id' | 'name'>): string | null {
  try {
    const f = new File(folder(file.id), safeName(file.name));
    return f.exists && (f.size ?? 0) > 0 ? f.uri : null;
  } catch {
    return null;
  }
}

/** Lists files already cached locally on this phone, newest first (works completely offline). */
export function listLocalFiles(): CachedLocalFile[] {
  const out: CachedLocalFile[] = [];
  try {
    const root = rootFolder();
    for (const sub of root.list()) {
      if (!(sub instanceof Directory)) continue;
      for (const entry of sub.list()) {
        if (!(entry instanceof File)) continue;
        const size = entry.size ?? 0;
        if (size <= 0) continue;
        out.push({
          id: sub.name,
          name: entry.name,
          uri: entry.uri,
          size,
          modifiedAt: entry.modificationTime ?? 0,
        });
      }
    }
  } catch {
    /* empty when storage is unavailable */
  }
  return out.sort((a, b) => b.modifiedAt - a.modifiedAt || a.name.localeCompare(b.name));
}

/** Opens a file already cached on the phone by its URI (works completely offline). */
export async function openLocalUri(uri: string, name: string, mimeType?: string): Promise<void> {
  const f = new File(uri);
  try {
    if (await f.canPreview({ mimeType: mimeType || undefined })) {
      await f.preview({ mimeType: mimeType || undefined, title: name });
      return;
    }
  } catch { /* the share sheet then */ }
  if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: mimeType || undefined, dialogTitle: name });
  else throw codedError('no_opener');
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
  await openLocalUri(uri, file.name, file.mimeType);
}
