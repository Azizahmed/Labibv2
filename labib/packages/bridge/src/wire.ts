/**
 * What Labib in Chrome adds to the gateway's wire (packages/protocol/src/wire.ts spreads these in).
 *
 * `signin.*`: the sign-in requests waiting for this account's answer, on the computer's own window and on the person's
 * paired phone (which has no account session of its own: it answers through the computer).
 *
 * `tabs.*`: the tabs a person shares from their browser with an agent. The extension says which (`tabs.sync`, the whole
 * list each time); an agent's web tool on one becomes a `tabs.request` event to that device alone, answered with
 * `tabs.result`. The extension decides every request itself: which sites, and each sensitive action.
 */
import { z } from 'zod';
import { RequestDeviceSchema, RequestKind } from './requests';

const Id = z.string().min(1).max(200);

export const SignInRequestSchema = z.object({
  id: Id, kind: RequestKind,
  /** six digits, the same the extension shows */
  code: z.string(),
  device: RequestDeviceSchema, createdAt: z.number(), expiresAt: z.number(),
});
export type SignInRequest = z.infer<typeof SignInRequestSchema>;

export const SharedTabToolSchema = z.object({
  name: z.string().max(128), title: z.string().max(200).optional(), description: z.string().max(4100),
  inputSchema: z.record(z.string(), z.unknown()).optional(),
  annotations: z.object({ readOnlyHint: z.boolean().optional(), untrustedContentHint: z.boolean().optional() }).optional(),
});
export const SharedTabSchema = z.object({
  /** the browser's own number for the tab */
  tabId: z.number().int().nonnegative(),
  botId: Id,
  /** the chat it is shared in; without one, the agent's first chat that uses it */
  threadId: Id.optional(),
  url: z.string().max(4096), title: z.string().max(500),
  tools: z.array(SharedTabToolSchema).max(100).default([]),
  /** the tab the person was looking at when they wrote their last message */
  front: z.boolean().optional(),
});
export type SharedTab = z.infer<typeof SharedTabSchema>;

/** a chat whose person writes in it from this browser, and lets its agent open pages there */
export const SharedBrowserSchema = z.object({ botId: Id, threadId: Id });
export type SharedBrowser = z.infer<typeof SharedBrowserSchema>;

/** a point of the last picture taken of the tab, in its pixels */
const Point = z.object({ x: z.number().min(0), y: z.number().min(0) });
export const TabActionSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('click'), ref: z.string(), token: z.string(), at: Point.optional(), how: z.enum(['double', 'hover']).optional() }),
  z.object({ kind: z.literal('type'), ref: z.string(), token: z.string(), text: z.string().max(20_000), submit: z.boolean().optional(), here: z.boolean().optional() }),
  z.object({ kind: z.literal('key'), ref: z.string(), token: z.string(), key: z.string().max(40), times: z.number().int().min(1).max(50).optional() }),
  z.object({ kind: z.literal('scroll'), direction: z.enum(['up', 'down']), ref: z.string().optional(), token: z.string().optional() }),
]);
export const TabOpSchema = z.discriminatedUnion('op', [
  z.object({ op: z.literal('read'), maxChars: z.number().int().positive().max(100_000), maxItems: z.number().int().positive().max(2000) }),
  z.object({ op: z.literal('act'), site: z.string(), action: TabActionSchema }),
  /** another page in the same tab: its site is asked about like any other */
  z.object({ op: z.literal('go'), url: z.string().max(4096) }),
  z.object({ op: z.literal('call'), site: z.string(), tool: z.string().max(128), input: z.record(z.string(), z.unknown()) }),
  /** the element at a point of the last picture, or the one the keyboard is in: an `OpAnswer` with its ref */
  z.object({ op: z.literal('find'), site: z.string(), at: Point.optional() }),
  /** the rest of the mouse, at points of the last picture: a press held and moved to `to`, the right button, the wheel (`dx`, `dy`: pixels of the picture, down and to the right). An extension from before 0.4 refuses it in words */
  z.object({ op: z.literal('mouse'), site: z.string(), do: z.enum(['drag', 'right', 'wheel']), at: Point, to: Point.optional(), dx: z.number().min(-20_000).max(20_000).optional(), dy: z.number().min(-20_000).max(20_000).optional() }),
  /** what is in view, as a picture: `{ data, mimeType, width, height }` */
  z.object({ op: z.literal('shot') }),
  z.object({ op: z.literal('nav'), action: z.enum(['back', 'forward', 'reload', 'show']) }),
  /** a new tab (the request's own `tabId` is -1): `{ tabId }`, shared already when it answers */
  z.object({ op: z.literal('open'), url: z.string().max(4096), show: z.boolean().optional() }),
  /** the agent is done with the tab: `{ closed: true }` when it was one it opened, and it is gone */
  z.object({ op: z.literal('close') }),
]);
export type TabOp = z.infer<typeof TabOpSchema>;

export const TabRequestSchema = z.object({ deviceId: Id, id: Id, tabId: z.number().int(), botId: Id, threadId: Id, expiresAt: z.number(), request: TabOpSchema });
export type TabRequest = z.infer<typeof TabRequestSchema>;

export const TabResultSchema = z.object({
  id: Id, ok: z.boolean(),
  /** a `PageRead`, `ActOutcome` or `CallOutcome` (@labib/webmcp), or what the op says */
  value: z.unknown().optional(),
  /** why not, in words the agent may read */
  error: z.string().max(4000).optional(),
  /** the tab as it is after it */
  tab: z.object({ url: z.string().max(4096), title: z.string().max(500) }).optional(),
});

const Ok = z.object({ ok: z.literal(true) });
const Empty = z.object({}).optional().default({});

export const LabibBridgeMethods = {
  'signin.list': { params: Empty, result: z.object({ items: z.array(SignInRequestSchema) }) },
  'signin.answer': { params: z.object({ id: Id, approve: z.boolean() }), result: Ok },
  /** `fresh`: the browser started again, so it no longer has the requests it was sent before */
  'tabs.sync': { params: z.object({ tabs: z.array(SharedTabSchema).max(30), fresh: z.boolean().optional(), browsers: z.array(SharedBrowserSchema).max(50).optional() }), result: z.object({ /** this computer tells its agents about the page in front and lets them open others (`browsers`); one from before says nothing */ opens: z.literal(true).optional(), tabs: z.array(z.object({ tabId: z.number(), ref: z.string() })) }) },
  'tabs.result': { params: TabResultSchema, result: Ok },
} as const;

export const LabibBridgeEvents = {
  'signin.changed': z.object({ items: z.array(SignInRequestSchema) }),
  /** to `deviceId` alone */
  'tabs.request': TabRequestSchema,
  /** the agent's call ended before its answer (stopped, or out of time) */
  'tabs.cancel': z.object({ deviceId: Id, id: Id }),
} as const;
