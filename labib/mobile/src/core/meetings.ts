/**
 * Meetings on the phone (the Tasks tab's Meetings side, and live in-person capture): pure state helpers, formatting,
 * minutes prompt building, action-item extraction, and silence/duration-based turn segmentation for TinyASR.
 * Zero React Native / DOM / Node imports so it runs in Node vitest and on the phone alike.
 */
import type { Meeting, MeetingSegment, MeetingSpeaker, MeetingSummary } from '@appubot/protocol';

export interface PhoneMeetings {
  items: MeetingSummary[];
  /** the person turned to Meetings: from then on the list follows the computer */
  opened: boolean;
  /** the list was read at least once */
  loaded: boolean;
  /** the computer has no Meetings yet (an older Labib) */
  unavailable: boolean;
  /** the search on screen */
  query: string;
}

export const emptyMeetings = (): PhoneMeetings => ({
  items: [],
  opened: false,
  loaded: false,
  unavailable: false,
  query: '',
});

export function summarizePhoneMeeting(m: Meeting): MeetingSummary {
  const { segments, ...rest } = m;
  const raw = m.summary?.trim()
    ? m.summary.replace(/^#+\s*/gm, '').replace(/[*_`>[\]-]+/g, ' ').replace(/\s+/g, ' ').trim()
    : segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
  const preview = raw.length > 220 ? `${raw.slice(0, 217)}…` : raw;
  return { ...rest, segmentCount: segments.length, preview };
}

/** Replace or prepend `m` in the summary list, newest `startedAt` first. */
export function withMeeting(items: readonly MeetingSummary[], m: Meeting): MeetingSummary[] {
  const next = [summarizePhoneMeeting(m), ...items.filter((x) => x.id !== m.id)];
  return next.sort((a, b) => b.startedAt - a.startedAt || b.updatedAt - a.updatedAt);
}

export const meetingTitle = (m: Pick<MeetingSummary, 'title' | 'preview'>, untitled: string): string =>
  m.title.trim() || m.preview.slice(0, 60) || untitled;

/** Format milliseconds elapsed as `MM:SS` or `H:MM:SS`. */
export function formatMeetingClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function meetingSpeakerLabel(
  seg: Pick<MeetingSegment, 'speaker' | 'speakerName' | 'note'>,
  lang: 'en' | 'ar',
): string {
  if (seg.note) return lang === 'ar' ? 'ملاحظة' : 'Note';
  if (seg.speakerName?.trim()) return seg.speakerName.trim();
  const map: Record<MeetingSpeaker, [string, string]> = {
    you: ['You', 'أنت'],
    others: ['Others', 'الآخرون'],
    room: ['Room', 'القاعة'],
  };
  return lang === 'ar' ? map[seg.speaker][1] : map[seg.speaker][0];
}

export function formatMeetingTranscript(m: Meeting, lang: 'en' | 'ar'): string {
  if (!m.segments.length) return lang === 'ar' ? '_لا يوجد نص مفرغ بعد._' : '_No transcript segments yet._';
  return m.segments
    .map((s) => {
      const label = meetingSpeakerLabel(s, lang);
      const time = formatMeetingClock(s.atMs);
      return s.note ? `> **[${time}] ${label}:** ${s.text}` : `**[${time}] ${label}:** ${s.text}`;
    })
    .join('\n\n');
}

export function buildPhoneMinutesPrompt(m: Meeting, lang: 'en' | 'ar', botName?: string): string {
  const title = m.title.trim() || (lang === 'ar' ? 'اجتماع بدون عنوان' : 'Untitled meeting');
  const mins = Math.max(1, Math.round(m.durationMs / 60_000));
  if (lang === 'ar') {
    return [
      `انتهى الاجتماع «${title}» (المعرّف: ${m.id}، المدة تقريبا: ${mins} دقيقة).`,
      `اقرأ نص الاجتماع كاملا باستخدام الأداة meeting_read بالمعرّف "${m.id}".`,
      `ثم اكتب محضر اجتماع منظما وواضحا يحتوي على:`,
      `## الملخص`,
      `(2 إلى 4 جمل مختصرة)`,
      `## القرارات`,
      `(نقاط قصيرة واضحة)`,
      `## خطوات العمل`,
      `(قائمة بصيغة "- [ ] المهمة — المسؤول: أنت أو ${botName ?? 'الوكيل'} — الموعد: إن وجد")`,
      `احفظ هذا المحضر في الاجتماع باستخدام meeting_save_summary بالمعرّف "${m.id}" ليبقى محفوظا في تبويب الاجتماعات.`,
    ].join('\n');
  }
  return [
    `The meeting "${title}" just ended (id: ${m.id}, ~${mins} min).`,
    `Read the full transcript with meeting_read using id "${m.id}".`,
    `Then write clear, concise meeting minutes in the meeting's language with:`,
    `## Summary`,
    `(2-4 concise sentences)`,
    `## Decisions`,
    `(short bullet points)`,
    `## Action Items`,
    `(checklist lines formatted as "- [ ] Task — Owner: You or ${botName ?? 'Agent'} — Due: if mentioned")`,
    `Save these minutes back to the meeting with meeting_save_summary using id "${m.id}" so they stay in the Meetings tab.`,
  ].join('\n');
}

export function buildPhoneMeetingNoteBody(m: Meeting, lang: 'en' | 'ar'): string {
  const heading = lang === 'ar' ? '## نص الاجتماع' : '## Transcript';
  const transcript = formatMeetingTranscript(m, lang);
  const summary = m.summary?.trim();
  return summary ? `${summary}\n\n${heading}\n\n${transcript}` : `${heading}\n\n${transcript}`;
}

export function buildPhoneComposioPrompt(lang: 'en' | 'ar'): string {
  if (lang === 'ar') {
    return 'تحقق من أحدث تسجيلات وتفريغات اجتماعات Zoom أو Microsoft Teams المتاحة عبر Composio، ثم استورد كل نص اجتماع جديد باستخدام الأداة meeting_import واكتب لي ملخصا سريعا بما تم استيراده.';
  }
  return 'Check my latest Zoom or Microsoft Teams meeting transcripts available via Composio, import each new transcript with meeting_import, and give me a brief summary of what was imported.';
}

export interface ParsedMeetingAction {
  title: string;
  assignee: 'you' | 'agent';
  dueHint?: string;
}

const CHECKBOX_RE = /^\s*[-*]\s*\[[ ]\]\s+(.+)$/;
const DUE_RE = /(?:due|deadline|by|الموعد|قبل|تاريخ)\s*[:：]?\s*([^·—|]+)$/i;
const OWNER_RE = /(?:owner|assignee|المسؤول)\s*[:：]\s*([^·—|]+)/i;
const AGENT_WORDS_RE = /(?:^|[\s·—|,:(])(?:agent|bot|ai|assistant|الوكيل|البوت|لبيب|labib)(?:$|[\s·—|,:).])/i;

/** Extract unchecked `- [ ]` action items from meeting minutes markdown (Arabic-safe boundaries). */
export function parsePhoneActionItems(markdown: string, botName?: string): ParsedMeetingAction[] {
  const out: ParsedMeetingAction[] = [];
  const escapedBot = botName?.trim() ? botName.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&') : '';
  const botNameRe = escapedBot ? new RegExp(`(?:^|[\\s·—|,:(])${escapedBot}(?:$|[\\s·—|,:).])`, 'i') : null;

  for (const line of markdown.split(/\r?\n/)) {
    const match = CHECKBOX_RE.exec(line);
    if (!match) continue;
    let raw = match[1]!.trim();
    if (!raw) continue;

    let dueHint: string | undefined;
    const dueMatch = DUE_RE.exec(raw);
    if (dueMatch?.[1]) {
      const candidate = dueMatch[1].trim();
      if (candidate && !/^(none|n\/a|if mentioned|إن وجد|-)$/i.test(candidate)) {
        dueHint = candidate;
      }
      raw = raw.slice(0, dueMatch.index).replace(/[\s·—|\-,]+$/, '').trim();
    }

    let ownerText = '';
    const ownerMatch = OWNER_RE.exec(raw);
    if (ownerMatch?.[1]) {
      ownerText = ownerMatch[1].trim();
      raw = raw.slice(0, ownerMatch.index).replace(/[\s·—|\-,]+$/, '').trim();
    } else {
      const parts = raw.split(/\s*[·—|]\s*/).map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const tail = parts[parts.length - 1]!;
        if (/^(you|أنت|me|أنا|agent|bot|الوكيل)$/i.test(tail) || (botNameRe && botNameRe.test(tail))) {
          ownerText = tail;
          raw = parts.slice(0, -1).join(' · ').trim();
        } else if (parts.length >= 3) {
          const maybeOwner = parts[parts.length - 2]!;
          if (/^(you|أنت|me|أنا|agent|bot|الوكيل)$/i.test(maybeOwner) || (botNameRe && botNameRe.test(maybeOwner))) {
            ownerText = maybeOwner;
            dueHint ??= tail;
            raw = parts.slice(0, -2).join(' · ').trim();
          }
        }
      }
    }

    const isAgent = !!(ownerText && (AGENT_WORDS_RE.test(ownerText) || (botNameRe && botNameRe.test(ownerText))));
    const title = raw.replace(/\*\*/g, '').replace(/[\s·—|\-,]+$/, '').trim();
    if (title) out.push({ title: title.slice(0, 280), assignee: isAgent ? 'agent' : 'you', ...(dueHint ? { dueHint } : {}) });
  }
  return out;
}

