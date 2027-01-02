/**
 * A remote computer's files in this window (your AppuBot computer, a team's: whichever is on screen): thumbnails and
 * players from main's cache, Open (brought here, then opened in its own Mac app) and Download (into Downloads, shown
 * in Finder). The pure part is remoteFileCore.ts; main's cache is electron/remoteFiles.ts (`native().remoteFile`).
 *
 * The bytes come through the computer's end-to-end channel: the same `directSession` the cloud client runs on (one per
 * computer, so no second connection) with its device token, `GET /files/:id` (the phone's way).
 * A main older than this window (a dev reload) has no cache: the bytes stay here and Open/Download let the browser
 * engine save them.
 */
import { create } from 'zustand';
import { useEffect, useMemo, type RefObject } from 'react';
import { GatewayClient, cloudDirectUrl, directSession } from '@appubot/client';
import { fromBase64Url, type CloudConnection, type FileAttachment } from '@appubot/protocol';
import { cloudGateway, errorMessage, fileUrl } from '../../lib/gateway';
import { native } from '../../lib/native';
import { pushToast } from '../../lib/store';
import { cloudClientReady, cloudFileBlob, useCloudLink } from './cloudClient';
import { cloudConnection, useCloud } from './cloudAccount';
import { forgetLegacyPages } from './remotePages';
import { RemoteFileLoader, THUMB_EDGE, computerKey, lostComputers, previewable, refKey, remoteRef, type RemoteFileDeps, type RemoteProgress, type RemoteRef } from './remoteFileCore';
import { forgetShown } from '../../lib/imageCache';
import { t as lo } from '../../lib/i18n'; // LABIB: in the interface's language (labib.lo.*)
import { IS_WEB } from '../../lib/platform'; // LABIB
import { inertType } from './webRules'; // LABIB
import { useGallery } from '../chat/imageGallery'; // LABIB
import { PreviewLine, type Claim, type Near } from './previewLine'; // LABIB
import { watchNear } from './nearScreen'; // LABIB

export { progressLabel } from './remoteFileCore';

interface RemoteFilesState {
  /** files on their way, by `refKey` */
  progress: Record<string, RemoteProgress>;
  /** blob: URLs of pictures and clips shown, by `refKey` */
  srcs: Record<string, string>;
}
export const useRemoteFiles = create<RemoteFilesState>()(() => ({ progress: {}, srcs: {} }));

/** the team behind each cache name (`computerKey` folds a team id into a file-safe name) */
const teams = new Map<string, string | undefined>();
const teamOf = (ref: RemoteRef): string | undefined => teams.get(ref.computer);

/** The remote computer on screen as a cache name (null while this Mac is). */
export function remoteComputer(): string | null {
  const l = useCloudLink.getState();
  if (l.computer !== 'cloud') return null;
  const key = computerKey(l.team);
  teams.set(key, l.team);
  return key;
}
/** The same, as a hook (the cards' Reveal becomes Download on a remote computer). */
export function useRemoteComputer(): string | null {
  const computer = useCloudLink((s) => s.computer);
  const team = useCloudLink((s) => s.team);
  return useMemo(() => {
    if (computer !== 'cloud') return null;
    const key = computerKey(team);
    teams.set(key, team);
    return key;
  }, [computer, team]);
}

/** The dev mock's cloud is a stand-in client with no channel. */
const mock = (): boolean => import.meta.env.VITE_APPUBOT_MOCK === '1';

/** each computer's connection (token, address, key), read from this Mac's core at most once a minute */
const connections = new Map<string, { at: number; info: Promise<CloudConnection | null> }>();
function connectionOf(team: string | undefined): Promise<CloudConnection | null> {
  const k = team ?? '';
  const have = connections.get(k);
  if (have && Date.now() - have.at < 60_000) return have.info;
  const info = cloudConnection(team).catch(() => null);
  connections.set(k, { at: Date.now(), info });
  return info;
}

/** the client on screen is that computer's */
const onScreen = (ref: RemoteRef): boolean => {
  const l = useCloudLink.getState();
  return l.computer === 'cloud' && computerKey(l.team) === ref.computer;
};

