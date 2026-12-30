/**
 * Formatting, Arabic/English search folding, prompt building and action-item extraction for meetings.
 * Pure: no disk, no window.
 */
import type { Meeting, MeetingSegment, MeetingSpeaker, MeetingSummary } from '@appubot/protocol';

export const MEETING_ID_RE = /^mtg_[a-zA-Z0-9_-]{4,64}$/;

/** Fold Arabic & Latin letters for forgiving search (`أإآ -> ا`, `ة -> ه`, `ى -> ي`, drop diacritics and tatweel). */
export function foldSearchText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export function searchTerms(query: string): string[] {
  const f = foldSearchText(query);
  return f ? f.split(' ').filter(Boolean) : [];
}

/** Format milliseconds elapsed as `MM:SS` or `H:MM:SS`. */
export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function speakerLabel(seg: Pick<MeetingSegment, 'speaker' | 'speakerName' | 'note'>, lang: 'en' | 'ar'): string {
  if (seg.note) return lang === 'ar' ? 'ملاحظة' : 'Note';
  if (seg.speakerName?.trim()) return seg.speakerName.trim();
  const map: Record<MeetingSpeaker, [string, string]> = {
    you: ['You', 'أنت'],
    others: ['Others', 'الآخرون'],
    room: ['Room', 'القاعة'],
  };
  return lang === 'ar' ? map[seg.speaker][1] : map[seg.speaker][0];
}

export function previewOfMeeting(m: Meeting): string {
  const raw = m.summary?.trim()
    ? m.summary.replace(/^#+\s*/gm, '').replace(/[*_`>[\]-]+/g, ' ').replace(/\s+/g, ' ').trim()
    : m.segments.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();
  return raw.length > 220 ? `${raw.slice(0, 217)}…` : raw;
}

export function summarizeMeeting(m: Meeting): MeetingSummary {
  const { segments, ...rest } = m;
  return { ...rest, segmentCount: segments.length, preview: previewOfMeeting(m) };
}

export function formatTranscriptMarkdown(m: Meeting, lang: 'en' | 'ar'): string {
  if (!m.segments.length) return lang === 'ar' ? '_لا يوجد نص مفرغ بعد._' : '_No transcript segments yet._';
  return m.segments
    .map((s) => {
      const label = speakerLabel(s, lang);
      const time = formatClock(s.atMs);
      return s.note
        ? `> **[${time}] ${label}:** ${s.text}`
        : `**[${time}] ${label}:** ${s.text}`;
    })
    .join('\n\n');
}

export function buildMinutesPrompt(m: Meeting, lang: 'en' | 'ar', botName?: string): string {
  const title = m.title || (lang === 'ar' ? 'اجتماع بدون عنوان' : 'Untitled meeting');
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

export interface ParsedActionItem {
  title: string;
  assignee: 'you' | 'agent';
  dueHint?: string;
}

const CHECKBOX_RE = /^\s*[-*]\s*\[[ ]\]\s+(.+)$/;
const DUE_RE = /(?:due|deadline|by|الموعد|قبل|تاريخ)\s*[:：]?\s*([^·—|]+)$/i;
const OWNER_RE = /(?:owner|assignee|المسؤول)\s*[:：]\s*([^·—|]+)/i;
const AGENT_WORDS_RE = /(?:^|[\s·—|,:(])(?:agent|bot|ai|assistant|الوكيل|البوت|لبيب|labib)(?:$|[\s·—|,:).])/i;

/** Extracts unchecked `- [ ]` action items from generated minutes markdown. */
export function parseActionItems(markdown: string, botName?: string): ParsedActionItem[] {
  const out: ParsedActionItem[] = [];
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
      // Handle compact separator style: "Task · Agent · Thu"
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

    const isAgent = !!(
      (ownerText && (AGENT_WORDS_RE.test(ownerText) || (botNameRe && botNameRe.test(ownerText))))
    );
    const title = raw.replace(/\*\*/g, '').replace(/[\s·—|\-,]+$/, '').trim();
    if (title) out.push({ title: title.slice(0, 280), assignee: isAgent ? 'agent' : 'you', ...(dueHint ? { dueHint } : {}) });
  }
  return out;
}

const VTT_TIME_RE = /^(\d{1,2}:)?(\d{2}):(\d{2})(?:\.\d+)?\s*-->/;
const BRACKET_SPEAKER_RE = /^\[?(?:(\d{1,2}):)?(\d{2}):(\d{2})\]?\s*([^:：]{1,60})[:：]\s*(.+)$/;
const SPEAKER_LINE_RE = /^([^:：]{1,40})[:：]\s+(.+)$/;

const toMs = (h: string | undefined, m: string, s: string): number =>
  ((Number(h?.replace(':', '') || 0) * 60 + Number(m)) * 60 + Number(s)) * 1000;

/** Parse plain-text, speaker-labeled, or WebVTT transcripts (e.g. from Zoom/Teams via Composio) into segments. */
export function parseImportedTranscript(raw: string): MeetingSegment[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n');
  const out: MeetingSegment[] = [];
  let currentMs = 0;
  let seq = 0;
  const nextId = () => `seg_imp_${(++seq).toString(36)}`;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!.trim();
    if (!line || line === 'WEBVTT' || /^\d+$/.test(line)) continue;
    const vtt = VTT_TIME_RE.exec(line);
    if (vtt) {
      currentMs = toMs(vtt[1], vtt[2]!, vtt[3]!);
      continue;
    }
    const bs = BRACKET_SPEAKER_RE.exec(line);
    if (bs) {
      currentMs = toMs(bs[1], bs[2]!, bs[3]!);
      const speakerName = bs[4]!.trim();
      const text = bs[5]!.trim();
      if (text) out.push({ id: nextId(), atMs: currentMs, speaker: 'others', speakerName, text: text.slice(0, 8000) });
      continue;
    }
    const sp = SPEAKER_LINE_RE.exec(line);
    if (sp && !/^https?$/i.test(sp[1]!.trim())) {
      const speakerName = sp[1]!.trim();
      const text = sp[2]!.trim();
      if (text) {
        out.push({ id: nextId(), atMs: currentMs, speaker: 'others', speakerName, text: text.slice(0, 8000) });
        currentMs += 15_000;
      }
      continue;
    }
    out.push({ id: nextId(), atMs: currentMs, speaker: 'others', text: line.slice(0, 8000) });
    currentMs += 15_000;
  }
  return out;
}
