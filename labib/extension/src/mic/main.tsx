/** The page that asks for the microphone, once: Chrome shows its question on a page of the extension and not in the side panel. */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { APP, markSvg } from '@labib/brand';
import { say } from '../shared/strings';
import '../panel/panel.css';

const asked = new URLSearchParams(location.search);
const lang = asked.get('lang') === 'ar' ? 'ar' : 'en';
const theme = asked.get('theme');
document.documentElement.lang = lang;
document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
if (theme === 'dark' || theme === 'light') document.documentElement.dataset.theme = theme;

function Mic() {
  const [at, setAt] = useState<'ask' | 'busy' | 'ok' | 'denied' | 'missing'>('ask');
  const allow = async () => {
    setAt('busy');
    try { for (const t of (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks()) t.stop(); setAt('ok'); } catch (e) { setAt((e as DOMException).name === 'NotFoundError' ? 'missing' : 'denied'); }
  };
  return (
    <main className="signin"><div className="signin-in">
      <div className="brand"><span className="mark" aria-hidden dangerouslySetInnerHTML={{ __html: markSvg }} /><span className="word">{lang === 'ar' ? APP.nameAr : APP.name}</span></div>
      <h1>{say(lang, 'mic.title')}</h1>
      <p className="sub">{say(lang, 'mic.sub')}</p>
      {at === 'ok' ? <p className="good" role="status">{say(lang, 'mic.ok')}</p> : <button type="button" className="btn main" disabled={at === 'busy'} onClick={() => void allow()}><span>{say(lang, 'mic.allow')}</span></button>}
      {at === 'denied' || at === 'missing' ? <p className="err" role="alert">{say(lang, at === 'denied' ? 'mic.denied' : 'mic.missing')}</p> : null}
    </div></main>
  );
}
createRoot(document.getElementById('root')!).render(<Mic />);