const deps: Omit<RemoteFileDeps, 'disk'> = {
  connected: () => cloudGateway()?.state === 'connected',
  wake: async () => {
    const l = useCloudLink.getState();
    await cloudClientReady(l.team);
  },
  // LABIB: small copies for the tiles, when the computer makes them, are asked for here and in `showPreview`
  fetchBytes: async (ref, onProgress, signal) => {
    const client = cloudGateway();
    if (mock() || (client && !(client instanceof GatewayClient))) {
      if (!client) throw new Error('Your Labib computer isn’t connected');
      return new Uint8Array(await (await cloudFileBlob(client, ref)).arrayBuffer());
    }
    const info = await connectionOf(teamOf(ref));
    const macKey = info ? fromBase64Url(info.key) : null;
    if (!info || !macKey || macKey.length !== 32) throw new Error('Your Labib computer isn’t ready to connect yet.');
    const session = directSession({ url: cloudDirectUrl(info.publicUrl), macKey, cloud: true });
    const res = await session.request(
      { method: 'GET', path: `/files/${encodeURIComponent(ref.id)}?download=1`, headers: { authorization: `Bearer ${info.token}` } },
      undefined, { onProgress, ...(signal ? { signal } : {}) }, // LABIB: signal
    );
    if (res.status === 404) throw new Error('That file isn’t on the computer any more.');
    if (res.status !== 200) throw new Error(`The download failed (${res.status}).`);
    return res.body;
  },
  onProgress: (key, p) => {
    useRemoteFiles.setState((s) => {
      const progress = { ...s.progress };
      if (p) progress[key] = p; else delete progress[key];
      return { progress };
    });
    line.look(); // LABIB: one that has been heard from may give up its place
  },
};

/** main's cache, where this main has one (read on every use: absent until main is restarted after an update) */
function disk(): RemoteFileDeps['disk'] {
  const rf = native().remoteFile;
  if (typeof rf !== 'function') return null;
  return {
    cached: async (ref) => (await rf({ op: 'cached', ref })) as string | null,
    read: async (ref) => {
      const b = await rf({ op: 'read', ref });
      return b instanceof Uint8Array ? b : null;
    },
    save: async (ref, bytes) => (await rf({ op: 'save', ref, bytes })) as string,
  };
}
/**
 * A picture made at most THUMB_EDGE on its long edge (a JPEG stays a JPEG, anything else a WebP, keeping its alpha),
 * its shape noted for the chat's boxes; null when it is that small already (it is its own thumbnail).
 */
async function makeThumb(bytes: Uint8Array, mimeType: string): Promise<Uint8Array | null> {
  if (typeof createImageBitmap !== 'function' || typeof OffscreenCanvas === 'undefined') return null;
  const bmp = await createImageBitmap(new Blob([new Uint8Array(bytes)], { type: mimeType }));
  try {
    const long = Math.max(bmp.width, bmp.height);
    if (long <= THUMB_EDGE && bytes.length <= 600_000) return null;
    const scale = Math.min(1, THUMB_EDGE / long);
    const w = Math.max(1, Math.round(bmp.width * scale));
    const h = Math.max(1, Math.round(bmp.height * scale));
    const canvas = new OffscreenCanvas(w, h);
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bmp, 0, 0, w, h);
    const blob = await canvas.convertToBlob({ type: /jpe?g/i.test(mimeType) ? 'image/jpeg' : 'image/webp', quality: 0.85 });
    const out = new Uint8Array(await blob.arrayBuffer());
    return out.length < bytes.length ? out : null;
  } finally {
    bmp.close();
  }
}

const loader = new RemoteFileLoader({ ...deps, makeThumb, get disk() { return disk(); } });

/* ---------- thumbnails and players ---------- */

const SRCS_MAX = 300;
/** LABIB: and at most this many bytes of them: they are whole files where no small copy is kept (the web) */
const SRCS_BYTES = 128 * 1024 * 1024;
const sizes = new Map<string, number>();
/** LABIB: pictures being looked for on this computer first */
const looking = new Set<string>();
/** when a preview last failed (tried again after a while or when the computer connects) */
const failedAt = new Map<string, number>();
const RETRY_MS = 30_000;

function showBytes(key: string, bytes: Uint8Array, mimeType: string): void {
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: IS_WEB ? inertType(mimeType) : mimeType })); // LABIB: webRules.ts
  useRemoteFiles.setState((s) => {
    const srcs = { ...s.srcs, [key]: url };
    const dropped = new Set<string>();
    // LABIB: the oldest first until both limits hold, never one a place near the screen shows, and none under an open gallery
    sizes.set(key, bytes.length);
    let total = 0;
    let count = 0;
    for (const k of Object.keys(srcs)) { total += sizes.get(k) ?? 0; count += 1; }
    for (const k of useGallery.getState().gallery ? [] : Object.keys(srcs)) {
      if (count <= SRCS_MAX && total <= SRCS_BYTES) break;
      if (k === key || line.near(k)) continue;
      total -= sizes.get(k) ?? 0;
      count -= 1;
      URL.revokeObjectURL(srcs[k]!);
      dropped.add(srcs[k]!);
      delete srcs[k];
      sizes.delete(k);
    }
    if (dropped.size) forgetShown((src) => dropped.has(src));
    return { srcs };
  });
}

