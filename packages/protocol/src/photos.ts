/**
 * LABIB: photos by API (labib/packages/photos): the person's own key for a photo service, in Settings › Photos, gives
 * the agents that have no photo maker of their own (Claude above all) the `generate_photo` tool. The key is a Vault
 * item; the settings only say one is saved.
 */
import { z } from 'zod';

/** OpenRouter (many makers' models with one key) and Meta's own API for Muse Image */
export const PHOTO_SERVICES = ['openrouter', 'muse'] as const;
export const PhotoServiceId = z.enum(PHOTO_SERVICES);
export type PhotoServiceId = z.infer<typeof PhotoServiceId>;

/** what each service makes photos with until the person picks: Nano Banana 2, and Muse Image 2 */
export const PHOTO_DEFAULT_MODEL: Readonly<Record<PhotoServiceId, string>> = { openrouter: 'google/gemini-3.1-flash-image', muse: 'muse-image-2.0' };

/** a model's id, as the services write them ("google/gemini-3.1-flash-image") */
export const PhotoModelId = z.string().trim().regex(/^[\w.:/-]{1,120}$/);
export const PhotoServiceSettingsSchema = z.object({
  /** absent: `PHOTO_DEFAULT_MODEL` */
  model: PhotoModelId.optional(),
  /** a key is in the Vault; the key itself never comes back */
  hasKey: z.boolean().default(false),
});
export type PhotoServiceSettings = z.infer<typeof PhotoServiceSettingsSchema>;

/** each photo costs the person money at the service: a day has a limit, theirs to change */
export const PHOTO_DAY_LIMIT = { default: 30, max: 500 } as const;

export const PhotoSettingsSchema = z.object({
  /** the service agents make photos with, on the person's own key; absent: the photos their Labib account includes, if any */
  use: PhotoServiceId.optional(),
  openrouter: PhotoServiceSettingsSchema.default({ hasKey: false }),
  muse: PhotoServiceSettingsSchema.default({ hasKey: false }),
  perDay: z.number().int().min(1).max(PHOTO_DAY_LIMIT.max).default(PHOTO_DAY_LIMIT.default),
});
export type PhotoSettings = z.infer<typeof PhotoSettingsSchema>;

/** why a service couldn't be used, for the window to say in its language */
export const PhotoFailure = z.enum(['network', 'auth', 'credit', 'busy', 'server', 'timeout', 'rejected', 'region', 'setup', 'reply']);
export type PhotoFailure = z.infer<typeof PhotoFailure>;

export const PhotoModelSchema = z.object({ id: z.string(), name: z.string() });
export type PhotoModel = z.infer<typeof PhotoModelSchema>;

export const PHOTO_SHAPES = ['1:1', '4:3', '3:4', '3:2', '2:3', '16:9', '9:16'] as const;
export const PhotoShape = z.enum(PHOTO_SHAPES);
export type PhotoShape = z.infer<typeof PhotoShape>;

/** one `generate_photo` call: at most this many photos, and pictures to work from */
export const PHOTO_CALL_LIMITS = { count: 4, pictures: 8, promptChars: 8000 } as const;
