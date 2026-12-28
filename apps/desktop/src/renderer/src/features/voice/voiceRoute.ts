// Where voice's two halves run. With this Mac's own bots on screen, both run on this Mac, as they always did. With
// another computer on screen (your Labib computer, which hears nothing: there's no room there for the speech model),
// this Mac's own speech model hears you (the words go to the bot there as text, with the turn's recording), and the
// reply is read through that computer where it says it reads (`VoiceStatus.speaks`), else through this Mac. So voice
// mode and dictation work there too (the owner's ask, 2026-11-12: "stt on the device, tts on the server"). Pure here;
// the gateways and this Mac's status are in macVoice.ts.
// LABIB: no computer has a voice model of its own any more: `speaks` alone says whether it reads.
import type { Settings, VoiceStatus } from '@appubot/protocol';
import { readiness } from './models';

/** `screen`: the computer whose bots are on screen; `mac`: this Mac (the same one unless another is on screen) */
export type VoicePlace = 'screen' | 'mac';

export interface VoiceRoute {
  /** who turns your speech into words (null: nobody can, so voice isn't offered) */
  hear: VoicePlace | null;
  /** who reads the reply aloud (null with `hear`) */
  speak: VoicePlace | null;
}

export const HERE: VoiceRoute = { hear: 'screen', speak: 'screen' };
const NONE: VoiceRoute = { hear: null, speak: null };

export function voiceRouteFor(o: {
  /** another computer than this Mac is on screen */
  remote: boolean;
  /** the computer on screen's voice */
  screen: VoiceStatus | null | undefined;
  /** this Mac's own voice, read when another computer is on screen (null: not read yet, or this Mac has none) */
  mac: VoiceStatus | null | undefined;
}): VoiceRoute {
  // a computer that hears does both itself (this Mac's own bots; a remote computer with the speech model)
  if (o.screen?.supported) return HERE;
  if (!o.remote || !o.mac?.supported) return NONE;
  return { hear: 'mac', speak: o.screen?.speaks === true ? 'screen' : 'mac' };
}

/** The reply is read by another computer than this Mac (every part crosses the network, and it is a smaller machine). */
export const readsFromAfar = (route: VoiceRoute): boolean => route.hear === 'mac' && route.speak === 'screen';

/** Whether this Mac's half (its speech model) is ready; null when nothing of this Mac's is used. */
export const macReadiness = (route: VoiceRoute, mac: VoiceStatus | null, macSettings: Pick<Settings, 'voice'> | null) =>
  (route.hear === 'mac' ? readiness(mac, macSettings) : null);
