'use client';
/**
 * "Hire the team": opens Labib on that team (`labib://hire?team=<id>`, read by the app and the phone). A page can't ask
 * whether Labib is installed, so it tries: the browser leaving the page, or asking about the link, means there is one.
 * When nothing happens, it says so and offers the download. Without a script it is a plain link.
 */
import { useEffect, useRef, useState } from 'react';
import { teamHireLink } from '@labib/brand';
import { href } from '@/lib/site';
import { t, type Lang } from '@/lib/strings';
import { Icon } from './Icon';

/** how long a browser may take to open the app or ask about it */
const WAIT_MS = 2500;

/** Firefox and Safari show an error page for a link no app answers, so it goes to a frame there */
function openApp(link: string): void {
  if ('userAgentData' in navigator || /Chrome\//.test(navigator.userAgent)) { window.location.href = link; return; }
  const frame = document.createElement('iframe');
  frame.hidden = true;
  frame.src = link;
  document.body.append(frame);
  setTimeout(() => frame.remove(), WAIT_MS + 500);
}

export function HireTeam({ lang, id }: { lang: Lang; id: string }) {
  const [state, setState] = useState<'idle' | 'opening' | 'opened' | 'missing'>('idle');
  const stop = useRef<(() => void) | null>(null);
  useEffect(() => () => stop.current?.(), []);

  const hire = (e: React.MouseEvent) => {
    e.preventDefault();
    stop.current?.();
    setState('opening');
    const end = (to: 'opened' | 'missing') => { stop.current?.(); setState(to); };
    const left = () => end('opened');
    const hid = () => { if (document.hidden) left(); };
    const timer = setTimeout(() => end('missing'), WAIT_MS);
    window.addEventListener('blur', left);
    document.addEventListener('visibilitychange', hid);
    stop.current = () => { clearTimeout(timer); window.removeEventListener('blur', left); document.removeEventListener('visibilitychange', hid); stop.current = null; };
    openApp(teamHireLink(id));
  };

  return (
    <div className="hire">
      <a className="btn main" href={teamHireLink(id)} onClick={hire}>{t(lang, 'team.hire')}</a>
      <div className="hire-tells" role="status">
        {state === 'missing' ? (
          <div className="card">
            <b>{t(lang, 'team.missing')}</b>
            <p>{t(lang, 'team.missing.how')}</p>
            <a className="btn sm" href={href(lang, '/download/')}><Icon name="download" size={17} />{t(lang, 'work.cta')}</a>
          </div>
        ) : <p className="small">{t(lang, state === 'opening' ? 'team.opening' : state === 'opened' ? 'team.opened' : 'team.hire.how')}</p>}
      </div>
    </div>
  );
}
