/**
 * LABIB: any OpenAI-compatible audio API (contract 3): OpenAI itself, Groq, DeepInfra, Together, a server of one's own.
 * The person gives the base address (`https://api.openai.com/v1`). Checked against OpenAI's API reference on 2026-11-30:
 * - speech: `POST {base}/audio/speech`, `Authorization: Bearer <key>`, JSON `{ model, input, voice, response_format }`;
 *   asked as `wav` (it says its own rate, so any compatible server's reads right; the guide recommends `wav` or `pcm`
 *   for the fastest answer)
 *   https://developers.openai.com/api/reference/resources/audio/subresources/speech/methods/create
 *   https://developers.openai.com/api/docs/guides/text-to-speech
 * - transcription: `POST {base}/audio/transcriptions`, multipart `file`, `model`, optional `language` (ISO 639-1),
 *   `response_format: json`; the words in `text`
 *   https://developers.openai.com/api/reference/resources/audio/subresources/transcriptions/methods/create
 * - voices: the standard has no list; the voice is typed by hand (`provider.voice`), and that is the list.
 */
import { CloudVoiceError, isoLanguage, json, request, samplesOf, urlOf, wavBlob, type CloudCall, type CloudVoiceDriver } from './http';

export const OPENAI_TTS_MODEL = 'tts-1';
export const OPENAI_STT_MODEL = 'whisper-1';
export const OPENAI_VOICE = 'alloy';
/** OpenAI's `pcm` rate (24 kHz, 16-bit, no header), should a server answer raw samples despite `wav` */
const RATE = 24_000;

function base(c: CloudCall): string {
  if (!c.provider.baseUrl) throw new CloudVoiceError('setup', 'An OpenAI-compatible provider needs its address.');
  return c.provider.baseUrl;
}
const auth = (c: CloudCall) => ({ authorization: `Bearer ${c.key}` });

export const openai: CloudVoiceDriver = {
  async speak(c, r) {
    const bytes = await request(c, urlOf(base(c), '/audio/speech'), {
      method: 'POST',
      headers: { ...auth(c), 'content-type': 'application/json' },
      body: JSON.stringify({ model: c.provider.ttsModel || OPENAI_TTS_MODEL, input: r.text, voice: r.voice || OPENAI_VOICE, response_format: 'wav' }),
    });
    return samplesOf(bytes, RATE);
  },

  async transcribe(c, r) {
    const form = new FormData();
    form.append('file', wavBlob(r.wav), 'speech.wav');
    form.append('model', c.provider.sttModel || OPENAI_STT_MODEL);
    const lang = isoLanguage(r.language);
    if (lang) form.append('language', lang);
    form.append('response_format', 'json');
    const bytes = await request(c, urlOf(base(c), '/audio/transcriptions'), { method: 'POST', headers: auth(c), body: form });
    const out = json<{ text?: unknown }>(bytes);
    if (typeof out.text !== 'string') throw new CloudVoiceError('reply', 'The answer had no text.');
    return out.text;
  },

  async voices(c) {
    return c.provider.voice ? [{ id: c.provider.voice, name: c.provider.voice }] : [];
  },
};
