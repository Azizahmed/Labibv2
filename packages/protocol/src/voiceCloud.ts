/**
 * LABIB: cloud voice by API (BACKLOG §3, contract 3). A provider the person adds in Settings › Voices hears them
 * (`settings.voice.cloud.stt`) or reads replies aloud (`settings.voice.cloud.tts`) in place of this computer's own
 * models, behind the same `voice.transcribe` and `voice.speak`. The key lives in the Vault (an item named
 * `Voice: <provider name>`), never here: `hasKey` only says one is saved. Any failure falls back to this computer's
 * model, and the result's `notice` says so. A bot may have a voice of its own (`Bot.voice`).
 */
import { z } from 'zod';
export const CLOUD_VOICE_KINDS = ['elevenlabs', 'fish', 'openai'] as const; // openai = any OpenAI-compatible audio API
export const CloudVoiceKind = z.enum(CLOUD_VOICE_KINDS);
export const CloudVoiceProviderSchema = z.object({
  id: z.string().min(1).max(64),
  kind: CloudVoiceKind,
  name: z.string().min(1).max(60),
  baseUrl: z.string().url().optional(),       // required for openai; optional override for the others
  sttModel: z.string().max(120).optional(),   // e.g. scribe_v1, whisper-1
  ttsModel: z.string().max(120).optional(),   // e.g. eleven_multilingual_v2, speech-1.6, tts-1
  voice: z.string().max(200).optional(),      // the provider's voice id
  hasKey: z.boolean().default(false),         // the key itself lives in the Vault, never here
});
export type CloudVoiceProvider = z.infer<typeof CloudVoiceProviderSchema>;
export const CloudVoiceSettingsSchema = z.object({
  providers: z.array(CloudVoiceProviderSchema).max(10).default([]),
  stt: z.string().optional(),    // a provider id, or absent = this computer's own model
  tts: z.string().optional(),    // a provider id, or absent = this computer's own model
  noticeSeen: z.boolean().default(false), // the "your voice leaves this computer" line was shown
}).default({ providers: [], noticeSeen: false });
export const BotVoiceSchema = z.object({ provider: z.string().optional(), voice: z.string().max(200) }); // provider absent = local model's voice
export const CloudVoiceInfoSchema = z.object({ id: z.string(), name: z.string(), languages: z.array(z.string()).optional(), preview: z.string().url().optional() });

export type CloudVoiceKind = z.infer<typeof CloudVoiceKind>;
export type CloudVoiceSettings = z.infer<typeof CloudVoiceSettingsSchema>;
export type BotVoice = z.infer<typeof BotVoiceSchema>;
export type CloudVoiceInfo = z.infer<typeof CloudVoiceInfoSchema>;
