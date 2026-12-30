/**
 * Minimal setup popover launched from the agent chat header `Meeting` button or the Meetings tab `+ Start meeting`.
 */
import { useEffect, useState } from 'react';
import { t } from '@appubot/chat-core';
import type { Bot, MeetingLanguage } from '@appubot/protocol';
import { BotAvatar } from '../BotAvatar';
import { iso } from '../appWords';
import { useMeetingsUi, type MeetingsBridge } from './host';
import './meetings.css';

export function StartMeetingPopover({
  bridge,
  bot,
  threadId,
  onClose,
}: {
  bridge: MeetingsBridge;
  /** Default attending agent (fixed when launched from a chat header; selectable when absent). */
  bot?: Bot;
  threadId?: string;
  onClose: () => void;
}) {
  const bots = bridge.useBots();
  const live = useMeetingsUi((s) => s.live);
  const isDesktop = !!bridge.isDesktop?.();
  const [botId, setBotId] = useState(bot?.id ?? bots[0]?.id ?? '');
  const [mode, setMode] = useState<'online' | 'screen' | 'in-person'>(isDesktop ? 'online' : 'screen');
  const [screens, setScreens] = useState<{ id: string; name: string }[]>([]);
  const [screenId, setScreenId] = useState('');
  const [language, setLanguage] = useState<MeetingLanguage>('auto');
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (bot?.id) setBotId(bot.id);
    else if (!botId && bots[0]?.id) setBotId(bots[0].id);
  }, [bot?.id, botId, bots]);

  useEffect(() => {
    if (mode !== 'screen' || !isDesktop || !bridge.listScreens) return;
    let alive = true;
    void bridge.listScreens().then((list) => {
      if (alive) setScreens(list);
    }, () => undefined);
    return () => { alive = false; };
  }, [mode, isDesktop, bridge]);

  const pickedBot = bot ?? bots.find((b) => b.id === botId);

  const onStart = async () => {
    if (!pickedBot) { setError(t('labib.meetings.noBots')); return; }
    if (live) { setError(t('labib.meetings.alreadyLive')); return; }
    setBusy(true);
    setError(null);
    try {
      const ok = await bridge.startLive({
        botId: pickedBot.id,
        ...(threadId ? { threadId } : {}),
        mode,
        language,
        title: title.trim(),
        ...(mode === 'screen' && isDesktop && screenId ? { screenId } : {}),
      });
      if (ok) onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="lb-mtg-popover">
      <div className="lb-mtg-pop-head">
        {pickedBot ? <BotAvatar bot={pickedBot} size={28} still /> : null}
        <div className="lb-mtg-pop-title">
          {bot
            ? t('labib.meetings.startTitle', { name: iso(bot.name) })
            : t('labib.meetings.startTitlePick')}
        </div>
      </div>

      {!bot ? (
        <label className="lb-mtg-field">
          <span className="lb-mtg-label">{t('labib.meetings.agent')}</span>
          <select className="lb-mtg-select" value={botId} onChange={(e) => setBotId(e.target.value)}>
            {bots.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </label>
      ) : null}

      <div className="lb-mtg-field">
        <span className="lb-mtg-label">{t('labib.meetings.mode')}</span>
        <div className="lb-mtg-modes">
          <button
            type="button"
            className="lb-mtg-mode"
            data-on={mode === 'screen' ? '' : undefined}
            onClick={() => setMode('screen')}
          >
            <strong>{t('labib.meetings.mode.screen')}</strong>
            <span>{t('labib.meetings.mode.screenHint')}</span>
          </button>
          <button
            type="button"
            className="lb-mtg-mode"
            data-on={mode === 'online' ? '' : undefined}
            onClick={() => setMode('online')}
          >
            <strong>{t('labib.meetings.mode.online')}</strong>
            <span>{t('labib.meetings.mode.onlineHint')}</span>
          </button>
          <button
            type="button"
            className="lb-mtg-mode"
            data-on={mode === 'in-person' ? '' : undefined}
            onClick={() => setMode('in-person')}
          >
            <strong>{t('labib.meetings.mode.in-person')}</strong>
            <span>{t('labib.meetings.mode.in-personHint')}</span>
          </button>
        </div>
      </div>

      {mode === 'screen' && isDesktop && screens.length > 0 ? (
        <label className="lb-mtg-field">
          <span className="lb-mtg-label">{t('labib.meetings.chooseScreen')}</span>
          <select className="lb-mtg-select" value={screenId} onChange={(e) => setScreenId(e.target.value)}>
            <option value="">{t('labib.meetings.screenAuto')}</option>
            {screens.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
      ) : null}

      <label className="lb-mtg-field">
        <span className="lb-mtg-label">{t('labib.meetings.meetingTitle')}</span>
        <input
          type="text"
          dir="auto"
          className="lb-mtg-input"
          placeholder={t('labib.meetings.meetingTitlePlaceholder')}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !busy) void onStart(); }}
        />
      </label>

      <label className="lb-mtg-field">
        <span className="lb-mtg-label">{t('labib.meetings.language')}</span>
        <select className="lb-mtg-select" value={language} onChange={(e) => setLanguage(e.target.value as MeetingLanguage)}>
          <option value="auto">{t('labib.meetings.lang.auto')}</option>
          <option value="ar">{t('labib.meetings.lang.ar')}</option>
          <option value="en">{t('labib.meetings.lang.en')}</option>
        </select>
      </label>

      <p className="lb-mtg-consent">{t('labib.meetings.consent')}</p>
      {error ? <p className="lb-mtg-error" role="alert">{error}</p> : null}

      <div className="lb-mtg-pop-actions">
        <button type="button" className="lb-mtg-btn" onClick={onClose} disabled={busy}>
          {t('labib.meetings.cancel')}
        </button>
        <button type="button" className="lb-mtg-btn lb-mtg-btn-primary" onClick={() => void onStart()} disabled={busy || !pickedBot}>
          {busy ? t('labib.meetings.starting') : t('labib.meetings.start')}
        </button>
      </div>
    </div>
  );
}
