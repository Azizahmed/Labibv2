/**
 * What the background keeps, by name. `local` survives the browser; `session` lives in memory as long as the browser and
 * outlives the service worker, which Chrome stops and starts as it likes. Both are open to the extension's own pages
 * only (`lockStorage`): a content script lives beside a page and gets nothing from here.
 */
import { z } from 'zod';

const Site = z.string().url();
const Reply = z.object({ text: z.string(), postUrl: z.string().optional(), author: z.string().optional(), postText: z.string().optional(), thread: z.array(z.string()) });

export const SettingsSchema = z.object({
  lang: z.enum(['en', 'ar']).optional().catch(undefined),
  theme: z.enum(['system', 'light', 'dark']).catch('system'),
  keepShared: z.boolean().catch(false),
  page: z.boolean().catch(true),
  askSites: z.boolean().catch(false),
  x: z.object({ on: z.boolean(), handle: z.string(), computerId: z.string().optional(), botId: z.string().optional() }).catch({ on: false, handle: '' }),
});

export const XItemSchema = z.object({
  id: z.string(), reply: Reply, handle: z.string(), computerId: z.string(), botId: z.string(), createdAt: z.number(),
  status: z.enum(['waiting', 'sending', 'failed', 'sent']), attempts: z.number(), nextAt: z.number().optional(), error: z.string().optional(),
});
export type XItem = z.infer<typeof XItemSchema>;

export const SharedSchema = z.object({
  tabId: z.number(), botId: z.string(), threadId: z.string().optional(), keep: z.boolean(),
  /** the sites allowed for this sharing alone, and those refused in it */
  once: z.array(Site), denied: z.array(Site),
  /** hosts the browser was asked for just for this sharing: given back when it ends */
  lent: z.array(z.string()),
  /** in Labib's tab group, and the group it was in before */
  grouped: z.boolean(), groupBefore: z.number().optional(),
  /** its chat has had a turn since it was shared */
  ran: z.boolean(),
  /** shared by itself: the page the person was on when they wrote, or one the agent opened (`opened`) */
  auto: z.boolean().optional(), opened: z.boolean().optional(),
  /** the agent did something in it */
  used: z.boolean().optional(),
});
export type SharedRecord = z.infer<typeof SharedSchema>;

/** a chat the person writes in from this browser */
export const ChatSchema = z.object({
  botId: z.string(), threadId: z.string(),
  /** from their message until its turn ends: its agent may open tabs; `ran`: the turn began */
  on: z.boolean(), ran: z.boolean(),
  /** the tab they were looking at */
  front: z.number().optional(),
  /** the sites they refused since their last message */
  denied: z.array(Site),
});
export type ChatRecord = z.infer<typeof ChatSchema>;

const LOCAL = {
  token: z.string().nullable(),
  account: z.object({ email: z.string().nullable(), phone: z.string().nullish(), name: z.string().nullish() }).nullable(),
  deviceId: z.string(),
  /** the person picks their computer themselves */
  byHand: z.boolean(),
  /** the computers file of @labib/mobile, as text (`parseComputersFile` reads it) */
  computers: z.string(),
  /** each computer's own token, by the computer's id here */
  computerTokens: z.record(z.string(), z.string()),
  settings: SettingsSchema,
  sites: z.array(z.object({ site: Site, at: z.number() })),
  x: z.array(XItemSchema),
};
const SESSION = {
  shared: z.array(SharedSchema),
  chats: z.array(ChatSchema),
};
type LocalKey = keyof typeof LOCAL;
type SessionKey = keyof typeof SESSION;

async function read(area: chrome.storage.StorageArea, key: string, schema: z.ZodType): Promise<unknown> {
  const got = (await area.get(key))[key];
  if (got === undefined) return undefined;
  const r = schema.safeParse(got);
  return r.success ? r.data : undefined;
}

export const local = {
  get: <K extends LocalKey>(key: K) => read(chrome.storage.local, key, LOCAL[key]) as Promise<z.infer<(typeof LOCAL)[K]> | undefined>,
  set: <K extends LocalKey>(key: K, value: z.infer<(typeof LOCAL)[K]>) => chrome.storage.local.set({ [key]: value }),
  remove: (...keys: LocalKey[]) => chrome.storage.local.remove(keys),
};
export const session = {
  get: <K extends SessionKey>(key: K) => read(chrome.storage.session, key, SESSION[key]) as Promise<z.infer<(typeof SESSION)[K]> | undefined>,
  set: <K extends SessionKey>(key: K, value: z.infer<(typeof SESSION)[K]>) => chrome.storage.session.set({ [key]: value }),
};

/** Content scripts can't read either area. */
export async function lockStorage(): Promise<void> {
  await Promise.all([chrome.storage.local, chrome.storage.session].map((a) => a.setAccessLevel?.({ accessLevel: 'TRUSTED_CONTEXTS' })));
}
