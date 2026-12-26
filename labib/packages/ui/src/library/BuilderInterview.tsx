/**
 * What was typed in New agent's box, taken up by the agent builder in the same page, on one of the person's usable
 * engines: it asks what it still needs, or writes its draft, and the draft fills the form for review (`onDraft`).
 * "Set up manually" is always there and opens the form: an outlined button, the second choice beside Send.
 * The builder agent is made on the first words and deleted when the interview ends, whichever way it ends.
 */
import { useEffect, useRef, useState } from 'react';
import { t } from '@appubot/chat-core';
import { draftFromBuilt, readBuilt, type Draft, type Lang, type SkillChip } from '@labib/catalogue';
import { askBuilder, endBuilder, replyText, startBuilder, BuilderStopped, type AnyCall } from './builder';
import './library.css';

interface Turn { who: 'builder' | 'you'; text: string }

export function BuilderInterview({ call, providerId, lang, chips, first = '', onBusy, onDraft, onManual }: {
  call: AnyCall;
  providerId: string;
  lang: Lang;
  chips: readonly SkillChip[];
  /** the job as the person described it: sent as the first answer; '' and the builder asks first */
  first?: string;
  onBusy?: (busy: boolean) => void;
  onDraft: (d: Draft) => void;
  onManual: () => void;
}) {
  const [turns, setTurns] = useState<Turn[]>(() => (first ? [] : [{ who: 'builder', text: t('labib.builder.first') }]));
  const [typed, setTyped] = useState('');
  const [busy, setBusy] = useState<'starting' | 'thinking' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const bot = useRef<string | null>(null);
  const stop = useRef(new AbortController());

  // however the interview ends (a draft, the form, the page closed), the builder goes (a controller per mount, so a
  // development double mount doesn't leave the live one stopped)
  useEffect(() => {
    const ctl = new AbortController();
    stop.current = ctl;
    return () => {
      ctl.abort();
      if (bot.current) { void endBuilder(call, bot.current); bot.current = null; }
    };
  }, [call]);
  useEffect(() => { onBusy?.(busy !== null); return () => onBusy?.(false); }, [busy !== null]); // eslint-disable-line react-hooks/exhaustive-deps
  // a tick later, so a development double mount sends it once
  useEffect(() => {
    if (!first) return;
    const timer = setTimeout(() => void send(first), 0);
    return () => clearTimeout(timer);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const send = async (text: string) => {
    const words = text.trim();
    if (!words || busy) return;
    setTurns((all) => [...all, { who: 'you', text: words }]);
    setTyped('');
    setError(null);
    try {
      if (!bot.current) {
        setBusy('starting');
        bot.current = await startBuilder(call, { providerId, lang, skills: chips, name: t('labib.builder.title'), job: t('labib.builder.job') });
      }
      setBusy('thinking');
      const reply = await askBuilder(call, bot.current, words, { signal: stop.current.signal });
      const built = readBuilt(reply, chips.map((c) => c.id));
      if (built) {
        const id = bot.current;
        bot.current = null;
        void endBuilder(call, id);
        onDraft(draftFromBuilt(built, chips));
        return;
      }
      setTurns((all) => [...all, { who: 'builder', text: replyText(reply) || t('labib.builder.first') }]);
    } catch (e) {
      if (e instanceof BuilderStopped) return;
      setError(t('labib.builder.failed', { error: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="lb-interview" data-builder>
      <div className="lb-turns" aria-live="polite">
        {turns.map((turn, i) => (
          <div key={i} className="lb-turn" data-who={turn.who} dir="auto">
            <span className="lb-turn-who">{turn.who === 'you' ? t('labib.builder.you') : t('labib.builder.title')}</span>
            {turn.text}
          </div>
        ))}
        {busy ? <p className="lb-meta" style={{ margin: 0 }}>{busy === 'starting' ? t('labib.builder.starting') : t('labib.builder.thinking')}</p> : null}
      </div>
      {error ? <p className="lb-error" role="alert">{error}</p> : null}
      <form className="lb-compose" onSubmit={(e) => { e.preventDefault(); void send(typed); }}>
        <textarea
          className="lb-field lb-compose-field" dir="auto" rows={1} value={typed} autoFocus disabled={busy !== null}
          placeholder={t('labib.builder.placeholder')} aria-label={t('labib.builder.placeholder')}
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(typed); } }}
        />
        <button type="submit" className="lb-btn" data-variant="primary" disabled={busy !== null || !typed.trim()}>{t('labib.builder.send')}</button>
      </form>
      <div className="lb-interview-foot">
        {turns.length > 1 ? <button type="button" className="lb-btn" disabled={busy !== null} onClick={() => void send(t('labib.builder.draftNowText'))}>{t('labib.builder.draftNow')}</button> : null}
        <button type="button" className="lb-btn" data-variant="outline" data-manual onClick={onManual}>{t('labib.builder.manual')}</button>
      </div>
    </div>
  );
}
