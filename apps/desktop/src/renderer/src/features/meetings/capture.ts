/**
 * Audio capture for Labib Meetings (works in both Electron desktop and Chrome/Edge web browser):
 * - `in-person`: opens microphone (`openMic`) and streams 16 kHz PCM as `'room'`.
 * - `online` / `screen`: calls `getDisplayMedia` FIRST (preserving Chrome/Edge's user gesture!) to let the user pick
 *   a tab, window, or screen with audio (`'others'`), keeping video tracks disabled while live, then ALWAYS opens the
 *   microphone (`'you'`). `switchScreen()` swaps the shared screen/tab without interrupting the mic or TinyASR.
 */
import type { MeetingChannel } from '@labib/dictation/meeting';
import { capturePcm, closeStream, openMic, type PcmCapture } from '../voice/audio';

interface LabibDisplayMediaOptions extends DisplayMediaStreamOptions {
  preferCurrentTab?: boolean;
  selfBrowserSurface?: 'include' | 'exclude';
  systemAudio?: 'include' | 'exclude';
  surfaceSwitching?: 'include' | 'exclude';
}

export type MeetingCaptureErrorCode = 'no_system_audio' | 'no_display_media' | 'cancelled' | 'mic_denied' | 'capture_failed';

export class MeetingCaptureError extends Error {
  constructor(public code: MeetingCaptureErrorCode, message: string) {
    super(message);
    this.name = 'MeetingCaptureError';
  }
}

export interface MeetingCapture {
  readonly screenLabel: string;
  switchScreen(): Promise<string | null>;
  stop(): void;
}

async function openDisplayAudio(): Promise<{ stream: MediaStream; label: string }> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getDisplayMedia) {
    throw new MeetingCaptureError('no_display_media', 'Screen audio sharing is not supported in this browser.');
  }
  const opts: LabibDisplayMediaOptions = {
    video: true,
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
      suppressLocalAudioPlayback: false,
    } as MediaTrackConstraints,
    preferCurrentTab: false,
    selfBrowserSurface: 'exclude',
    systemAudio: 'include',
    surfaceSwitching: 'include',
  };
  let stream: MediaStream;
  try {
    stream = await navigator.mediaDevices.getDisplayMedia(opts);
  } catch (e) {
    const name = e instanceof DOMException ? e.name : '';
    if (name === 'NotAllowedError' || name === 'AbortError') {
      throw new MeetingCaptureError('cancelled', e instanceof Error ? e.message : 'Screen sharing was cancelled.');
    }
    throw new MeetingCaptureError('no_system_audio', e instanceof Error ? e.message : String(e));
  }
  if (!stream.getAudioTracks().length) {
    closeStream(stream);
    throw new MeetingCaptureError('no_system_audio', 'No system or tab audio track was shared.');
  }
  // Keep video track disabled while live; we only detect speech audio.
  for (const vt of stream.getVideoTracks()) vt.enabled = false;
  const label = stream.getVideoTracks()[0]?.label || stream.getAudioTracks()[0]?.label || '';
  return { stream, label };
}

export async function startMeetingCapture(
  mode: 'online' | 'screen' | 'in-person',
  onPcm: (channel: MeetingChannel, pcm: Int16Array) => void,
  onEnded?: (channel: MeetingChannel) => void,
): Promise<MeetingCapture> {
  let micStream: MediaStream | null = null;
  let displayStream: MediaStream | null = null;
  let sysTap: PcmCapture | null = null;
  let micTap: PcmCapture | null = null;
  let currentLabel = '';

  const stopSys = () => {
    try { sysTap?.stop(); } catch { /* ignore */ }
    sysTap = null;
    closeStream(displayStream);
    displayStream = null;
  };

  const cleanup = () => {
    stopSys();
    try { micTap?.stop(); } catch { /* ignore */ }
    micTap = null;
    closeStream(micStream);
    micStream = null;
  };

  const attachDisplay = async (stream: MediaStream, label: string): Promise<void> => {
    const sysAudio = new MediaStream(stream.getAudioTracks());
    const tap = await capturePcm(sysAudio, (pcm) => onPcm('others', pcm));
    if (!tap) {
      closeStream(stream);
      throw new MeetingCaptureError('capture_failed', 'Could not tap shared screen audio.');
    }
    stopSys();
    displayStream = stream;
    sysTap = tap;
    currentLabel = label;
    for (const at of stream.getAudioTracks()) {
      at.addEventListener('ended', () => {
        if (displayStream === stream) onEnded?.('others');
      }, { once: true });
    }
  };

  // Call getDisplayMedia FIRST (before mic or RPC) so Chrome/Edge keeps the user gesture active.
  if (mode === 'online' || mode === 'screen') {
    const picked = await openDisplayAudio();
    try {
      await attachDisplay(picked.stream, picked.label);
    } catch (e) {
      cleanup();
      throw e;
    }
  }

  try {
    micStream = await openMic();
  } catch (e) {
    cleanup();
    throw new MeetingCaptureError('mic_denied', e instanceof Error ? e.message : String(e));
  }

  const micChannel: MeetingChannel = mode === 'in-person' ? 'room' : 'you';
  micTap = await capturePcm(micStream, (pcm) => onPcm(micChannel, pcm));
  if (!micTap) {
    cleanup();
    throw new MeetingCaptureError('capture_failed', 'Could not tap microphone audio.');
  }
  for (const at of micStream.getAudioTracks()) {
    at.addEventListener('ended', () => onEnded?.(micChannel), { once: true });
  }

  return {
    get screenLabel() { return currentLabel; },
    async switchScreen() {
      let picked: { stream: MediaStream; label: string };
      try {
        picked = await openDisplayAudio();
      } catch (e) {
        if (e instanceof MeetingCaptureError && e.code === 'cancelled') return null;
        throw e;
      }
      await attachDisplay(picked.stream, picked.label);
      return currentLabel;
    },
    stop: cleanup,
  };
}
