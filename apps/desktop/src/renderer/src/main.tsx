import React, { lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
// the app's face, upright and italic (Geist, OFL: latin, latin-ext, cyrillic, vietnamese; other scripts fall back to the system's)
import '@fontsource-variable/geist';
import '@fontsource-variable/geist/wght-italic.css';
import '@fontsource-variable/jetbrains-mono';
import App from './App';
import './index.css';
import '@labib/wiring/renderer'; // LABIB: Labib's look and pages, after AppuBot's CSS (docs/UPSTREAM.md)
import { connectInspector } from '@labib/ui/inspector'; // LABIB: the developer Inspector (labib/packages/ui/src/inspector)
import { activeComputer, localGateway, onActiveComputer } from './lib/gateway';
import { getState, useStore } from './lib/store';
import { IS_MAC } from './lib/platform';
import { markOnce } from './lib/perfMarks';
import { applyLanguage, i18nReady } from './lib/i18n';
import { watchWithin } from './lib/withinMarks';

markOnce('appubot:bundle-evaluated');
// rows and bars that show while a menu inside is open or a control inside has keyboard focus (lib/withinMarks.ts)
watchWithin();

// the menu bar's call window only: the main window never loads the call bar
const VoiceBarApp = lazy(() => import('./features/voice/bar/VoiceBarApp').then((m) => ({ default: m.VoiceBarApp })));

// the menu bar's voice call opens this page in a window of its own: `?view=voicebar&bot=<id>`
const view = new URLSearchParams(window.location.search);
const bar = view.get('view') === 'voicebar' ? view.get('bot') : null;

// LABIB: the developer Inspector's bridge (not in the voice bar's window): this computer's own gateway, and the chat on
// screen when this computer is the one on screen
if (!bar) connectInspector({
  mac: IS_MAC,
  call: (method, params, opts) => localGateway().call(method, params, opts),
  local: () => activeComputer() === 'local',
  openThread: () => { const s = getState(); return activeComputer() === 'local' && s.selectedGroupId === null ? s.selectedThreadId : null; },
  subscribe: (fn) => { const a = useStore.subscribe(fn); const b = onActiveComputer(fn); return () => { a(); b(); }; },
  describe: (id) => { const s = getState(); const th = s.threads.find((x) => x.id === id); const bot = th ? s.bots.find((b) => b.id === th.botId) : undefined; return [bot?.name, th?.title].filter(Boolean).join(' · ') || undefined; },
});

const render = () => createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {bar ? <Suspense fallback={null}><VoiceBarApp botId={bar} /></Suspense> : <App />}
  </React.StrictMode>,
);
// a language other than English: its strings (a chunk of their own) first, so the window never starts in English
const start = () => { applyLanguage(); render(); };
const ready = i18nReady();
if (ready) void ready.then(start); else start();