// LABIB: pictures come over a few at a time, only for places near the screen (previewLine.ts, nearScreen.ts)
/** not shown yet, and not failed a moment ago */
function missing(key: string): boolean {
  if (useRemoteFiles.getState().srcs[key]) return false;
  const failed = failedAt.get(key);
  return !failed || Date.now() - failed >= RETRY_MS;
}
const line = new PreviewLine({
  // only for the computer on screen, while it is up: one left behind by a switch asks for nothing
  needed: (key) => missing(key) && !looking.has(key) && deps.connected() && !!remoteComputer() && key.startsWith(`${remoteComputer()}:`),
  // never before its first bytes: stopping a request the computer hasn't answered for 2 s closes the whole connection
  stoppable: (key) => {
    const p = useRemoteFiles.getState().progress[key];
    return p?.phase === 'downloading' && !!p.received && (!p.total || p.received < p.total / 2);
  },
});

/** Brings a picture over in its turn and shows it. Rejects only when the connection went, so the line rests. */
async function showPreview(ref: RemoteRef, mimeType: string, signal: AbortSignal): Promise<void> {
  const key = refKey(ref);
  try {
    const p = await loader.show(ref, mimeType, signal);
    if (p && !signal.aborted && !useRemoteFiles.getState().srcs[key]) showBytes(key, p.bytes, p.mimeType);
  } catch (e) {
    if (signal.aborted) return;
    failedAt.set(key, Date.now());
    console.warn('[cloud] preview', ref.id, errorMessage(e));
    if ((e as { code?: unknown } | null)?.code === 'closed') throw e;
  }
}

/** Shows a picture this computer already has at once, else puts it in the line. */
function wantPreview(ref: RemoteRef, mimeType: string): void {
  const key = refKey(ref);
  if (!line.near(key) || !missing(key) || looking.has(key)) return;
  looking.add(key);
  void loader.kept(ref, mimeType)
    .then((p) => { if (p && !useRemoteFiles.getState().srcs[key]) showBytes(key, p.bytes, p.mimeType); })
    .catch(() => undefined)
    .finally(() => { looking.delete(key); line.again(key); });
}

/** A place on the page that shows the picture. */
function claimPreview(ref: RemoteRef, mimeType: string): Claim {
  const claim = line.claim(refKey(ref), (signal) => showPreview(ref, mimeType, signal));
  return { ...claim, near: (n: Near) => { claim.near(n); if (n) wantPreview(ref, mimeType); } };
}

// a computer coming up (woken, reconnected) tries what couldn't be shown before
useCloudLink.subscribe((s, prev) => { if (s.conn === 'connected' && prev.conn !== 'connected') failedAt.clear(); });

/**
 * A file's picture or player source in the chat. This Mac's: its gateway URL as before. A remote computer's: from
 * main's cache, else fetched while the computer is up (never woken for it); '' until then.
 * LABIB: `where`: the element that shows it (fetched once that nears the screen), 'now' for one the person opened (it
 * never waits), or nothing for one always in view.
 */
export function useFileSrc(file: Partial<Pick<FileAttachment, 'id' | 'name' | 'size'>> & Pick<FileAttachment, 'url' | 'mimeType'>, where?: RefObject<Element | null> | 'now'): string {
  const computer = useRemoteComputer();
  const conn = useCloudLink((s) => s.conn);
  const ref = useMemo(() => (computer && !mock() ? remoteRef(computer, file) : null), [computer, file.id, file.url, file.name, file.size]); // eslint-disable-line react-hooks/exhaustive-deps
  const key = ref ? refKey(ref) : null;
  const src = useRemoteFiles((s) => (key ? s.srcs[key] : undefined));
  const show = !!ref && previewable(file);
  // LABIB: the place keeps its claim while it is drawn, so what it shows is never dropped from under it
  useEffect(() => {
    if (!ref || !show) return;
    const claim = claimPreview(ref, file.mimeType);
    let stop: (() => void) | undefined;
    if (where && where !== 'now' && where.current) stop = watchNear(where.current, claim.near);
    else claim.near(where === 'now' ? 3 : 2);
    return () => { stop?.(); claim.end(); };
  }, [key, show, where]); // eslint-disable-line react-hooks/exhaustive-deps
  // LABIB: asked again when the computer connects
  useEffect(() => {
    if (ref && show && !src) wantPreview(ref, file.mimeType);
  }, [key, show, src, conn]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!ref) return /^(data:|blob:|https?:)/.test(file.url) || computer === null || mock() ? fileUrl(file) : '';
  return src ?? '';
}

/** A file's progress while it comes over ("Waking…", "Downloading 45%"), for its card. */
export function useFileProgress(file: Partial<Pick<FileAttachment, 'id' | 'url'>>): RemoteProgress | null {
  const computer = useRemoteComputer();
  const ref = computer ? remoteRef(computer, { ...file, name: '' }) : null;
  return useRemoteFiles((s) => (ref ? s.progress[refKey(ref)] ?? null : null));
}