/* ---------- turn-based PCM segmenter for live phone meetings ---------- */

export const SAMPLE_RATE = 16_000;
export const MIN_SPEECH_MS = 800;
export const SILENCE_FLUSH_MS = 1_400;
export const MAX_TURN_MS = 25_000;
export const PRE_ROLL_MS = 350;
export const VAD_SPEECH = 0.45;
export const RMS_SPEECH = 0.012;
const FLUSH_MIN_SPEECH_MS = 500;

export interface PhoneMeetingTurn {
  startMs: number;
  endMs: number;
  pcm: Int16Array;
}

function rmsOf(pcm: Int16Array): number {
  if (!pcm.length) return 0;
  let sum = 0;
  for (let i = 0; i < pcm.length; i++) {
    const v = pcm[i]! / 32_768;
    sum += v * v;
  }
  return Math.sqrt(sum / pcm.length);
}

function concatPcm(chunks: readonly Int16Array[]): Int16Array {
  let len = 0;
  for (const c of chunks) len += c.length;
  const out = new Int16Array(len);
  let at = 0;
  for (const c of chunks) {
    out.set(c, at);
    at += c.length;
  }
  return out;
}

export class PhoneMeetingTurnBuffer {
  private preRoll: Int16Array[] = [];
  private preRollSamples = 0;
  private chunks: Int16Array[] = [];
  private totalSamples = 0;
  private speechMs = 0;
  private silenceMs = 0;
  private active = false;
  private startMs = 0;

