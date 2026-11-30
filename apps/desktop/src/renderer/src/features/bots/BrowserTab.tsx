// LABIB: the Browser tab of the bot's panel (BrowserPanel in @labib/ui: the pages a bot opened in the Labib browser)
// and what it needs of the window. Its calls go to this computer's own gateway, never the computer on screen's: the tab
// shows only for a bot on this computer (RightPanel), and only the computer's own window may dock a page. It hears
// `web.tabs.changed` from there, and takes the page out of the panel while one of the app's dialogs is open.
import { BrowserPanel, type BrowserBridge } from '@labib/ui/BrowserPanel';
import { localGateway } from '../../lib/gateway';
import { getState, selectSelectedBot, useStore } from '../../lib/store';

const bridge: BrowserBridge = {
  call: (method, params) => localGateway().call(method, params),
  onChanged: (fn) => localGateway().onAny((event, payload) => {
    if (event === 'web.tabs.changed') fn((payload as { botId: string }).botId);
  }),
  threadTitle: (id) => getState().threads.find((t) => t.id === id)?.title || undefined,
};

export function BrowserTab() {
  const bot = useStore(selectSelectedBot);
  const covered = useStore((s) => s.modal !== null || s.quitPrompt !== null);
  if (!bot) return null;
  return <BrowserPanel key={bot.id} bridge={bridge} bot={{ id: bot.id, name: bot.name }} covered={covered} />;
}
