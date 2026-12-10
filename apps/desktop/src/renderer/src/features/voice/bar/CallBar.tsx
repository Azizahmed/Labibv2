// The menu bar's voice call: one card driven by voice mode (`useVoiceConversation`). On top the bot, what the call
// is doing and how long it has run; under it a level meter for whoever speaks; at the bottom Mute, Transcript,
// Settings and End. Transcript and Settings open inside the card, above the buttons. Built on the app's own kit
// (components/ui) and theme tokens. Settings: the voice (with a sample), the bot's reasoning effort, the language
// Whisper hears and the microphone. Hanging up ends voice mode, then the window closes (`onEnd`).
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { VOICE_OFFER, findVoiceModel, voiceFor, type Bot, type Settings, type Thread } from '@appubot/protocol';
import { heardWith } from '../models'; // LABIB
import { languageChoices, pickedModel } from '@appubot/chat-core';
import { BotAvatar, Button, FIELD_LABEL, Select, SettingsSegmented, cn } from '../../../components/ui';
import { Mic, MicOff, PhoneOff, Play, ScrollText, Settings as SettingsIcon, Stop } from '../../../components/ui/icons';
import { setThreadEffort, updateSettings, useThreadChoices } from '../../../lib/choices';
import { getState, useStore } from '../../../lib/store';
import { micDeviceId } from '../audio';
import { readingLanguage, speaker as reader, useReading } from '../speech';
import { endVoice, replyText, setVoiceInput, setVoiceMuted, useVoiceState, type VoicePhase } from '../useVoiceConversation';
import css from './CallBar.module.css';
// LABIB: the call bar's words, its voices and efforts in the interface's language (labib.chat.call.*)
import { getLocale } from '@appubot/chat-core';
import { effortWords } from '@labib/ui/appWords';
import { voiceNameWords } from '@labib/ui/chatWords';
import { t as say, useLocale } from '../../../lib/i18n';

type Panel = 'transcript' | 'settings';
type Said = { id: string; mine: boolean; text: string };

/** the reader's owner for a voice sample in Settings */
const SAMPLE = 'callbar-sample';
const METER_BARS = 21;

// LABIB: keys, said when drawn (labib.chat.call.*)
const STATUS: Record<VoicePhase, string> = {
  starting: 'labib.chat.call.connecting',
  listening: 'labib.chat.call.listening',
  transcribing: 'labib.chat.call.catching',
  thinking: 'labib.chat.call.thinking',
  speaking: 'labib.chat.call.speaking',
  offline: 'labib.chat.call.reconnecting',
  error: 'labib.chat.call.trouble',
};

function clock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

function languageLabel(code: string): string {
  // LABIB: the hearing people get is told a language: unpicked, it is Labib's own ("Same as Labib (العربية)")
  if (code === 'auto') return say('labib.hearing.language.app', { name: languageLabel(getLocale() === 'ar' ? 'ar' : 'en') });
  try {
    // LABIB: the language's name in the interface's language, not the system's
    return new Intl.DisplayNames([getLocale() === 'ar' ? 'ar' : navigator.language || 'en'], { type: 'language' }).of(code) ?? code;
  } catch {
    return code;
  }
}

/** The microphones this window can hear through, the system default first (names show once the mic is allowed). */
function useMicrophones(): { id: string; name: string }[] {
  const [mics, setMics] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!devices?.enumerateDevices) return;
    const read = () =>
      devices.enumerateDevices().then((all) => {
        const named = all
          .filter((d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications')
          .map((d, i) => ({ id: d.deviceId, name: d.label || `${say('labib.chat.call.microphone')} ${i + 1}` }));
        setMics([{ id: 'default', name: say('labib.chat.call.systemMic') }, ...named]); // LABIB: Arabic
      }, () => undefined);
    void read();
    devices.addEventListener('devicechange', read);
    return () => devices.removeEventListener('devicechange', read);
  }, []);
  return mics;
}