  push(pcm: Int16Array, probs: number[] | null, elapsedMs: number): PhoneMeetingTurn | null {
    if (!pcm.length) return null;
    const durMs = (pcm.length / SAMPLE_RATE) * 1000;
    const speaking = probs?.length ? Math.max(...probs) >= VAD_SPEECH : rmsOf(pcm) >= RMS_SPEECH;

    if (!this.active) {
      if (!speaking) {
        this.preRoll.push(pcm);
        this.preRollSamples += pcm.length;
        const maxPreSamples = Math.round((PRE_ROLL_MS / 1000) * SAMPLE_RATE);
        while (this.preRollSamples > maxPreSamples && this.preRoll.length > 0) {
          const drop = this.preRoll.shift()!;
          this.preRollSamples -= drop.length;
        }
        return null;
      }
      this.active = true;
      const preMs = (this.preRollSamples / SAMPLE_RATE) * 1000;
      this.startMs = Math.max(0, Math.round(elapsedMs - durMs - preMs));
      this.chunks = [...this.preRoll, pcm];
      this.totalSamples = this.preRollSamples + pcm.length;
      this.preRoll = [];
      this.preRollSamples = 0;
      this.speechMs = durMs;
      this.silenceMs = 0;
      return null;
    }

    this.chunks.push(pcm);
    this.totalSamples += pcm.length;
    if (speaking) {
      this.speechMs += durMs;
      this.silenceMs = 0;
    } else {
      this.silenceMs += durMs;
    }

    const turnDurationMs = (this.totalSamples / SAMPLE_RATE) * 1000;
    if ((this.silenceMs >= SILENCE_FLUSH_MS && this.speechMs >= MIN_SPEECH_MS) || turnDurationMs >= MAX_TURN_MS) {
      return this.take(elapsedMs);
    }
    if (this.silenceMs >= SILENCE_FLUSH_MS && this.speechMs < MIN_SPEECH_MS) {
      this.reset();
    }
    return null;
  }

  flush(elapsedMs: number): PhoneMeetingTurn | null {
    if (!this.active || this.speechMs < FLUSH_MIN_SPEECH_MS) {
      this.reset();
      return null;
    }
    return this.take(elapsedMs);
  }

  reset(): void {
    this.preRoll = [];
    this.preRollSamples = 0;
    this.chunks = [];
    this.totalSamples = 0;
    this.speechMs = 0;
    this.silenceMs = 0;
    this.active = false;
    this.startMs = 0;
  }

  private take(elapsedMs: number): PhoneMeetingTurn {
    const pcm = concatPcm(this.chunks);
    const startMs = this.startMs;
    const endMs = Math.max(startMs, Math.round(elapsedMs));
    this.reset();
    return { startMs, endMs, pcm };
  }
}
