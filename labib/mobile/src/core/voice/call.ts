/**
 * A voice call with a bot on the phone: the desktop's voice mode (features/voice/useVoiceConversation.ts `Session`),
 * the same loop with the same parts. It listens; what you say is heard phrase by phrase while you speak (`Hearing`),
 * Silero's VAD says what is speech (`VadFeed`, never loudness alone), the turn ends sooner after a finished sentence
 * than mid-sentence (`endQuietMs`), and audio far fainter than your voice (or a silence hallucination) is never sent.
 * What you said goes to the bot (`chat.send`, or answers its question); the reply is read aloud as it streams, piece by
 * piece (`speakableEnd`). The mic stays open while the bot speaks: a voice clearly louder than its echo makes a
 * candidate, the reading is ducked while those words are heard, and only words that aren't the bot's own cut it short
 * (`verifyCutIn`); Interrupt cuts it at once. Speech within `GRACE_MS` of a sent turn, before the reply makes a sound,
 * continues it. Not here: the desktop's recording upload (a phone's call sends words only) and its Mac route.
 *
 * Pure: the microphone, hearing, sending and the store are passed in (src/platform/voiceCall.ts in the app, fakes in
 * tests).
 */
import type { Message, SpeechLanguage } from '@appubot/protocol';
import {
  GRACE_MS, Hearing, TurnDetector, VERIFY_PRE_MS, VadFeed, VoiceActivity, VoiceLevel, createLoudness, endQuietMs,
  firstClauseMin, joinSegments, junkHeard, novelty, ownWords, speakableEnd, speakablePiece, stepLoudness, tooQuiet,
  verifyCutIn, type HeardTurn, type VadModel,
} from './shared';
import type { Speaker, SpeechWhy } from './speaker';

const SAID_KEEP = 4;
const VERIFY_TIMEOUT_MS = 10_000;
/** Silence before ending a turn before intermediate text has arrived, and cap for open pauses so turns stay crisp. */
export const OPEN_END_QUIET_MS = 650;
export const WHOLE_END_QUIET_MS = OPEN_END_QUIET_MS;
export const MAX_OPEN_QUIET_MS = 900;
export const PHONE_FIRST_CLAUSE_MIN = 16;

export type CallPhase = 'starting' | 'listening' | 'transcribing' | 'thinking' | 'speaking' | 'offline' | 'error';

export interface CallState {
  phase: CallPhase;
  muted: boolean;
  /** what you said: live while you speak, then the message sent */
  heard: string;
  /** the part of the reply being read now */
  said: string;
  /** the mic's loudness now, 0..1 */
  level: number;
  /** an error code or words the screen shows */
  error: string | null;
  /** the replies the voice couldn't speak in this call (message id → why): the call's board writes them out */
  unspoken: Record<string, SpeechWhy>;
}

export const CALL_IDLE: CallState = { phase: 'starting', muted: false, heard: '', said: '', level: 0, error: null, unspoken: {} };

/** One chunk of the microphone: 16 kHz samples, Silero's probability per 512-sample frame (null: no VAD), its dBFS. */
export interface MicChunk { pcm: Int16Array; probs: number[] | null; db: number }

export interface CallDeps {
  now(): number;
  sleep(ms: number): Promise<void>;
  /** opens the microphone; chunks come until `closeMic` */
  openMic(onChunk: (c: MicChunk) => void): Promise<void>;
  closeMic(): void;
  /** heard on the phone or the computer, whichever the call uses */
  hear(pcm: Int16Array, timeoutMs?: number): Promise<string>;
  speaker: Speaker;
  /** the line to the computer is up */
  connected(): boolean;
  /** your words to the bot: `chat.send` in its chat (null thread: its first message makes one) */
  send(text: string, threadId: string | null): Promise<{ threadId: string; replyId: string }>;
  /** your words answer the question the bot waits on. LABIB: false when the computer no longer has it (they go as a message) */
  answer(questionId: string, text: string): Promise<boolean | void>;
  cancel(threadId: string): Promise<void>;
  /** a message of the chat as the phone holds it now */
  message(threadId: string, id: string): Message | undefined;
  /** the question the bot waits on in the chat (the message it is in) */
  openQuestion(threadId: string): { questionId: string; messageId: string } | null;
  /** loads (and keeps loaded) what hears and reads; throws with a reason when it can't */
  prepare(): Promise<void>;
  /** the reading's language for a reply's words so far */
  readingLanguage(text: string): SpeechLanguage;
  /** a slow model or a language other than English: turns wait longer */
  careful(): boolean;
  /** the speech model hears a whole turn better than its pieces (Whisper, IndicConformer) */
  hearsWhole(): boolean;
  /** the account has spoken minutes again (after they ran out or it was signed out); none: never asked again in this call */
  canSpeak?(): boolean;
  /** the voice reads far away (the computer's): the first piece is longer */
  readsFar(): boolean;
  onState(s: CallState): void;
  /** timing and state only: never the words heard or read (they are personal data) */
  log?(what: string, data?: Record<string, unknown>): void;
  /** per-turn latency breakdown (ms) reported when the first spoken chunk begins playing */
  onTiming?(t: { sttMs: number | null; botMs: number | null; ttsMs: number | null }): void;
}