/** Everything said since the call began, then your words still being heard. */
function useSaid(threadId: string | null, since: number): Said[] {
  const convo = useStore((st) => (threadId ? st.convo[threadId] : undefined));
  const heard = useVoiceState((v) => (!v.muted && (v.phase === 'listening' || v.phase === 'transcribing') ? v.heard.trim() : ''));
  return useMemo(() => {
    const said: Said[] = [];
    for (const id of convo?.ids ?? []) {
      const m = convo?.byId[id];
      if (!m || m.createdAt < since - 2000) continue;
      const text = (m.role === 'agent' ? replyText(m) : m.parts.map((p) => (p.type === 'text' ? p.text : '')).join(' ')).trim();
      if (text) said.push({ id: m.id, mine: m.role !== 'agent', text });
    }
    const flat = (t: string) => t.split(/\s+/).join(' ');
    const lastMine = said.filter((x) => x.mine).pop();
    if (heard && (!lastMine || flat(lastMine.text) !== flat(heard))) said.push({ id: 'heard', mine: true, text: heard });
    return said;
  }, [convo, heard, since]);
}

/** A sample line read in one of the voices; picking it again stops it. */
function useSample(botName: string) {
  const [playing, setPlaying] = useState<string | null>(null);
  useEffect(() => {
    const done = (owner: string) => { if (owner === SAMPLE) setPlaying(null); };
    const off = reader.on({ idle: done, error: done });
    return () => { off(); reader.stop(SAMPLE); };
  }, []);
  const toggle = (voice: string) => {
    reader.stop(SAMPLE);
    if (playing === voice) { setPlaying(null); return; }
    const line = `Hi, I'm ${botName}. This is how I sound.`;
    setPlaying(voice);
    reader.enqueue(SAMPLE, line, readingLanguage(line), { voice });
  };
  return { playing, toggle };
}

