/**
 * Cloud voice's fallback line (Jadawel 1171 #49): when a provider fails and this computer's own model does the work,
 * the result carries one line that says so. It reaches the window (a toast), Telegram (a caption) and the bot
 * (`agent.speak`), so the core asks for it here, in the computer's language, rather than writing the words itself.
 * The words are Labib's strings (`labib.voiceCloud.why.*`, `.notice.*`, `.failed.*` in strings.ts), the same table
 * `t()` reads; this file is plain TypeScript with no window, so the main process can import it.
 */
import { VOICE_CLOUD_AR, VOICE_CLOUD_EN } from './strings';

export type VoiceCloudFailure = 'network' | 'auth' | 'quota' | 'server' | 'timeout' | 'rejected' | 'setup' | 'reply' | 'region';

const fill = (s: string, p: Record<string, string>): string => s.replace(/\{(\w+)\}/g, (m, k: string) => p[k] ?? m);

/**
 * The line for `provider`'s failure at reading (`tts`) or hearing (`stt`): with `alsoFailed`, only what failed (this
 * computer failed too, and its own error follows); else what failed and that this computer did it instead.
 */
export function voiceCloudNotice(lang: 'ar' | 'en', o: { provider: string; kind: 'stt' | 'tts'; why: VoiceCloudFailure; alsoFailed?: boolean }): string {
  const table = lang === 'ar' ? VOICE_CLOUD_AR : VOICE_CLOUD_EN;
  const why = table[`labib.voiceCloud.why.${o.why}`] ?? table['labib.voiceCloud.why.reply']!;
  return fill(table[`labib.voiceCloud.${o.alsoFailed ? 'failed' : 'notice'}.${o.kind}`]!, { provider: o.provider, why });
}
