/**
 * The desktop's own voice logic, shared rather than copied: these files are pure (no DOM, no Node, no Electron) and
 * import only @appubot/protocol and @appubot/chat-core, which the phone has too, so the phone hears, ends a turn,
 * tells a cut-in from the bot's echo and cuts a streaming reply into pieces exactly as the desktop does, and a fix
 * there is a fix here. Metro reaches them through the workspace root it watches; tsc and vitest by their path.
 *
 * - vad.ts: Silero's frames and hysteresis (`VadFeed`, `VoiceActivity`)
 * - segmenter.ts / hearing.ts: what you say heard phrase by phrase while you speak
 * - turnDetector.ts / endpoint.ts / bargeIn.ts / levels.ts: when a turn starts and ends, a cut-in, the meters
 * - speakable.ts: how much of a streaming reply can be read yet
 * - nabraText.ts (the voice host's): Nabra's text and phonemes, as the host makes them
 * - kokoroText.ts (the voice host's): Kokoro's text, numbers as words and the words its lexicon lacks spelled or split
 */
export { VAD_FRAME, VadFeed, VoiceActivity, type VadModel, type VadTick } from '../../../../../apps/desktop/src/renderer/src/features/voice/vad';
export { Segmenter, joinSegments } from '../../../../../apps/desktop/src/renderer/src/features/voice/segmenter';
export { Hearing, type Heard as HeardTurn } from '../../../../../apps/desktop/src/renderer/src/features/voice/hearing';
export { TurnDetector } from '../../../../../apps/desktop/src/renderer/src/features/voice/turnDetector';
export { GRACE_MS, carefulHearing, endQuietMs, junkHeard, pcmPeakDb, tooQuiet } from '../../../../../apps/desktop/src/renderer/src/features/voice/endpoint';
export { DUCK_GAIN, VERIFY_PRE_MS, VoiceLevel, novelty, ownWords, verifyCutIn } from '../../../../../apps/desktop/src/renderer/src/features/voice/bargeIn';
export { LEVEL_INTERVAL_MS, createLoudness, playbackLevel, stepLoudness, type LoudnessState } from '../../../../../apps/desktop/src/renderer/src/features/voice/levels';
export { firstClauseMin, speakableEnd, speakablePiece } from '../../../../../apps/desktop/src/renderer/src/features/voice/speakable';
export { NABRA_MAX_PHONEMES, nabraInput, nabraPhonemes, phonemePieces } from '../../../../../apps/desktop/src/main/core/services/nabraText';
export { kokoroText } from '../../../../../apps/desktop/src/main/core/services/kokoroText';
