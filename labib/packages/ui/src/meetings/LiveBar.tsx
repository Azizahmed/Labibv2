/**
 * Slim live bar + optional transcript drawer shown while a meeting is active.
 */
import { useEffect } from 'react';
import { t } from '@appubot/chat-core';
import { formatClock } from '@labib/meetings';
import { iso } from '../appWords';
import { patchLiveMeeting, useMeetingsUi, type MeetingsBridge } from './host';
import { LiveTranscriptPanel } from './LiveTranscriptPanel';
import './meetings.css';

export function LiveBar({ bridge }: { bridge: MeetingsBridge }) {
  const live = useMeetingsUi((s) => s.live);
  const bots = bridge.useBots();

  useEffect(() => {
    if (!live || live.status !== 'listening') return;
    const id = setInterval(() => {
      patchLiveMeeting({ elapsedMs: Date.now() - live.startedAt });
    }, 1000);
    return () => clearInterval(id);
  }, [live?.meetingId, live?.status, live?.startedAt]);

  if (!live) return null;
  const botName = bots.find((b) => b.id === live.botId)?.name ?? '';
  const isPaused = live.status === 'paused';
  const isEnding = live.status === 'ending';
  const statusText = live.downloadProgress !== null
    ? t('labib.meetings.downloading', { pct: Math.round(live.downloadProgress * 100) })
    : isPaused
      ? t('labib.meetings.paused')
      : isEnding
        ? t('labib.meetings.ending')
        : t('labib.meetings.listening', { name: iso(botName || 'Labib') });

  return (
    <div className="lb-mtg-livewrap" role="region" aria-label={t('labib.meetings.liveBadge')}>
      <div className="lb-mtg-livebar">
        <span className="lb-mtg-dot" data-paused={isPaused ? '' : undefined} aria-hidden />
        <span className="lb-mtg-timer">{formatClock(live.elapsedMs)}</span>
        <span dir="auto" className="lb-mtg-livetitle">
          {live.title || t('labib.meetings.untitled')}
        </span>
        <span className="lb-mtg-livestatus">· {statusText}</span>
        {live.screenLabel ? (
          <span dir="auto" className="lb-mtg-badge" title={t('labib.meetings.sharingScreen', { name: live.screenLabel })}>
            {t('labib.meetings.sharingScreen', { name: live.screenLabel })}
          </span>
        ) : null}

        <div className="lb-mtg-liveactions">
          {(live.mode === 'screen' || live.mode === 'online') && bridge.switchScreen ? (
            <button
              type="button"
              className="lb-mtg-btn lb-mtg-btn-sm"
              disabled={isEnding}
              onClick={() => void bridge.switchScreen?.()}
            >
              {t('labib.meetings.changeScreen')}
            </button>
          ) : null}
          <button
            type="button"
            className="lb-mtg-btn lb-mtg-btn-sm"
            aria-pressed={live.transcriptOpen}
            onClick={() => patchLiveMeeting({ transcriptOpen: !live.transcriptOpen })}
          >
            {t('labib.meetings.transcript')}
          </button>
          <button
            type="button"
            className="lb-mtg-btn lb-mtg-btn-sm"
            disabled={isEnding}
            onClick={() => (isPaused ? bridge.resumeLive() : bridge.pauseLive())}
          >
            {isPaused ? t('labib.meetings.resume') : t('labib.meetings.pause')}
          </button>
          <button
            type="button"
            className="lb-mtg-btn lb-mtg-btn-sm lb-mtg-btn-danger"
            disabled={isEnding}
            onClick={() => void bridge.endLive()}
          >
            {isEnding ? t('labib.meetings.ending') : t('labib.meetings.end')}
          </button>
        </div>
      </div>

      {live.echoWarning ? (
        <p className="lb-mtg-echo" role="status">{t('labib.meetings.echoWarning')}</p>
      ) : null}

      {live.transcriptOpen ? <LiveTranscriptPanel bridge={bridge} /> : null}
    </div>
  );
}