/* ---------- Open and Download ---------- */

/** The browser engine saves bytes where main can't (it asks where). */
export function browserSave(bytes: Uint8Array, name: string, mimeType?: string): void {
  const href = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: IS_WEB ? inertType(mimeType ?? '') : mimeType ?? '' })); // LABIB: webRules.ts
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

function refFor(file: Partial<Pick<FileAttachment, 'id' | 'url' | 'size'>> & { name: string }): RemoteRef | null {
  const computer = remoteComputer();
  return computer ? remoteRef(computer, file) : null;
}

async function bring(ref: RemoteRef): Promise<{ path?: string; bytes?: Uint8Array }> {
  // the person asked: a sleeping computer on screen is woken for it (another one's channel wakes it by itself)
  return loader.bring(ref, { wake: onScreen(ref) });
}

/** Open on a remote computer: brought to this Mac (progress on its card), then opened in its own app. */
export async function openRemoteFile(file: Partial<Pick<FileAttachment, 'id' | 'url' | 'size' | 'mimeType'>> & { name: string }): Promise<void> {
  const ref = refFor(file);
  if (!ref) return;
  try {
    const got = await bring(ref);
    const rf = native().remoteFile;
    if (got.path && typeof rf === 'function') await rf({ op: 'open', ref });
    else if (got.bytes) browserSave(got.bytes, ref.name, file.mimeType);
  } catch (e) {
    pushToast({ level: 'error', title: lo('labib.lo.chat.openNamedFailed', { name: file.name }), body: errorMessage(e) });
  }
}

/** A file's bytes: from this computer's gateway, or brought over from the remote computer on screen. Throws when it can't. */
export async function fileBytes(file: Partial<Pick<FileAttachment, 'id' | 'size'>> & Pick<FileAttachment, 'url' | 'name'>): Promise<Uint8Array> {
  const ref = refFor(file);
  if (!ref) {
    const res = await fetch(fileUrl(file));
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return new Uint8Array(await res.arrayBuffer());
  }
  const got = await bring(ref);
  if (got.bytes) return got.bytes;
  if (got.path) {
    const rf = native().remoteFile;
    if (typeof rf === 'function') {
      const b = await rf({ op: 'read', ref });
      if (b instanceof Uint8Array) return b;
    }
  }
  throw new Error(lo('labib.lo.chat.openNamedFailed', { name: file.name }));
}

/** Save a remote computer's file quietly to Downloads without opening Finder (bulk download). */
export async function saveRemoteFile(file: Partial<Pick<FileAttachment, 'id' | 'url' | 'size' | 'mimeType'>> & { name: string }): Promise<string | null> {
  const ref = refFor(file);
  if (!ref) throw new Error(lo('labib.lo.chat.openNamedFailed', { name: file.name }));
  const got = await bring(ref);
  const rf = native().remoteFile;
  if (got.path && typeof rf === 'function') return (await rf({ op: 'download', ref })) as string;
  if (got.bytes) browserSave(got.bytes, ref.name, file.mimeType);
  return null;
}

/** Download on a remote computer: brought to this Mac, put in Downloads and shown there in Finder. */
export async function downloadRemoteFile(file: Partial<Pick<FileAttachment, 'id' | 'url' | 'size' | 'mimeType'>> & { name: string }): Promise<void> {
  const ref = refFor(file);
  if (!ref) return;
  try {
    const got = await bring(ref);
    const rf = native().remoteFile;
    if (got.path && typeof rf === 'function') await rf({ op: 'download', ref });
    else if (got.bytes) browserSave(got.bytes, ref.name, file.mimeType);
  } catch (e) {
    pushToast({ level: 'error', title: lo('labib.lo.chat.downloadNamedFailed', { name: file.name }), body: errorMessage(e) });
  }
}

/* ---------- forgetting ---------- */

// signed out, or off a team: that computer's copies leave this Mac (and the window's pictures of them)
useCloud.subscribe((s, prev) => {
  const lost = lostComputers(prev.view, s.view);
  if (lost !== 'all' && !lost.length) return;
  const rf = native().remoteFile;
  if (typeof rf === 'function') {
    for (const computer of lost === 'all' ? [undefined] : lost) void rf({ op: 'forget', ...(computer ? { computer } : {}) }).catch(() => undefined);
  }
  if (lost === 'all') connections.clear();
  for (const computer of lost === 'all' ? [undefined] : lost) forgetLegacyPages(computer);
  useRemoteFiles.setState((st) => {
    const srcs = { ...st.srcs };
    for (const k of Object.keys(srcs)) {
      if (lost === 'all' || lost.some((c) => k.startsWith(`${c}:`))) { URL.revokeObjectURL(srcs[k]!); const gone = srcs[k]!; forgetShown((src) => src === gone); delete srcs[k]; }
    }
    return { srcs };
  });
});
