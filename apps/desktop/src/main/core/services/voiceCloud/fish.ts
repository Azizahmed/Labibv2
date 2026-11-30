/**
 * LABIB: Fish Audio (contract 3). Checked against the official API reference on 2026-11-30:
 * - text to speech: `POST https://api.fish.audio/v1/tts`, `Authorization: Bearer <key>`, the model in a `model`
 *   header (unsent: Fish's default), JSON `{ text, reference_id (the voice), format: 'pcm', sample_rate }`; PCM is
 *   16-bit mono, and the answer comes as a chunked stream. `latency: 'low'` for a call's reading.
 *   https://docs.fish.audio/api-reference/endpoint/openapi-v1/text-to-speech
 * - speech to text: `POST https://api.fish.audio/v1/asr`, multipart `audio`, optional `language` (ISO 639-1),
 *   `ignore_timestamps`, `diarize: false` (no `<|speaker:N|>` marks), the model in a `model` header; the words in `text`
 *   https://docs.fish.audio/api-reference/endpoint/openapi-v1/speech-to-text
 * - voices: `GET https://api.fish.audio/model` (`self=true`: the account's own; `page_size` up to 100): `items[]` with
 *   `_id`, `title`, `languages`, `samples[].audio`
 *   https://docs.fish.audio/api-reference/endpoint/model/list-models
 */
import type { CloudVoiceInfo } from '@appubot/protocol';
import { CloudVoiceError, isoLanguage, json, request, samplesOf, urlOf, urlOrNothing, wavBlob, type CloudCall, type CloudVoiceDriver } from './http';

export const FISH_BASE = 'https://api.fish.audio';
/** the rate asked for (Fish reads at 8, 16, 24, 32 or 44.1 kHz) */
const RATE = 24_000;

const base = (c: CloudCall) => c.provider.baseUrl || FISH_BASE;
const auth = (c: CloudCall) => ({ authorization: `Bearer ${c.key}` });

interface FishModel { _id?: unknown; title?: unknown; languages?: unknown; samples?: { audio?: unknown }[] }

function infoOf(m: FishModel): CloudVoiceInfo | null {
  if (typeof m._id !== 'string' || !m._id) return null;
  const languages = Array.isArray(m.languages) ? m.languages.filter((l): l is string => typeof l === 'string' && !!l) : [];
  const preview = urlOrNothing(m.samples?.[0]?.audio);
  return { id: m._id, name: typeof m.title === 'string' && m.title ? m.title : m._id, ...(languages.length ? { languages } : {}), ...(preview ? { preview } : {}) };
}

export const fish: CloudVoiceDriver = {
  async speak(c, r) {
    const bytes = await request(c, urlOf(base(c), '/v1/tts'), {
      method: 'POST',
      headers: { ...auth(c), 'content-type': 'application/json', ...(c.provider.ttsModel ? { model: c.provider.ttsModel } : {}) },
      body: JSON.stringify({ text: r.text, ...(r.voice ? { reference_id: r.voice } : {}), format: 'pcm', sample_rate: RATE, ...(r.live ? { latency: 'low' } : {}) }),
    });
    return samplesOf(bytes, RATE);
  },

  async transcribe(c, r) {
    const form = new FormData();
    form.append('audio', wavBlob(r.wav), 'speech.wav');
    const lang = isoLanguage(r.language);
    if (lang) form.append('language', lang);
    form.append('ignore_timestamps', 'true');
    form.append('diarize', 'false');
    form.append('tag_audio_events', 'false');
    const bytes = await request(c, urlOf(base(c), '/v1/asr'), { method: 'POST', headers: { ...auth(c), ...(c.provider.sttModel ? { model: c.provider.sttModel } : {}) }, body: form });
    const out = json<{ text?: unknown }>(bytes);
    if (typeof out.text !== 'string') throw new CloudVoiceError('reply', 'The answer had no text.');
    // speaker marks, should any come anyway
    return out.text.replace(/<\|speaker:\d+\|>/g, ' ');
  },

  async voices(c) {
    // the account's own voices first, then the most used public ones
    const own = json<{ items?: FishModel[] }>(await request(c, urlOf(base(c), '/model?self=true&page_size=100'), { method: 'GET', headers: auth(c) }));
    const open = json<{ items?: FishModel[] }>(await request(c, urlOf(base(c), '/model?page_size=50&sort_by=score'), { method: 'GET', headers: auth(c) }));
    const seen = new Set<string>();
    const list: CloudVoiceInfo[] = [];
    for (const m of [...(own.items ?? []), ...(open.items ?? [])]) {
      const v = infoOf(m);
      if (v && !seen.has(v.id)) { seen.add(v.id); list.push(v); }
    }
    return list;
  },
};
