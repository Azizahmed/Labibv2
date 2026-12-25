/** The page that asks for the microphone, once: Chrome shows its question on a page of the extension and not in the side panel. */
import { useState } from 'react';
import { createRoot } from 'react-dom/client';
import { say } from '../shared/strings';
import { Front } from '../panel/ui';
import '@labib/brand/mark.css';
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
    <Front lang={lang} eyes={at === 'ok' ? 'happy' : 'open'}>
      <div className="head"><h1>{say(lang, 'mic.title')}</h1><p>{say(lang, 'mic.sub')}</p></div>
      {at === 'ok' ? <p className="good" role="status">{say(lang, 'mic.ok')}</p> : <button type="button" className="btn main" disabled={at === 'busy'} onClick={() => void allow()}><span>{say(lang, 'mic.allow')}</span></button>}
      {at === 'denied' || at === 'missing' ? <p className="err" role="alert">{say(lang, at === 'denied' ? 'mic.denied' : 'mic.missing')}</p> : null}
    </Front>
  );
}
createRoot(document.getElementById('root')!).render(<Mic />);
