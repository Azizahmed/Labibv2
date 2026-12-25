/**
 * Phone notifications, the phone's half (protocol push.ts has the contract). The computer asks the relay to send them
 * through Firebase Cloud Messaging (`POST /push` on the relay, signed with the computer's key), so they reach a phone
 * whose app is closed. For that the phone tells each computer its FCM token (`devices.setPush`).
 *
 * The relay's half is labib/relay/src/push.ts. Complete for Android; iOS needs the extra step in platform/push.ts (an
 * FCM token, not the raw APNs one).
 */
import { PUSH_KINDS, PUSH_SINCE_PROTOCOL, PushKindSchema, type PushData, type PushKind, type PushRegistration } from '@appubot/protocol';
import type { Computer } from './computers';
import type { PhoneSettings } from './settings';

/** A computer on an older protocol has no `devices.setPush`: asking it would only fail. */
export const supportsPush = (protocolVersion: number): boolean => protocolVersion >= PUSH_SINCE_PROTOCOL;

/** What `devices.setPush` takes: this phone's token, what it wants, and the language its notices are said in. */
export function pushRegistration(token: string, platform: 'ios' | 'android', prefs: PhoneSettings['push'], lang?: 'en' | 'ar'): PushRegistration {
  return { token, platform, previews: prefs.previews, kinds: prefs.kinds.length ? prefs.kinds : [...PUSH_KINDS], ...(lang ? { lang } : {}) };
}

/** A notification's data as the relay put it, checked: anything else on a notification is not ours to act on. */
export function parsePushData(data: unknown): PushData | null {
  if (!data || typeof data !== 'object') return null;
  const d = data as Record<string, unknown>;
  const kind = PushKindSchema.safeParse(d.kind);
  if (typeof d.nid !== 'string' || typeof d.deviceId !== 'string' || !kind.success) return null;
  return {
    nid: d.nid, kind: kind.data, deviceId: d.deviceId,
    ...(typeof d.threadId === 'string' && d.threadId ? { threadId: d.threadId } : {}),
    ...(typeof d.botId === 'string' && d.botId ? { botId: d.botId } : {}),
  };
}

export interface PushTarget {
  /** the paired computer the notice came from (a push names the phone's id on it) */
  computerId: string;
  /** where a tap goes (an app route) */
  href: string;
}

/** Where a tap on a notification goes: the computer it is about, and that bot's chat (a request that needs the person: Approvals). */
export function pushTarget(data: unknown, computers: readonly Computer[]): PushTarget | null {
  const d = parsePushData(data);
  if (!d) return null;
  const computer = computers.find((c) => c.deviceId === d.deviceId);
  if (!computer) return null;
  if (d.kind === 'needs-you') return { computerId: computer.id, href: '/approvals' };
  if (d.botId) return { computerId: computer.id, href: `/bot/${encodeURIComponent(d.botId)}${d.threadId ? `?thread=${encodeURIComponent(d.threadId)}` : ''}` };
  return { computerId: computer.id, href: '/' };
}

/** Whether a notification is about the chat on screen: the person is looking at it, so no banner over it. A request that needs them always shows. */
export function isOnScreen(data: unknown, shown: { deviceId?: string; threadId: string | null }): boolean {
  const d = parsePushData(data);
  return !!d && d.kind !== 'needs-you' && !!d.threadId && d.threadId === shown.threadId && d.deviceId === shown.deviceId;
}

export const kindWanted = (prefs: PhoneSettings['push'], kind: PushKind): boolean => prefs.kinds.includes(kind);