interface Reply {
  id: string;
  threadId: string;
  spoken: number;
  done: boolean;
  language: SpeechLanguage | null;
  seen: Message | null;
  awaiting: boolean;
  pieces: number;
}

interface Check { at: number; onset: number; ended: boolean }

interface Sent {
  text: Promise<string>;
  until: number;
  played: boolean;
  continued: boolean;
  threadId: string | null;
  messageId: string | null;
}

/** The words of a reply so far: its text parts, not thoughts, tool calls or plans. */
export function replyText(m: Message): string {
  return m.parts.flatMap((p) => (p.type === 'text' && p.text.trim() ? [p.text] : [])).join('\n\n');
}

/** Silero's probabilities as they came with the microphone's chunks, handed to `VadFeed` frame by frame. */
export class QueuedVad implements VadModel {
  private probs: number[] = [];
  add(probs: readonly number[]): void { for (const p of probs) this.probs.push(p < 0 ? 0 : p); }
  prob(): Promise<number> { return Promise.resolve(this.probs.shift() ?? 0); }
  reset(): void { this.probs = []; }
}

export class Call {
  alive = true;
  private s: CallState = CALL_IDLE;
  private ready = false;
  private micOpen = false;
  private hearing: Hearing | null = null;
  /** a recording is under way (the desktop's `rec`) */
  private recording = false;
  private readonly det = new TurnDetector();
  private vadFeed: VadFeed | null = null;
  private vadModel = new QueuedVad();
  private readonly activity = new VoiceActivity();
  private readonly voiceLevel = new VoiceLevel();
  private loudness = createLoudness();
  private loudDbs: number[] = [];
  private peakDb = -100;
  private last: Sent | null = null;
  private joined: Sent | null = null;
  private overlap = false;
  private verified = false;
  private check: Check | null = null;
  private said: string[] = [];
  private readonly owners = new Set<string>();
  private speakError: string | null = null;
  private reply: Reply | null = null;
  /**
   * why nothing more is asked of the voice in this call (signed out, the minutes ran out, speech isn't set up): every
   * reply after it is written on the board without asking again, until the account has minutes again (`d.canSpeak`)
   */
  private noSpeech: SpeechWhy | null = null;
  private readonly offSpeaker: () => void;
  private turnSttMs: number | null = null;
  private turnSentAt: number | null = null;
  private turnBotMs: number | null = null;
  private turnFirstPieceAt: number | null = null;

  private quietWhy(): SpeechWhy | null {
    if (this.noSpeech && this.d.canSpeak?.()) this.noSpeech = null;
    return this.noSpeech;
  }

  /** the call's board writes this reply out, with why in one line */
  private writeOut(id: string, why: SpeechWhy): void {
    if (this.s.unspoken[id] !== why) this.set({ unspoken: { ...this.s.unspoken, [id]: why } });
  }

