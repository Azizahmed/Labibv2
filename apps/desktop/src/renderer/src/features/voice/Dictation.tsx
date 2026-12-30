// Dictation: the composer's mic button, left of its round button (voice mode, send, stop). At rest a quiet round
// control (a faint fill and hairline, the mic); a click listens, and the button turns into a live strip of the mic's
// level with the time, a quiet ✕ (throw it away) and a filled ✓ (Done: what was heard is added to the draft).
// `round`: a group room's voice button in Send's place, in the room's colour; its Done is ↑ (what was heard is sent).
// The speech model downloads on first use (the chat's notice shows how far).
// LABIB: in the languages TinyASR hears (Arabic, English) dictation is live: this window hears by itself
// (@labib/dictation), the words show in the box while they are said (`onLive`), and Done puts the text heard over the
// whole recording there. The computer's own model is the backup when that can't run.
import { useEffect, useRef, useState, type CSSProperties, type MutableRefObject } from 'react';
import { getLocale } from '@appubot/chat-core';
import { VOICE_MAX_SECONDS } from '@appubot/protocol';
import { ArrowUp, Check, MicSolid, VoiceWave, X } from '../../components/ui/icons';
import { Icon, Spinner, Tooltip, cn } from '../../components/ui';
import { call } from '../../lib/actions';
import { errorMessage, gateway, localGateway, rpc } from '../../lib/gateway';
import { useShallow } from 'zustand/react/shallow';
import { getState, pushToast, setState, useStore } from '../../lib/store';
import { useLocale, useT } from '../../lib/i18n';
import { capturePcm, closeStream, createMeter, createRecorder, openMic, recordingToPcm16, toBase64, type Meter, type PcmCapture, type Recording } from './audio';
import { clock, heardLanguage, percent, readiness } from './models';
import { followMacDownload, useMacVoice, useVoiceRoute } from './macVoice';
import { askedForVoice } from './DownloadNotice';
import { voiceNotice } from '@labib/ui/voiceCloud'; // LABIB: cloud voice's fallback line
import { hearsLive, startDictation, type Dictation as LiveDictation } from '@labib/dictation'; // LABIB: live dictation

/** LABIB: a live dictation as the box shows it: the words so far, and the model's download while it runs */
export interface LiveSaid { text: string; progress: number | null }
/** LABIB: the dictation going on, for the box's own keys (Enter: done, Escape: throw it away) */
export interface DictationKeys { finish(): void; discard(): void }

/** LABIB: a live dictation going on: `here`, its model is on this device and ran */
interface Hearing { said: LiveDictation; pcm: PcmCapture | null; here: boolean }

/** LABIB: a live dictation may be longer than a recording the computer's model takes */
const LIVE_MAX_SECONDS = 600;

/** LABIB: whether this window hears the language people speak here by itself */
const useHearsLive = (): boolean => { const ui = useLocale(); return useStore((s) => hearsLive(heardLanguage(s.settings?.voice, ui))); };
/** LABIB: whether a box can offer dictation: this window hears it, or a computer does */
export function useCanDictate(): boolean { const live = useHearsLive(); return useVoiceRoute().hear !== null || live; }

type DictationState = 'idle' | 'opening' | 'recording' | 'transcribing';

/** A quiet round control in the composer: a faint fill and hairline, the glyph a step back from the text (+, the mic, ✕). */
export const QUIET_ROUND =
  'ab-press ab-pill squircle flex size-7 shrink-0 items-center justify-center rounded-control bg-fg/[.06] text-fg/60 shadow-[inset_0_0_0_.5px_color-mix(in_srgb,var(--ab-fg)_9%,transparent)] hover:bg-fg/10 hover:text-fg focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)] disabled:opacity-50';

/** how many bars the listening strip draws: the newest on the right */
const BARS = 18;

