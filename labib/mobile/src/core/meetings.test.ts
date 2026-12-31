import { describe, expect, it } from 'vitest';
import type { Meeting } from '@appubot/protocol';
import {
  PhoneMeetingTurnBuffer,
  buildPhoneMeetingNoteBody,
  buildPhoneMinutesPrompt,
  formatMeetingClock,
  meetingSpeakerLabel,
  parsePhoneActionItems,
  withMeeting,
} from './meetings';

const pcmOf = (ms: number, amp: number): Int16Array => {
  const len = Math.round((ms / 1000) * 16_000);
  const out = new Int16Array(len);
  out.fill(amp);
  return out;
};

describe('PhoneMeetingTurnBuffer', () => {
  it('ignores silence', () => {
    const buf = new PhoneMeetingTurnBuffer();
    expect(buf.push(pcmOf(500, 0), [0.05], 500)).toBeNull();
    expect(buf.push(pcmOf(500, 0), [0.1], 1000)).toBeNull();
    expect(buf.flush(1200)).toBeNull();
  });

  it('flushes speech after 1.4 s of silence and includes pre-roll', () => {
    const buf = new PhoneMeetingTurnBuffer();
    expect(buf.push(pcmOf(300, 5), [0.05], 300)).toBeNull();
    expect(buf.push(pcmOf(1000, 1200), [0.85], 1300)).toBeNull();
    expect(buf.push(pcmOf(700, 0), [0.05], 2000)).toBeNull();
    const turn = buf.push(pcmOf(800, 0), [0.05], 2800);
    expect(turn).not.toBeNull();
    expect(turn!.startMs).toBe(0);
    expect(turn!.endMs).toBe(2800);
    expect(turn!.pcm.length).toBe(Math.round((2.8) * 16_000));
  });

  it('splits continuous speech at 25 s hard cap', () => {
    const buf = new PhoneMeetingTurnBuffer();
    let emitted = 0;
    let t = 0;
    for (let i = 0; i < 27; i++) {
      t += 1000;
      const turn = buf.push(pcmOf(1000, 1500), [0.9], t);
      if (turn) emitted++;
    }
    expect(emitted).toBe(1);
  });

  it('falls back to RMS when VAD probabilities are null', () => {
    const buf = new PhoneMeetingTurnBuffer();
    expect(buf.push(pcmOf(1000, 2000), null, 1000)).toBeNull();
    const turn = buf.push(pcmOf(1500, 0), null, 2500);
    expect(turn).not.toBeNull();
    expect(turn!.pcm.length).toBe(Math.round(2.5 * 16_000));
  });

  it('flush emits pending speech above threshold and clears buffer', () => {
    const buf = new PhoneMeetingTurnBuffer();
    expect(buf.push(pcmOf(600, 1000), [0.9], 600)).toBeNull();
    const turn = buf.flush(700);
    expect(turn).not.toBeNull();
    expect(buf.flush(800)).toBeNull();
  });
});

describe('phone meetings helpers', () => {
  const sample: Meeting = {
    id: 'mtg_test1',
    title: 'Weekly sync',
    mode: 'in-person',
    status: 'ended',
    language: 'auto',
    taskIds: [],
    shared: false,
    startedAt: 2000,
    endedAt: 62000,
    durationMs: 60000,
    segments: [{ id: 's1', atMs: 1000, speaker: 'room', text: 'Let us launch Sunday.' }],
    summary: '## Summary\nLaunch Sunday.\n## Action Items\n- [ ] Send deck — Owner: Agent — Due: Thu',
    createdAt: 2000,
    updatedAt: 62000,
  };

  it('sorts summaries newest startedAt first', () => {
    const older: Meeting = { ...sample, id: 'mtg_old', startedAt: 1000, updatedAt: 1000 };
    const list = withMeeting(withMeeting([], older), sample);
    expect(list.map((x) => x.id)).toEqual(['mtg_test1', 'mtg_old']);
    expect(list[0]!.segmentCount).toBe(1);
  });

  it('formats clocks and speaker labels in EN and AR', () => {
    expect(formatMeetingClock(65_000)).toBe('01:05');
    expect(formatMeetingClock(3_661_000)).toBe('1:01:01');
    expect(meetingSpeakerLabel({ speaker: 'room' }, 'en')).toBe('Room');
    expect(meetingSpeakerLabel({ speaker: 'room' }, 'ar')).toBe('القاعة');
    expect(meetingSpeakerLabel({ speaker: 'you', note: true }, 'ar')).toBe('ملاحظة');
    expect(meetingSpeakerLabel({ speaker: 'others', speakerName: 'Sara' }, 'en')).toBe('Sara');
  });

  it('parses action items in English and Arabic', () => {
    const en = parsePhoneActionItems('- [ ] Send proposal — Owner: Agent — Due: Thursday\n- [ ] Call client — Owner: You');
    expect(en).toEqual([
      { title: 'Send proposal', assignee: 'agent', dueHint: 'Thursday' },
      { title: 'Call client', assignee: 'you' },
    ]);
    const ar = parsePhoneActionItems('- [ ] إرسال العرض — المسؤول: الوكيل — الموعد: الخميس\n- [ ] مراجعة سارة — المسؤول: أنت', 'سارة');
    expect(ar).toEqual([
      { title: 'إرسال العرض', assignee: 'agent', dueHint: 'الخميس' },
      { title: 'مراجعة سارة', assignee: 'you' },
    ]);
  });

  it('builds bilingual minutes prompt and note body', () => {
    expect(buildPhoneMinutesPrompt(sample, 'en', 'Sara')).toContain('meeting_read');
    expect(buildPhoneMinutesPrompt(sample, 'ar', 'سارة')).toContain('meeting_save_summary');
    expect(buildPhoneMeetingNoteBody(sample, 'en')).toContain('## Transcript');
    expect(buildPhoneMeetingNoteBody(sample, 'ar')).toContain('## نص الاجتماع');
  });
});
