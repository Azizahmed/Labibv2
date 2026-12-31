// A bot's card in the chat (a `component` part): its heading, then by its state a skeleton with what the bot is doing,
// the reason it failed, or the kind drawn from its props, with the card's own buttons under it. What the user does on
// it goes to the computer (`chat.ui`), whose new copy of the card comes back as the message's part; an event that is
// turned down says why on the card for a moment.
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import { checkProps, type ComponentPart, type UiEvent } from '@labib/genui';
import { useLang } from '../lang';
import { A2uiCard } from './A2ui';
import { ChartCard } from './Chart';
import { CardEnvContext, dirOf, type CardEnv } from './context';
import { ActionButtons, AppCard, CardsCard, InvoiceCard, MatchCard, StatsCard, TableCard, TasksCard, TimelineCard } from './kinds';
import { ScreensCard } from './Screens';
import './genui.css';

export interface ComponentCardProps {
  part: ComponentPart;
  /** sends the user's event to the computer (`chat.ui` with the card's thread, message and id) */
  onEvent(ev: UiEvent): Promise<unknown>;
  /** opens a link in the user's browser */
  onOpenUrl(url: string): void;
  /** the chat's own markdown, for a declarative card's text and a card this version can't draw */
  markdown(text: string): ReactNode;
}

const ERROR_SHOWN_MS = 5000;

export function ComponentCard({ part, onEvent, onOpenUrl, markdown }: ComponentCardProps) {
  const lang = useLang();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current); }, []);

  const send = useCallback(async (ev: UiEvent) => {
    // a button press starts a turn: one at a time; ticks and typing never wait
    const blocking = ev.type === 'action';
    if (blocking) setBusy(true);
    try {
      await onEvent(ev);
      setError(null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      setError(t('labib.genui.couldNot', { error: msg }));
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setError(null), ERROR_SHOWN_MS);
      throw e;
    } finally {
      if (blocking) setBusy(false);
    }
  }, [onEvent]);

  const env = useMemo<CardEnv>(() => ({ lang, send, openUrl: onOpenUrl, markdown, busy, picks: part.picks ?? [] }), [lang, send, onOpenUrl, markdown, busy, part.picks]);
  // checked again here: a card from a newer Labib (a kind or a prop this version doesn't know) shows in words instead
  const checked = useMemo(() => (part.status === 'ready' ? checkProps(part.kind, part.props) : null), [part.status, part.kind, part.props]);
  const props = (checked?.ok ? checked.props : part.props) as Record<string, unknown>;
  const title = part.title ?? (typeof props.title === 'string' ? props.title : undefined);
  const subtitle = typeof props.subtitle === 'string' ? props.subtitle : undefined;

  let body: ReactNode = null;
  if (part.status === 'loading') {
    body = (
      <div className="lb-gu-loading" aria-busy="true">
        <div className="lb-gu-loading-line"><span className="lb-gu-spin" aria-hidden="true" />{part.message || t('labib.genui.loading')}</div>
        <div className="lb-gu-skel" /><div className="lb-gu-skel" /><div className="lb-gu-skel" />
      </div>
    );
  } else if (part.status === 'error') {
    body = <div className="lb-gu-failed" role="alert"><span aria-hidden="true">⚠</span><span>{part.message || t('labib.genui.failed')}</span></div>;
  } else if (!checked?.ok) {
    body = <><div className="lb-gu-muted" style={{ fontSize: 12 }}>{t('labib.genui.unknown')}</div><div className="lb-gu-words">{markdown(part.text)}</div></>;
  } else {
    switch (part.kind) {
      case 'tasks': body = <TasksCard p={props as never} />; break;
      case 'table': body = <TableCard p={props as never} />; break;
      case 'chart': body = <ChartCard p={props as never} />; break;
      case 'stats': body = <StatsCard p={props as never} />; break;
      case 'cards': body = <CardsCard p={props as never} />; break;
      case 'timeline': body = <TimelineCard p={props as never} />; break;
      case 'invoice': body = <InvoiceCard p={props as never} />; break;
      case 'match': body = <MatchCard p={props as never} />; break;
      case 'app': body = <AppCard p={props as never} />; break;
      case 'screens': body = <ScreensCard p={props as never} />; break;
      case 'ui': body = <A2uiCard p={props as never} />; break;
    }
  }

  return (
    <CardEnvContext.Provider value={env}>
      {/* the card reads in its own words' direction (an English card in an Arabic window, and the other way round); an
          app's card has the window's words around its name */}
      <section className="lb-gu" dir={part.kind === 'app' && checked?.ok ? (lang === 'ar' ? 'rtl' : 'ltr') : dirOf(part.text.replace(/[*_#`[\]|-]/g, ''))} data-kind={part.kind} data-status={part.status} aria-label={title ?? part.kind}>
        {(title || subtitle) && (
          <header className="lb-gu-head">
            <div className="lb-gu-titles">
              {title && <h3 className="lb-gu-title" dir={dirOf(title)}>{title}</h3>}
              {subtitle && <p className="lb-gu-sub" dir={dirOf(subtitle)}>{subtitle}</p>}
            </div>
          </header>
        )}
        {body}
        {part.status === 'ready' && checked?.ok && <ActionButtons actions={props.actions as never} />}
        {error && <div className="lb-gu-err" role="status">{error}</div>}
      </section>
    </CardEnvContext.Provider>
  );
}
