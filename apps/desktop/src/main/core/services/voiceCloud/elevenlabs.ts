/**
 * LABIB: ElevenLabs (contract 3). Checked against the official API reference on 2026-11-30:
 * - text to speech: `POST /v1/text-to-speech/{voice_id}`, its streaming variant `…/stream`, the key in `xi-api-key`,
 *   `output_format` as a query parameter (`pcm_24000`: raw PCM, nothing to decode here; 44.1 kHz needs the Pro tier,
 *   24 kHz doesn't), body `{ text, model_id }` (default `eleven_multilingual_v2`, which reads Arabic)
 *   https://elevenlabs.io/docs/api-reference/text-to-speech/convert
 *   https://elevenlabs.io/docs/api-reference/text-to-speech/stream
 * - speech to text: `POST /v1/speech-to-text`, multipart `model_id` (required) and `file`, optional `language_code`
 *   (ISO 639-1); the words in `text`. The reference's examples use `scribe_v2`.
 *   https://elevenlabs.io/docs/api-reference/speech-to-text/convert
 * - voices: `GET /v2/voices` (`page_size` up to 100): `voices[]` with `voice_id`, `name`, `preview_url`,
 *   `verified_languages[].language`. The reference documents v2 only now, so v2 it is.
 *   https://elevenlabs.io/docs/api-reference/voices/search
 */
import type { CloudVoiceInfo } from '@appubot/protocol';
import { CloudVoiceError, isoLanguage, json, request, samplesOf, urlOf, urlOrNothing, wavBlob, type CloudCall, type CloudVoiceDriver } from './http';

export const ELEVENLABS_BASE = 'https://api.elevenlabs.io';
export const ELEVENLABS_TTS_MODEL = 'eleven_multilingual_v2';
export const ELEVENLABS_STT_MODEL = 'scribe_v2';
/** the rate asked for (`pcm_24000`) */
const RATE = 24_000;

const base = (c: CloudCall) => c.provider.baseUrl || ELEVENLABS_BASE;
const auth = (c: CloudCall) => ({ 'xi-api-key': c.key });

export const elevenlabs: CloudVoiceDriver = {
  async speak(c, r) {
    if (!r.voice) throw new CloudVoiceError('setup', 'No voice is chosen for this provider.');
    // a call's reading comes from the streaming variant: the same audio, sent while it is made
    const path = `/v1/text-to-speech/${encodeURIComponent(r.voice)}${r.live ? '/stream' : ''}?output_format=pcm_${RATE}`;
    const bytes = await request(c, urlOf(base(c), path), {
      method: 'POST',
      headers: { ...auth(c), 'content-type': 'application/json' },
      body: JSON.stringify({ text: r.text, model_id: c.provider.ttsModel || ELEVENLABS_TTS_MODEL }),
    });
    return samplesOf(bytes, RATE);
  },

  async transcribe(c, r) {
    const form = new FormData();
    form.append('model_id', c.provider.sttModel || ELEVENLABS_STT_MODEL);
    form.append('file', wavBlob(r.wav), 'speech.wav');
    const lang = isoLanguage(r.language);
    if (lang) form.append('language_code', lang);
    form.append('tag_audio_events', 'false');
    const bytes = await request(c, urlOf(base(c), '/v1/speech-to-text'), { method: 'POST', headers: auth(c), body: form });
    const out = json<{ text?: unknown }>(bytes);
    if (typeof out.text !== 'string') throw new CloudVoiceError('reply', 'The answer had no text.');
    return out.text;
  },

  async voices(c) {
    const bytes = await request(c, urlOf(base(c), '/v2/voices?page_size=100'), { method: 'GET', headers: auth(c) });
    const out = json<{ voices?: { voice_id?: unknown; name?: unknown; preview_url?: unknown; verified_languages?: { language?: unknown }[] }[] }>(bytes);
    const list: CloudVoiceInfo[] = [];
    for (const v of out.voices ?? []) {
      if (typeof v.voice_id !== 'string' || !v.voice_id) continue;
      const languages = [...new Set((v.verified_languages ?? []).map((l) => l.language).filter((l): l is string => typeof l === 'string' && !!l))];
      const preview = urlOrNothing(v.preview_url);
      list.push({ id: v.voice_id, name: typeof v.name === 'string' && v.name ? v.name : v.voice_id, ...(languages.length ? { languages } : {}), ...(preview ? { preview } : {}) });
    }
    return list;
  },
};