/** Bars that rise from the middle with whoever speaks: the bot's reading level, or the mic's while you talk. */
function Meter({ who }: { who: 'bot' | 'you' | null }) {
  const bars = useRef<(HTMLSpanElement | null)[]>([]);
  useEffect(() => {
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const mid = (METER_BARS - 1) / 2;
    let level = 0;
    let prev = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - prev) / 1000);
      prev = now;
      const v = useVoiceState.getState();
      const goal = v.phase === 'speaking'
        ? Math.min(1, useReading.getState().level * 1.6)
        : !v.muted && v.phase === 'listening' ? Math.min(1, v.level * 1.4) : 0;
      level += (goal - level) * Math.min(1, dt * 10);
      bars.current.forEach((el, i) => {
        if (!el) return;
        const d = (i - mid) / mid;
        const wobble = still ? 1 : 0.7 + 0.3 * Math.sin(now / 130 + i * 1.9);
        el.style.transform = `scaleY(${Math.max(0.1, level * Math.exp(-2.4 * d * d) * wobble).toFixed(3)})`;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, []);
  return (
    <div className={css.meter} data-who={who ?? undefined} aria-hidden>
      {Array.from({ length: METER_BARS }, (_, i) => (
        <span key={i} ref={(el) => { bars.current[i] = el; }} />
      ))}
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className={FIELD_LABEL}>{label}</span>
      {children}
    </div>
  );
}

export function CallSettings({ bot, thread }: { bot: Bot; thread: Thread | null }) {
  const voice = useStore((st) => st.settings?.voice);
  const mics = useMicrophones();
  const [mic, setMic] = useState(() => micDeviceId() ?? 'default');
  const sample = useSample(bot.name);
  if (!voice) return null;

  const save = (patch: Partial<Settings['voice']>) => {
    const now = getState().settings;
    if (now) void updateSettings({ voice: { ...now.voice, ...patch } });
  };
  const tts = pickedModel('tts', voice);
  // LABIB: Labib's server speaks: a voice is picked here only once one on the device is offered again
  const voices = VOICE_OFFER.tts.length ? findVoiceModel(tts)?.voices ?? [] : [];
  const picked = voiceFor(tts, voice.voice);
  const pickedName = voiceNameWords(voices.find((v) => v.id === picked)?.name ?? picked); // LABIB: «صوت نسائي 1» in Arabic
  const efforts = thread?.efforts ?? [];
  // LABIB: the languages of the model people get; 'auto' is Labib's own language for one that can't find it itself
  const heard = heardWith(voice, getLocale());
  const languages = ['auto', ...languageChoices(heard.sttModel).filter((l) => l !== 'auto')];

  return (
    <div className="flex flex-col gap-3 px-3.5 py-3">
      {voices.length ? (
        <Row label={say('labib.chat.call.voice')}>
          <div className="flex items-center gap-1.5">
            <Select className="min-w-0 flex-1" aria-label={say('labib.chat.call.voice')} value={picked} onChange={(e) => { if (e.target.value !== voice.voice) save({ voice: e.target.value }); }}>
              {voices.map((v) => (
                <option key={v.id} value={v.id}>{v.about ? `${voiceNameWords(v.name)} · ${v.about}` : voiceNameWords(v.name)}</option>
              ))}
            </Select>
            <Button
              size="icon"
              icon={sample.playing === picked ? Stop : Play}
              aria-label={sample.playing === picked ? say('labib.chat.call.stopSample', { name: pickedName }) : say('labib.chat.call.hear', { name: pickedName })}
              title={say(sample.playing === picked ? 'labib.chat.call.stopSampleShort' : 'labib.chat.call.hearThis')}
              onClick={() => sample.toggle(picked)}
            />
          </div>
        </Row>
      ) : null}
      {thread && efforts.length > 1 ? (
        <Row label={say('labib.chat.call.effort')}>
          <SettingsSegmented
            label={say('labib.chat.call.effort')}
            value={thread.effortId ?? bot.effort ?? efforts[0]!.id}
            options={efforts.map((e) => ({ value: e.id, label: effortWords(e) }))}
            onChange={(id) => { if (id !== thread.effortId) void setThreadEffort(thread, id); }}
          />
        </Row>
      ) : null}
      {languages.length ? (
        <Row label={say('labib.chat.call.language')}>
          <Select aria-label={say('labib.chat.call.language')} value={voice.language === 'auto' ? 'auto' : heard.language} onChange={(e) => { if (e.target.value !== voice.language) save({ language: e.target.value }); }}>
            {languages.map((l) => <option key={l} value={l}>{languageLabel(l)}</option>)}
          </Select>
        </Row>
      ) : null}
      {mics.length ? (
        <Row label={say('labib.chat.call.microphone')}>
          <Select aria-label={say('labib.chat.call.microphone')} value={mic} onChange={(e) => { setMic(e.target.value); setVoiceInput(e.target.value === 'default' ? null : e.target.value); }}>
            {mics.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </Select>
        </Row>
      ) : null}
    </div>
  );
}

function CallTranscript({ said, botName }: { said: Said[]; botName: string }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [said]);
  return (
    <div ref={box} className="flex max-h-[240px] flex-col gap-2.5 overflow-y-auto overscroll-contain px-3.5 py-3" aria-live="polite">
      {said.length ? said.map((x) => (
        <div key={x.id} className={cn('flex flex-col gap-0.5', x.id === 'heard' && 'opacity-60')}>
          <span className="text-note font-semibold text-muted">{x.mine ? say('labib.chat.call.you') : botName}</span>
          <p dir="auto" className="whitespace-pre-wrap text-ui leading-snug text-fg">{x.text}</p>
        </div>
      )) : <p className="py-5 text-center text-note text-muted">{say('labib.chat.call.nothingYet') /* LABIB: Arabic */}</p>}
    </div>
  );
}

export function CallBar({
  bot,
  thread: reported,
  threadId,
  needsYou,
  ending,
  onEnd,
}: {
  bot: Bot;
  /** the call's thread (null until its first message makes one) */
  thread: Thread | null;
  threadId: string | null;
  /** an approval waits for the user in the app */
  needsYou: boolean;
  /** hang up now (the menu bar's End call) */
  ending: boolean;
  /** after the card has gone */
  onEnd: () => void;
}) {
  // an effort picked here shows at once and stays while the computer catches up (lib/choices.ts)
  const thread = useThreadChoices(reported ?? undefined) ?? null;
  const phase = useVoiceState((v) => v.phase);
  const muted = useVoiceState((v) => v.muted);
  const who = useVoiceState((v) => (v.phase === 'speaking' ? 'bot' : !v.muted && v.phase === 'listening' && v.level > 0.12 ? 'you' : null));
  const [panel, setPanel] = useState<Panel | null>(null);
  const [leaving, setLeaving] = useState(false);
  const [since] = useState(() => Date.now());
  const [now, setNow] = useState(since);
  const said = useSaid(threadId, since);
  const hungUp = useRef(false);
  const closeTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => { window.clearInterval(t); window.clearTimeout(closeTimer.current); };
  }, []);

  const hangUp = useCallback(() => {
    if (hungUp.current) return;
    hungUp.current = true;
    endVoice();
    reader.stop(SAMPLE);
    setPanel(null);
    setLeaving(true);
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    closeTimer.current = window.setTimeout(onEnd, still ? 0 : 200);
  }, [onEnd]);

  useEffect(() => { if (ending) hangUp(); }, [ending, hangUp]);

  // Escape closes the open panel, else ends the call
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      if (panel) setPanel(null);
      else hangUp();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [panel, hangUp]);

  const toggle = (p: Panel) => setPanel((open) => (open === p ? null : p));
  const mood = needsYou ? 'needs-you' : phase === 'thinking' || phase === 'transcribing' ? 'working' : 'rest';
  useLocale(); // LABIB: drawn again in the new language
  const status = say(muted && phase === 'listening' ? 'labib.chat.call.muted' : STATUS[phase]);

  return (
    <section data-call-hit="" aria-label={say('labib.call.region', { name: bot.name }) /* LABIB: Arabic */} className={cn(css.card, leaving && css.leaving)}>
      <header className="flex items-center gap-2.5 px-3.5 pt-3.5">
        <BotAvatar bot={bot} size={36} mood={mood} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-copy font-semibold tracking-ui">{bot.name}</div>
          <div className="truncate text-note text-muted" aria-live="polite">{status}</div>
        </div>
        <span className="text-note tabular-nums text-muted">{clock(now - since)}</span>
      </header>

      <Meter who={who} />

      {panel ? (
        <div className="hairline-t hairline-b">
          {panel === 'settings' ? <CallSettings bot={bot} thread={thread} /> : <CallTranscript said={said} botName={bot.name} />}
        </div>
      ) : null}

      <footer className="flex items-center gap-1.5 p-3">
        <Button
          size="icon"
          variant={muted ? 'primary' : 'secondary'}
          icon={muted ? MicOff : Mic}
          aria-label={say(muted ? 'labib.call.unmute' : 'labib.call.mute')}
          aria-pressed={muted}
          title={say(muted ? 'labib.call.unmute' : 'labib.call.mute')}
          onClick={() => setVoiceMuted(!muted)}
        />
        <Button
          size="icon"
          variant={panel === 'transcript' ? 'primary' : 'secondary'}
          icon={ScrollText}
          aria-label={say('labib.chat.call.transcript')}
          aria-expanded={panel === 'transcript'}
          title={say('labib.chat.call.transcript')}
          onClick={() => toggle('transcript')}
        />
        <Button
          size="icon"
          variant={panel === 'settings' ? 'primary' : 'secondary'}
          icon={SettingsIcon}
          aria-label={say('labib.chat.call.settings')}
          aria-expanded={panel === 'settings'}
          title={say('labib.chat.call.settingsShort')}
          onClick={() => toggle('settings')}
        />
        <Button className="ms-auto" variant="danger" icon={PhoneOff} onClick={hangUp}>{say('labib.chat.call.end') /* LABIB: Arabic, logical margin */}</Button>
      </footer>
    </section>
  );
}
