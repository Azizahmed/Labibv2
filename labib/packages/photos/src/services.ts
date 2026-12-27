/**
 * The two photo services, checked against their live APIs on 2026-12-27:
 * - OpenRouter (`POST https://openrouter.ai/api/v1/images`): many makers' models with one key. Its list of models needs
 *   no key and says what each one takes; `GET /key` answers about the key without spending anything.
 * - Meta's Muse Image (`POST https://api.meta.ai/v1/images/generations`, `/images/edits` with pictures): sizes in
 *   pixels rather than shapes; `GET /models` checks the key.
 * Each photo is a request of its own (`host.ts` sends several at once): most of OpenRouter's models make one at a time.
 */
import type { PhotoModel, PhotoServiceId, PhotoShape } from '@appubot/protocol';
import { callJson, PhotoError, type ServiceCall } from './http';

export interface PhotoRequest {
  model: string;
  prompt: string;
  shape?: PhotoShape;
  /** `data:` addresses of the pictures to work from */
  pictures: string[];
}

export interface PhotoService {
  name: string;
  /** asks about the key, at no cost; throws a `PhotoError` */
  check(c: ServiceCall): Promise<void>;
  models(c: ServiceCall): Promise<PhotoModel[]>;
  /** one photo's bytes */
  make(c: ServiceCall, r: PhotoRequest): Promise<Buffer>;
}

interface Answer { data?: { b64_json?: unknown }[] }

function photoOf(a: Answer): Buffer {
  const b64 = a.data?.[0]?.b64_json;
  if (typeof b64 !== 'string' || !b64) throw new PhotoError('reply', 'The answer held no photo.');
  return Buffer.from(b64.replace(/^data:[^,]*,/, ''), 'base64');
}

const OPENROUTER = 'https://openrouter.ai/api/v1';

interface OpenRouterModel { id?: unknown; name?: unknown; supported_parameters?: Record<string, unknown> }

/** models that make something else than a photo: drawings in SVG, a background taken off, a panorama for games */
const NOT_PHOTOS = /vector|remove-background|panorama/i;
const LIST_KEPT_MS = 60 * 60_000;
let list: { at: number; models: OpenRouterModel[] } | null = null;

/** OpenRouter's image models, asked for once an hour (no key goes with it) */
async function openRouterModels(c: ServiceCall): Promise<OpenRouterModel[]> {
  if (list && Date.now() - list.at < LIST_KEPT_MS) return list.models;
  const r = await callJson<{ data?: unknown }>({ ...c, key: '', timeoutMs: Math.min(c.timeoutMs, 15_000) }, `${OPENROUTER}/images/models`);
  if (!Array.isArray(r.data)) throw new PhotoError('reply', 'The list of models couldn’t be read.');
  list = { at: Date.now(), models: r.data as OpenRouterModel[] };
  return list.models;
}

/** forgets the list (tests) */
export const forgetModels = (): void => { list = null; };

const openrouter: PhotoService = {
  name: 'OpenRouter',
  async check(c) { await callJson(c, `${OPENROUTER}/key`); },
  async models(c) {
    return (await openRouterModels(c)).flatMap((m) => (typeof m.id === 'string' && !NOT_PHOTOS.test(m.id) ? [{ id: m.id, name: typeof m.name === 'string' && m.name ? m.name : m.id }] : []));
  },
  async make(c, r) {
    // what this model takes, as far as the list says: a shape it doesn't know would be refused
    const takes = (await openRouterModels(c).catch(() => [])).find((m) => m.id === r.model)?.supported_parameters;
    const shapes = (takes?.aspect_ratio as { values?: unknown } | undefined)?.values;
    if (r.pictures.length && takes && !('input_references' in takes)) throw new PhotoError('rejected', 'This model makes photos from words only, not from pictures. Another one can be picked in Settings › Photos.');
    const shape = r.shape && (!takes || (Array.isArray(shapes) ? shapes.includes(r.shape) : 'aspect_ratio' in takes)) ? r.shape : undefined;
    return photoOf(await callJson<Answer>(c, `${OPENROUTER}/images`, {
      model: r.model, prompt: r.shape && !shape ? `${r.prompt}\n\nShape (width:height): ${r.shape}` : r.prompt, n: 1, response_format: 'b64_json',
      ...(shape ? { aspect_ratio: shape } : {}),
      ...(r.pictures.length ? { input_references: r.pictures.map((url) => ({ type: 'image_url', image_url: { url } })) } : {}),
    }));
  },
};

const META = 'https://api.meta.ai/v1';
/** Muse takes pixels: about two megapixels in each shape */
const MUSE_SIZE: Readonly<Record<PhotoShape, string>> = {
  '1:1': '1536x1536', '4:3': '1792x1344', '3:4': '1344x1792', '3:2': '1824x1216', '2:3': '1216x1824', '16:9': '2048x1152', '9:16': '1152x2048',
};

const muse: PhotoService = {
  name: 'Muse',
  async check(c) { await callJson(c, `${META}/models`); },
  async models() { return [{ id: 'muse-image-2.0', name: 'Muse Image 2' }, { id: 'muse-image-1.0', name: 'Muse Image 1' }]; },
  async make(c, r) {
    const common = { model: r.model, n: 1, response_format: 'b64_json', output_format: 'png', ...(r.shape ? { size: MUSE_SIZE[r.shape] } : {}) };
    if (!r.pictures.length) return photoOf(await callJson<Answer>(c, `${META}/images/generations`, { ...common, prompt: r.prompt }));
    return photoOf(await callJson<Answer>(c, `${META}/images/edits`, { ...common, prompt: r.prompt, images: r.pictures.map((image_url) => ({ image_url })) }));
  },
};

export const SERVICES: Readonly<Record<PhotoServiceId, PhotoService>> = { openrouter, muse };