  constructor(private readonly d: CallDeps, readonly botId: string, public threadId: string | null) {
    this.offSpeaker = d.speaker.on({
      start: (owner, text) => {
        this.said = [...this.said, text].slice(-SAID_KEEP);
        if (this.last && owner === this.last.messageId) this.last.played = true;
        const r = this.reply;
        if (!r || owner !== r.id) return;
        if (this.turnFirstPieceAt !== null) {
          const ttsMs = Math.max(0, this.d.now() - this.turnFirstPieceAt);
          this.turnFirstPieceAt = null;
          this.d.onTiming?.({ sttMs: this.turnSttMs, botMs: this.turnBotMs, ttsMs });
        }
        this.log('reading', { chars: text.length });
        if (this.speakError && this.s.error === this.speakError) this.set({ error: null });
        this.speakError = null;
        this.set({ phase: 'speaking', said: text });
      },
      idle: (owner) => { if (owner === this.reply?.id) this.readingPaused(); },
      error: (owner, message) => {
        if (!this.owners.has(owner)) return;
        this.log('reading error', { message });
        this.speakError = 'speak';
        this.set({ error: this.speakError });
      },
      // the voice can't speak this reply: the call goes on, and the board writes the reply out with why
      unspoken: (owner, why) => {
        if (!this.owners.has(owner)) return;
        this.log('reply not spoken', { why });
        if (why === 'signed_out' || why === 'allowance' || why === 'off') this.noSpeech = why;
        this.writeOut(owner, why);
      },
    });
  }

  get state(): CallState { return this.s; }
  private set(patch: Partial<CallState>): void { this.s = { ...this.s, ...patch }; this.d.onState(this.s); }
  private log(what: string, data?: Record<string, unknown>): void { this.d.log?.(what, data); }

  async start(): Promise<void> {
    this.set({ phase: 'starting', error: null });
    if (!this.d.connected()) { this.set({ phase: 'offline' }); return; }
    try {
      await this.d.prepare();
      if (!this.alive) return;
      this.ready = true;
      if (this.s.muted) this.settle();
      else await this.openMic();
    } catch (e) {
      if (this.alive) this.set({ phase: 'error', error: e instanceof Error ? e.message : String(e) });
    }
  }

  private async openMic(): Promise<void> {
    if (this.micOpen) return;
    this.micOpen = true;
    this.vadModel = new QueuedVad();
    const feed = new VadFeed(
      (pcm, prob) => {
        if (this.vadFeed !== feed) return;
        if (prob !== null) this.activity.frame(prob);
        this.hearing?.push(pcm, prob);
      },
      (e) => this.log('vad failed', { message: String(e) }),
    );
    feed.use(this.vadModel);
    this.vadFeed = feed;
    this.activity.reset();
    this.newRecording();
    this.settle();
    try {
      await this.d.openMic((c) => this.onChunk(feed, c));
    } catch (e) {
      this.micOpen = false;
      this.vadFeed = null;
      throw e;
    }
  }

  /** a chunk of the microphone: through the VAD to hearing, then one meter tick (after its frames are in) */
  private onChunk(feed: VadFeed, c: MicChunk): void {
    if (!this.alive || this.vadFeed !== feed) return;
    if (c.probs) this.vadModel.add(c.probs);
    else if (feed.active) feed.use(null);
    feed.push(c.pcm);
    const level = stepLoudness(this.loudness, c.db);
    void feed.drain().then(() => { if (this.vadFeed === feed) this.onLevel(level, this.d.now(), c.db); });
  }

  private closeMic(): void {
    this.dropCheck();
    this.vadFeed?.use(null);
    this.vadFeed = null;
    this.recording = false;
    this.hearing = null;
    if (this.micOpen) this.d.closeMic();
    this.micOpen = false;
    this.set({ level: 0 });
  }

  private newRecording(): void {
    this.dropCheck();
    this.recording = this.micOpen;
    const h = this.micOpen
      ? new Hearing(
        (pcm) => this.d.hear(pcm).then((text) => { this.log('heard', { ms: Math.round(pcm.length / 16), chars: text.length }); return text; }),
        (text) => { if (this.alive && this.hearing === h) this.set({ heard: text }); },
        {
          quiet: (peak) => tooQuiet(peak, this.voiceLevel.db),
          junk: (text, peak) => junkHeard(text, peak, this.voiceLevel.db),
          whole: this.d.hearsWhole(),
        },
      )
      : null;
    this.hearing = h;
    this.overlap = !!this.d.speaker.state.owner;
    this.verified = false;
    this.loudDbs = [];
    this.peakDb = -100;
    this.joined = null;
    this.det.reset(this.d.now(), !!this.reply && !this.reply.awaiting);
  }

