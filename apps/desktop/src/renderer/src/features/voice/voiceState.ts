// The call's state on screen, shared by the two ways a call runs: the live call (liveCall.ts, speech to speech) and
// the turn-by-turn one for a computer from before live calls (useVoiceConversation.ts).
import { create } from 'zustand';
import type { VoiceSpeechWhy } from '@labib/ui/voiceSpeech'; // LABIB: a reply the voice can't speak is written on the call board

export type VoicePhase = 'starting' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'offline' | 'error';

export interface VoiceConversationState {
  phase: VoicePhase;
  /** the mic is off until unmuted (the bot still speaks) */
  muted: boolean;
  /** what you said: live while you speak, then the message sent */
  heard: string;
  /** the part of the reply being read now */
  said: string;
  /** the mic's loudness now, 0..1 */
  level: number;
  error: string | null;
  /** LABIB: why the live call failed (so VoiceView can offer Sign in or Voice settings right away) */
  why?: VoiceSpeechWhy | null;
  /** LABIB: the replies the voice couldn't speak in this call (message id → why): the call board writes them out */
  unspoken: Record<string, VoiceSpeechWhy>;
  /** LABIB: a live call (item 83): nothing is downloaded for it */
  live: boolean;
  /** LABIB: in a live call, the bot's agent is doing real work the voice asked for */
  working: boolean;
}

export const IDLE: VoiceConversationState = { phase: 'starting', muted: false, heard: '', said: '', level: 0, error: null, why: null, unspoken: {}, live: false, working: false };
export const useVoiceState = create<VoiceConversationState>(() => IDLE);
export const setVoiceState = (patch: Partial<VoiceConversationState>): void => useVoiceState.setState(patch);
