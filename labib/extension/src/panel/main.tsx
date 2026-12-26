import { useEffect } from 'react';
import { createRoot } from 'react-dom/client';
import { setLocale } from '@appubot/chat-core';
import { z } from 'zod';
import '@labib/avatar/avatar.css';
import '@labib/brand/mark.css';
import './panel.css';
import { Chat, Room } from './Chat';
import { client, langOf, useModel } from './client';
import { Computers, Opening } from './Computers';
import { BotForm, FolderForm, GroupForm } from './Forms';
import { Home } from './Home';
import { Settings } from './Settings';
import { Asks, SharedBar } from './Share';
import { SignIn } from './SignIn';
import { Spinner } from './ui';

z.config({ jitless: true });

function Shown() {
  const { state, view } = useModel();
  if (!state) return <main className="page"><p className="empty"><Spinner /></p></main>;
  if (!state.account) return <SignIn view={state.signIn} />;
  if (view.at === 'settings') return <Settings />;
  if (!state.computers.length) return state.byHand ? <Computers first /> : <Opening />;
  switch (view.at) {
    case 'home': return <Home />;
    case 'computers': return <Computers />;
    case 'chat': return <Chat key={view.botId} botId={view.botId} {...(view.threadId ? { threadId: view.threadId } : {})} />;
    case 'group': return <Room key={view.groupId} groupId={view.groupId} {...(view.chatId ? { chatId: view.chatId } : {})} />;
    case 'bot': return <BotForm key={view.botId ?? 'new'} {...(view.botId ? { botId: view.botId } : {})} />;
    case 'groupEdit': return <GroupForm key={view.groupId ?? 'new'} {...(view.groupId ? { groupId: view.groupId } : {})} />;
    case 'folder': return <FolderForm />;
  }
}

function App() {
  const { state, toast } = useModel();
  const lang = langOf(state);
  const theme = state?.settings.theme ?? 'system';
  useEffect(() => {
    const el = document.documentElement;
    el.lang = lang;
    el.dir = lang === 'ar' ? 'rtl' : 'ltr';
    if (theme === 'system') delete el.dataset.theme; else el.dataset.theme = theme;
    void setLocale(lang);
  }, [lang, theme]);
  return <><Shown /><SharedBar /><Asks />{toast ? <div className="toast" role="status" onClick={() => client.patch({ toast: null })}>{toast}</div> : null}</>;
}

client.start();
createRoot(document.getElementById('root')!).render(<App />);