  private dropCheck(): void {
    if (!this.check) return;
    this.check = null;
    this.d.speaker.duck(false);
  }

  private readAloud(): string { return this.said.join(' '); }

  private settle(): void {
    if (!this.alive) return;
    const r = this.reply;
    const phase: CallPhase = !this.d.connected() ? 'offline'
      : !this.ready ? 'starting'
        : r && !r.awaiting ? (this.d.speaker.state.owner === r.id ? 'speaking' : 'thinking')
          : this.s.phase === 'transcribing' ? 'transcribing' : 'listening';
    this.set({ phase });
  }

  private onLevel(level: number, now: number, db: number): void {
    if (!this.alive) return;
    this.set({ level });
    if (!this.recording) return;
    const out = this.d.speaker.state;
    if (out.owner) this.overlap = true;
    this.peakDb = Math.max(this.peakDb, db);
    const last = this.hearing?.lastText ?? null;
    this.det.endQuietMs = last === null
      ? OPEN_END_QUIET_MS
      : Math.min(endQuietMs(last, this.d.careful()), MAX_OPEN_QUIET_MS);
    const vad = this.vadFeed?.active ? this.activity.take() : undefined;
    const signal = this.det.feed(level, now, out.owner ? out.level : 0, db, vad);
    if (this.det.speechTick && !out.owner) this.loudDbs.push(this.det.db);
    switch (signal) {
      case 'speech':
        this.log('turn start');
        this.speakError = null;
        this.set({ heard: '', error: null });
        this.hearing?.accept();
        this.tryJoin(now);
        break;
      case 'candidate':
        if (this.tryJoin(now)) { this.set({ heard: '', error: null }); this.hearing?.accept(); break; }
        void this.checkCutIn(now);
        break;
      case 'end':
        if (this.check) { this.check.ended = true; return; }
        void this.finishTurn();
        return;
      case 'restart': this.newRecording(); return;
      default: break;
    }
  }

  private async checkCutIn(now: number): Promise<void> {
    const c = this.det.candidate;
    const hearing = this.hearing;
    if (!this.recording || !c || !hearing) return;
    const check: Check = { at: now, onset: now - c.runMs, ended: false };
    this.check = check;
    this.d.speaker.duck(true);
    this.log('cut-in?', { mic: c.level, echo: c.echo, need: c.need, ms: c.runMs });
    const live = () => this.alive && this.check === check && this.hearing === hearing;
    const verdict = await verifyCutIn(c.runMs, {
      audio: async (ms) => hearing.tail(ms),
      hear: (pcm) => this.d.hear(pcm, VERIFY_TIMEOUT_MS),
      read: () => this.readAloud(),
      loud: () => this.det.loudAt(this.d.now()),
      live,
      sleep: (ms) => this.d.sleep(ms),
      now: () => this.d.now(),
    });
    if (!verdict || !live()) return;
    this.check = null;
    if (!verdict.cut) {
      this.log('cut-in rejected', { chars: verdict.text.length, why: verdict.reason });
      this.d.speaker.duck(false);
      this.newRecording();
      this.settle();
      return;
    }
    this.log('cut-in', { chars: verdict.text.length });
    this.verified = true;
    hearing.cutIn(this.d.now() - check.onset + VERIFY_PRE_MS);
    this.set({ heard: verdict.text, error: null });
    this.interrupt(true);
    this.d.speaker.duck(false);
    if (check.ended) void this.finishTurn();
  }

  private tryJoin(now: number): boolean {
    const s = this.last;
    if (!s || s.played || s.continued || now > s.until || this.joined) return false;
    this.last = null;
    this.joined = s;
    s.continued = true;
    this.log('turn continued', { sent: !!s.messageId });
    if (s.messageId) void this.cancelSent(s);
    return true;
  }

  private async cancelSent(s: Sent): Promise<void> {
    const r = this.reply;
    if (r && r.id === s.messageId) {
      this.reply = null;
      this.d.speaker.stop(r.id);
      this.set({ said: '' });
    }
    if (this.joined === s) this.det.guard = false;
    this.settle();
    if (!s.threadId) return;
    await this.d.cancel(s.threadId).catch(() => undefined);
  }

