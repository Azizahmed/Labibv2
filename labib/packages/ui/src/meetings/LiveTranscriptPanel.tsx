/**
 * Expandable live transcript drawer below `LiveBar`: timestamped segments, live partials, and quick note input.
 */
import { useEffect, useRef, useState } from 'react';
import { t } from '@appubot/chat-core';
import { formatClock } from '@labib/meetings';
import { patchLiveMeeting, useMeetingsUi, type MeetingsBridge } from './host';
import './meetings.css';

export function LiveTranscriptPanel({ bridge }: { bridge: MeetingsBridge }) {
  const live = useMeetingsUi((s) => s.live);
  const [note, setNote] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [live?.segments.length, live?.partials.you, live?.partials.others, live?.partials.room]);

  if (!live) return null;

  const submitNote = () => {
    const text = note.trim();
    if (!text) return;
    bridge.addQuickNote(text);
    setNote('');
  };

  const speakerText = (speaker: 'you' | 'others' | 'room', isNote?: boolean) =>
    isNote ? t('labib.meetings.speaker.note') : t(`labib.meetings.speaker.${speaker}`);

  const activePartials = (['others', 'you', 'room'] as const)
    .map((ch) => ({ ch, text: live.partials[ch]?.trim() ?? '' }))
    .filter((p) => p.text.length > 0);

  return (
    <div className="lb-mtg-drawer">
      <div className="lb-mtg-drawer-head">
        <span>{t('labib.meetings.liveTranscript')}</span>
        <button
          type="button"
          className="lb-mtg-btn lb-mtg-btn-ghost lb-mtg-btn-sm"
          onClick={() => patchLiveMeeting({ transcriptOpen: false })}
        >
          {t('labib.meetings.closeTranscript')}
        </button>
      </div>

      <div className="lb-mtg-drawer-list">
        {!live.segments.length && !activePartials.length ? (
          <p className="lb-mtg-seg-meta">{t('labib.meetings.noSegmentsYet')}</p>
        ) : null}
        {live.segments.map((seg) => (
          <div key={seg.id} className="lb-mtg-seg" data-note={seg.note ? '' : undefined}>
            <div className="lb-mtg-seg-meta">
              <span className="lb-mtg-seg-speaker">{seg.speakerName || speakerText(seg.speaker, seg.note)}</span>
              <span>· {formatClock(seg.atMs)}</span>
            </div>
            <p dir="auto" className="lb-mtg-seg-text">{seg.text}</p>
          </div>
        ))}
        {activePartials.map((p) => (
          <div key={`p-${p.ch}`} className="lb-mtg-seg" data-partial="">
            <div className="lb-mtg-seg-meta">
              <span className="lb-mtg-seg-speaker">{speakerText(p.ch)}</span>
            </div>
            <p dir="auto" className="lb-mtg-seg-text">{p.text}</p>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <div className="lb-mtg-quick">
        <input
          type="text"
          dir="auto"
          className="lb-mtg-input"
          placeholder={t('labib.meetings.quickNotePlaceholder')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter') submitNote(); }}
        />
        <button type="button" className="lb-mtg-btn lb-mtg-btn-primary" onClick={submitNote} disabled={!note.trim()}>
          {t('labib.meetings.quickNoteSend')}
        </button>
      </div>
    </div>
  );
}