/** The mic's level while it listens: the last `BARS` readings as bars, and the time (LABIB: with the live model's download before them, the first time). */
function ListeningStrip({ levels, elapsed, progress }: { levels: number[]; elapsed: number; progress: number | null }) {
  return (
    <span aria-hidden className="flex h-7 shrink-0 items-center gap-2 pe-1 ps-1.5">
      {progress !== null ? <span className="flex items-center gap-1 text-note text-muted tabular-nums"><Spinner size={11} /><bdi>{percent(progress)}</bdi></span> : null}
      <span className="flex h-5 items-center gap-[2px]">
        {Array.from({ length: BARS }, (_, i) => {
          const v = levels[levels.length - BARS + i] ?? 0;
          return <span key={i} className="w-[2.5px] rounded-full bg-fg/70 transition-[height] duration-75" style={{ height: `${Math.round(3 + v * 17)}px` }} />;
        })}
      </span>
      <span className="text-note text-muted tabular-nums">{clock(elapsed)}</span>
    </span>
  );
}

export function DictateButton({ onText, disabled, round, className, style, onActive, onLive, keys }: {
  onText: (text: string) => void; disabled?: boolean; round?: boolean; className?: string;
  /** the round button's own colours (a group room's) */
  style?: CSSProperties;
  /** told while the microphone is in use here (opening, recording, writing it down): the composer keeps voice mode off it meanwhile */
  onActive?: (on: boolean) => void;
  /** LABIB: a live dictation's words, each time they change (`onText` then gives the text to keep in their place); null: take them out */
  onLive?: (said: LiveSaid | null) => void;
  /** LABIB: set while it listens */
  keys?: MutableRefObject<DictationKeys | null>;
}) {
  const t = useT();
  // who hears: the computer on screen, or this Mac's own speech model when that one hears nothing (voiceRoute.ts)
  const route = useVoiceRoute();
  const onMac = route.hear === 'mac';
  // LABIB: live, in this window, whatever the computer on screen hears
  const hears = useHearsLive() && !!onLive;
  const supported = hears || route.hear !== null;
  // `readiness` makes a new object each time: compared field by field, or the selector re-renders without end
  // LABIB: one speech model, and the server reads: calls and dictation need the same
  const screenModels = useStore(useShallow((s) => readiness(s.voice, s.settings)));
  const macModels = useMacVoice(useShallow((m) => readiness(m.voice, m.settings)));
  const models = onMac ? macModels : screenModels;
  // the mocks show it listening with `?dictating=1` (no microphone there)
  const mockListening = !!import.meta.env.VITE_APPUBOT_MOCK && new URLSearchParams(location.search).get('dictating') === '1';
  const [state, setDictation] = useState<DictationState>(mockListening ? 'recording' : 'idle');
  const [elapsed, setElapsed] = useState(mockListening ? 4200 : 0);
  const [levels, setLevels] = useState<number[]>(() => (mockListening ? Array.from({ length: BARS }, (_, i) => Math.abs(Math.sin(i * 0.9)) * 0.8) : []));
  // LABIB: `live`, the words heard while they are said (null: heard at the end, by the computer's model)
  const live = useRef<{ stream: MediaStream; rec: Recording; timer: ReturnType<typeof setInterval>; meter: Meter | null; live: Hearing | null } | null>(null);
  const [progress, setProgress] = useState<number | null>(null); // LABIB: the live model's download
  const said = useRef(''); // LABIB: the live words, as last shown
  const show = useRef(onLive);
  show.current = onLive;
  const backup = useRef(false); // LABIB: the computer's own model can hear the recording if live can't
  backup.current = route.hear !== null && models.state === 'ready';
  const text = useRef(onText);
  text.current = onText;
  const active = useRef(onActive);
  active.current = onActive;
  const busy = state !== 'idle';
  useEffect(() => { active.current?.(busy); }, [busy]);
  useEffect(() => () => active.current?.(false), []);

  const release = () => {
    const l = live.current;
    live.current = null;
    if (!l) return null;
    clearInterval(l.timer);
    l.meter?.stop();
    l.live?.pcm?.stop(); // LABIB
    setProgress(null);
    return l;
  };

  // leaving the chat throws a recording away (LABIB: the live words already in the box stay in its draft)
  const gone = useRef(false);
  useEffect(() => { gone.current = false; return () => { gone.current = true; const l = release(); if (l) { l.live?.said.cancel(); l.rec.discard(); closeStream(l.stream); } }; }, []);

  const finish = async () => {
    const l = release();
    if (!l) return;
    setDictation('transcribing');
    try {
      const blob = await l.rec.stop();
      closeStream(l.stream);
      // LABIB: live: the text heard over the whole recording; the computer's model only when that failed
      if (l.live) {
        const kept = await l.live.said.finish().then((s) => s.trim(), () => null);
        if (kept === null && !backup.current) { if (!gone.current) lost(l.live.here); return; }
        if (kept !== null) {
          if (gone.current) return;
          if (kept) text.current(kept);
          else { show.current?.(null); pushToast({ title: t('labib.chat.dictate.nothingHeard'), body: t('labib.chat.dictate.closer'), level: 'info' }); }
          return;
        }
      }
      const { pcm16 } = await recordingToPcm16(blob);
      const res = await (onMac ? localGateway() : gateway()).call('voice.transcribe', { audio: toBase64(pcm16), format: 'pcm16' }, { timeoutMs: 120_000 });
      voiceNotice(res.notice, pushToast); // LABIB: the cloud provider failed and this computer heard it
      const heard = res.text.trim();
      if (heard) text.current(heard);
      else { if (l.live && !said.current) show.current?.(null); pushToast({ title: t('labib.chat.dictate.nothingHeard'), body: t('labib.chat.dictate.closer'), level: 'info' }); } // LABIB: Arabic; live words stay
    } catch (e) {
      pushToast({ title: t('labib.chat.dictate.couldNotWrite'), body: errorMessage(e), level: 'error' }); // LABIB: Arabic
    } finally {
      setDictation('idle');
    }
  };

  /** ✕: what was said so far is thrown away */
  const discard = () => {
    const l = release();
    if (!l) return;
    l.rec.discard();
    closeStream(l.stream);
    l.live?.said.cancel(); // LABIB: and its words leave the box
    show.current?.(null);
    setDictation('idle');
  };

  /** LABIB: live couldn't hear and there is no backup: the words already in the box stay there */
  const lost = (here: boolean) => {
    if (!said.current) show.current?.(null);
    pushToast(here
      ? { title: t('labib.chat.dictate.couldNotWrite'), level: 'error' }
      : { title: t('labib.chat.dictate.modelFailed'), body: t('labib.chat.dictate.modelRetry'), level: 'error' });
  };

  /** LABIB: live can't go on (its model didn't download): the recording goes to the computer's model at Done, or there is nothing to wait for */
  const liveFailed = () => {
    setProgress(null);
    if (backup.current) { show.current?.({ text: said.current, progress: null }); return; }
    const l = release();
    if (!l) return;
    l.rec.discard();
    closeStream(l.stream);
    lost(!!l.live?.here);
    setDictation('idle');
  };

  const start = async () => {
    if (hears) return listen(true); // LABIB: nothing to wait for: what is said while the model downloads is heard too
    if (models.state === 'unsupported') return;
    if (models.state !== 'ready') {
      // the download (maybe already running in the background) is shown above the composer from now on
      if (!onMac) askedForVoice();
      if (models.state === 'downloading') return;
      // this Mac's own model: fetched here, and followed here (its events aren't, with another computer on screen)
      const st = onMac
        ? await localGateway().call('voice.prepare', { only: 'speech' }).catch((e: unknown) => { pushToast({ title: t('labib.chat.dictate.modelFailed'), body: errorMessage(e), level: 'error' }); return null; })
        : await call('voice.prepare', undefined, { errorTitle: t('labib.chat.dictate.modelFailed') }); // LABIB: Arabic
      if (st) {
        if (onMac) {
          useMacVoice.setState({ voice: st }); followMacDownload();
          // this Mac's download isn't the line above the composer here (another computer is on screen)
          pushToast({ title: t('labib.chat.dictate.modelDownloading'), body: t('labib.chat.dictate.modelOnce'), level: 'info' }); // LABIB: Arabic
        } else setState({ voice: st });
      }
      return;
    }
    return listen(false);
  };

  const listen = async (inWindow: boolean) => {
    setDictation('opening');
    // the speech model loads while you speak, not after (the first dictation in a while would wait a second for it)
    if (!inWindow) void (onMac ? localGateway().call('voice.warm', { only: 'speech' }) : rpc('voice.warm')).catch(() => undefined);
    try {
      const stream = await openMic();
      if (gone.current) { closeStream(stream); return; } // LABIB: the chat was left while the microphone opened
      const rec = createRecorder(stream);
      // LABIB: the words heard while they are said
      let hearing: Hearing | null = null;
      said.current = '';
      if (inWindow) {
        let loading: number | null = null;
        const tell = () => show.current?.({ text: said.current, progress: loading });
        const dictation = startDictation({
          language: heardLanguage(getState().settings?.voice, getLocale()),
          onText: (words) => { said.current = words; tell(); },
          onProgress: (p) => { if (p === null && hearing) hearing.here = true; loading = p; setProgress(p); tell(); },
          onFailed: liveFailed,
        });
        const h: Hearing = { said: dictation, pcm: null, here: false };
        hearing = h;
        tell();
        void capturePcm(stream, (pcm) => dictation.push(pcm)).then((c) => {
          if (live.current?.live === h) { h.pcm = c; if (!c) { dictation.cancel(); liveFailed(); } } else c?.stop();
        });
      }
      const startedAt = Date.now();
      setElapsed(0);
      setLevels([]);
      let meter: Meter | null = null;
      try { meter = createMeter(stream, (level) => setLevels((ls) => [...ls.slice(1 - BARS * 2), level])); } catch { meter = null; }
      const timer = setInterval(() => {
        const ms = Date.now() - startedAt;
        setElapsed(ms);
        if (ms >= (inWindow ? LIVE_MAX_SECONDS : VOICE_MAX_SECONDS) * 1000 - 1000) void finish(); // LABIB: live
      }, 250);
      live.current = { stream, rec, timer, meter, live: hearing };
      setDictation('recording');
    } catch (e) {
      setDictation('idle');
      pushToast({ title: t('labib.chat.dictate.noMic'), body: errorMessage(e), level: 'error' }); // LABIB: Arabic
    }
  };

  const recording = state === 'recording';
  if (keys) keys.current = recording ? { finish: () => void finish(), discard } : null; // LABIB
  if (!supported) return null;
  if (recording) {
    return (
      <span className="flex shrink-0 items-center gap-1">
        <ListeningStrip levels={levels} elapsed={elapsed} progress={progress} />
        <Tooltip label={t('labib.chat.dictate.discard')} side="top">{/* LABIB: in the interface's language */}
          <button type="button" aria-label={t('labib.chat.dictate.discard')} onClick={discard} className={QUIET_ROUND}>
            <Icon icon={X} size={14} strokeWidth={2.2} />
          </button>
        </Tooltip>
        <Tooltip label={round ? t('labib.chat.dictate.send') : t('composer.dictateStop')} side="top">{/* LABIB: in the interface's language */}
          <button
            type="button"
            data-recording=""
            aria-label={round ? t('labib.chat.dictate.send') : t('composer.dictateStop')} // LABIB: in the interface's language
            onClick={() => void finish()}
            style={round ? style : undefined}
            className={round ? cn(className, 'size-7') : 'ab-press ab-pill squircle flex size-7 shrink-0 items-center justify-center rounded-control bg-fg text-[color:var(--ab-inverse)] transition-[filter] duration-100 hover:brightness-90 focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]'}
          >
            <Icon icon={round ? ArrowUp : Check} size={round ? 15 : 14} strokeWidth={2.4} />
          </button>
        </Tooltip>
      </span>
    );
  }
  const label = round ? t('labib.chat.dictate.speak') : t('composer.dictate'); // LABIB: Arabic
  const tip = !hears && models.state === 'downloading' ? t('labib.chat.dictate.modelProgress', { percent: percent(models.progress) }) : label;
  return (
    <Tooltip label={tip} side="top">
      <button
        type="button"
        aria-label={label}
        aria-pressed={false}
        disabled={disabled || state === 'opening' || state === 'transcribing'}
        onClick={() => void start()}
        style={round ? style : undefined}
        className={round ? className : cn(QUIET_ROUND, className)}
      >
        {state === 'transcribing' || state === 'opening' ? <Spinner size={13} /> : <Icon icon={round ? VoiceWave : MicSolid} size={16} />}
      </button>
    </Tooltip>
  );
}