  private async finishTurn(): Promise<void> {
    if (!this.recording) return;
    const hearing = this.hearing;
    const vet = this.overlap && !this.verified ? this.readAloud() : null;
    const dbs = this.loudDbs;
    const peak = this.peakDb;
    const voiceDb = this.voiceLevel.db;
    const joined = this.joined;
    this.recording = false;
    this.hearing = null;
    let said!: (text: string) => void;
    const sent: Sent = { text: new Promise((r) => { said = r; }), until: Infinity, played: false, continued: false, threadId: null, messageId: null };
    this.last = sent;
    if (this.micOpen) this.newRecording();
    this.set({ phase: 'transcribing' });
    try {
      let text = '';
      let heard: HeardTurn | null = null;
      const sttStartedAt = this.d.now();
      if (tooQuiet(peak, voiceDb)) this.log('turn dropped', { why: 'too quiet', peakDb: peak });
      else if (hearing) {
        heard = await hearing.finish();
        text = heard.text.trim();
        if (text && junkHeard(text, peak, voiceDb)) { this.log('turn dropped', { why: 'silence hallucination', chars: text.length }); text = ''; }
      }
      this.turnSttMs = Math.max(0, this.d.now() - sttStartedAt);
      if (!this.alive) return;
      this.log('turn end', { ms: heard?.durationMs, parts: heard?.segments, chars: text.length });
      if (text && vet !== null) {
        const n = novelty(text, vet);
        if (!ownWords(n)) { this.log('turn dropped', { why: 'the bot’s own words', chars: text.length }); text = ''; }
      }
      const before = joined ? await joined.text : '';
      const full = joinSegments([before, text]);
      said(full);
      if (!this.alive) return;
      if (!full) {
        this.set({ heard: '', phase: 'listening' });
        if (this.last === sent) this.last = null;
        this.listenAgain();
        return;
      }
      this.set({ heard: full, error: null });
      if (sent.continued) { this.settle(); return; }
      await this.send(full, sent);
      this.learnVoice(dbs);
    } catch (e) {
      this.log('turn failed', { message: e instanceof Error ? e.message : String(e) });
      if (this.last === sent) this.last = null;
      if (!this.alive) return;
      this.set({ error: e instanceof Error ? e.message : String(e), phase: 'listening' });
      this.listenAgain();
    } finally {
      said('');
    }
  }

  private learnVoice(dbs: number[]): void {
    this.voiceLevel.learn(dbs);
    this.det.voiceDb = this.voiceLevel.db;
  }

  private listenAgain(): void {
    if (!this.alive) return;
    if (this.micOpen && !this.recording) this.newRecording();
    if (this.s.phase === 'transcribing') this.set({ phase: 'listening' });
    this.settle();
  }

  /** LABIB: answer the question the bot waits on; false when it is gone. */
  private async answered(questionId: string, text: string, sent: Sent): Promise<boolean> {
    const until = sent.until;
    sent.until = 0;
    if ((await this.d.answer(questionId, text)) !== false) return true;
    sent.until = until;
    return false;
  }

  private async send(text: string, sent: Sent): Promise<void> {
    const threadId = this.threadId;
    const q = threadId ? this.d.openQuestion(threadId) : null;
    // LABIB: a question the computer no longer has (Labib restarted since): the words go as a message below
    if (q && threadId && (await this.answered(q.questionId, text, sent))) {
      if (this.reply?.id !== q.messageId) {
        const m = this.d.message(threadId, q.messageId);
        this.reply = { id: q.messageId, threadId, spoken: m ? replyText(m).length : 0, done: false, language: null, seen: m ?? null, awaiting: false, pieces: 0 };
        this.owners.add(q.messageId);
      } else {
        this.reply.awaiting = false;
        this.reply.pieces = 0;
      }
      if (this.recording && !this.det.heard) this.det.guard = true;
      this.set({ phase: 'thinking' });
      this.listenAgain();
      return;
    }
    this.turnSentAt = this.d.now();
    this.turnFirstPieceAt = null;
    this.turnBotMs = null;
    const res = await this.d.send(text, threadId);
    this.log('turn sent', { messageId: res.replyId });
    if (!this.alive) return;
    this.threadId = res.threadId;
    this.reply = { id: res.replyId, threadId: res.threadId, spoken: 0, done: false, language: null, seen: null, awaiting: false, pieces: 0 };
    this.owners.add(res.replyId);
    sent.threadId = res.threadId;
    sent.messageId = res.replyId;
    sent.until = this.d.now() + GRACE_MS;
    this.set({ said: '', phase: 'thinking' });
    if (sent.continued) { void this.cancelSent(sent); return; }
    if (this.recording && !this.det.heard) this.det.guard = true;
    this.listenAgain();
    this.onConvo();
  }

  /** The chat changed: read what's new of the reply. */
  onConvo(): void {
    const r = this.reply;
    if (!r || !this.alive) return;
    const m = this.d.message(r.threadId, r.id);
    if (!m || m === r.seen) return;
    r.seen = m;
    const text = replyText(m);
    const final = m.status !== 'streaming';
    const cut = speakableEnd(text, r.spoken, final, r.pieces ? undefined : (this.d.readsFar() ? firstClauseMin(true) : PHONE_FIRST_CLAUSE_MIN));
    if (cut > r.spoken) {
      const words = speakablePiece(text.slice(r.spoken, cut));
      r.spoken = cut;
      // a reply the voice can't speak is on the board; nothing more of it is asked for
      const quiet = this.s.unspoken[r.id] ?? this.quietWhy();
      if (words && quiet) this.writeOut(r.id, quiet);
      else if (words) {
        r.language ??= this.d.readingLanguage(speakablePiece(text.slice(0, cut)));
        if (r.pieces === 0) {
          const now = this.d.now();
          this.turnFirstPieceAt = now;
          this.turnBotMs = this.turnSentAt !== null ? Math.max(0, now - this.turnSentAt) : null;
        }
        this.d.speaker.enqueue(r.id, words, r.language, { live: true, botId: this.botId });
        r.pieces++;
      }
    }
    if (final) r.done = true;
    const asks = !final && m.parts.some((p) => p.type === 'question' && p.answer === undefined);
    if (asks && !r.awaiting) {
      r.awaiting = true;
      if (!this.d.speaker.busy(r.id)) this.readingPaused();
    }
    if (r.done && !this.d.speaker.busy(r.id)) this.readingPaused();
  }

  private readingPaused(): void {
    const r = this.reply;
    if (!r || !this.alive) return;
    if (r.done) this.reply = null;
    if (r.done || r.awaiting) {
      this.set({ said: '' });
      this.det.guard = false;
      if (this.recording && !this.det.loudAt(this.d.now())) this.newRecording();
    }
    this.settle();
  }

  /** Stop reading the reply; `byVoice`: you talked over it. */
  interrupt(byVoice = false): void {
    const r = this.reply;
    if (!r || r.awaiting) return;
    this.reply = null;
    this.log('reading stopped', { why: byVoice ? 'you talked over it' : 'the button' });
    this.d.speaker.stop(r.id);
    this.set({ said: '' });
    if (!byVoice) {
      this.det.guard = false;
      if (this.micOpen) this.newRecording();
    }
    this.settle();
  }

  setMuted(muted: boolean): void {
    this.set({ muted });
    if (muted) { this.closeMic(); this.settle(); return; }
    if (this.ready) void this.openMic().catch((e: unknown) => { if (this.alive) this.set({ error: e instanceof Error ? e.message : String(e) }); });
  }

  onConn(connected: boolean): void {
    if (!connected) {
      const r = this.reply;
      this.reply = null;
      if (r) this.d.speaker.stop(r.id);
      this.last = null;
      this.joined = null;
      this.dropCheck();
      this.recording = false;
      this.hearing = null;
      this.set({ phase: 'offline', said: '' });
    } else if (this.s.phase === 'offline') {
      if (!this.ready) void this.start();
      else this.listenAgain();
    }
  }

  end(): void {
    this.alive = false;
    this.offSpeaker();
    const r = this.reply;
    this.reply = null;
    if (r) this.d.speaker.stop(r.id);
    this.closeMic();
  }
}
