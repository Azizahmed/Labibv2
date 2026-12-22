/** The computer's agents and groups as its own sidebar keeps them: the pinned ones, the folders, and the rest. */
import { useMemo, useState } from 'react';
import { buildRoster, folderOrder, inFolders, type RosterRow } from '@appubot/chat-core';
import { stripMarkdown, type Group } from '@appubot/protocol';
import { client, useModel, useT, when } from './client';
import { ConnLine } from './Computers';
import { Face, GroupFace, Icon, IconButton, Sheet, Spinner, TextInput, dirOf } from './ui';

function BotRow({ r }: { r: RosterRow }) {
  const t = useT();
  const line = r.presence === 'needs-you' ? t('needs') : r.latest?.lastMessagePreview ? stripMarkdown(r.latest.lastMessagePreview) : r.presence === 'working' ? t('working') : r.bot.job;
  return (
    <li><button type="button" className={`rowbtn ${r.unread ? 'unread' : ''}`} onClick={() => client.go({ at: 'chat', botId: r.bot.id })}>
      <Face bot={r.bot} size={40} working={r.presence === 'working'} waiting={r.presence === 'needs-you'} />
      <span className="grow"><b dir="auto">{r.bot.name}</b><small dir={dirOf(line)} className={r.presence === 'needs-you' ? 'attn' : ''}>{line}</small></span>
      {r.unread ? <i className="dot" /> : r.latest ? <time>{when(r.latest.updatedAt)}</time> : null}
    </button></li>
  );
}
function GroupRow({ g }: { g: Group }) {
  const t = useT();
  const { data } = useModel();
  const line = g.working.length ? t('working') : stripMarkdown(g.lastMessagePreview);
  return (
    <li><button type="button" className="rowbtn" onClick={() => client.go({ at: 'group', groupId: g.id })}>
      <GroupFace group={g} bots={data.bots} size={40} />
      <span className="grow"><b dir="auto">{g.name}</b><small dir={dirOf(line)}>{line}</small></span>
      {g.lastActiveAt ? <time>{when(g.lastActiveAt)}</time> : null}
    </button></li>
  );
}

export function Home() {
  const t = useT();
  const { data, computerSettings, state } = useModel();
  const [query, setQuery] = useState('');
  const [making, setMaking] = useState(false);
  const [shut, setShut] = useState<Record<string, true>>({});
  const waiting = useMemo(() => new Set(data.pending.map((p) => p.threadId)), [data.pending]);
  const q = query.trim().toLowerCase();
  const rows = buildRoster([...data.bots].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)), data.threads, { unread: data.unread, waiting, query });
  const groups = data.groups.filter((g) => !q || g.name.toLowerCase().includes(q));
  const pinned = { bots: rows.filter((r) => r.bot.pinned), groups: groups.filter((g) => g.pinned) };
  const order = folderOrder(computerSettings?.rosterFolders, [...data.bots.map((b) => b.rosterFolder), ...data.groups.map((g) => g.rosterFolder)]);
  const sorted = inFolders(rows.filter((r) => !r.bot.pinned), groups.filter((g) => !g.pinned), order, { bot: (r) => r.bot.rosterFolder, group: (g) => g.rosterFolder });
  const name = state!.computers.find((c) => c.active)?.name ?? '';
  const none = !rows.length && !groups.length;
  return (
    <main className="page">
      <header className="bar home">
        <button type="button" className="pcname" onClick={() => client.go({ at: 'computers' })} title={t('pc.list')}><Icon name={state!.computers.find((c) => c.active)?.cloud ? 'cloud' : 'pc'} /><b dir="auto">{name}</b><Icon name="down" size={14} /></button>
        <IconButton name="plus" label={t('home.new')} disabled={!data.hydrated} onClick={() => setMaking(true)} />
        <IconButton name="gear" label={t('settings')} onClick={() => client.go({ at: 'settings' })} />
      </header>
      <ConnLine />
      <div className="body">
        {data.bots.length + data.groups.length > 6 || q ? <div className="search"><Icon name="search" size={16} /><TextInput type="search" aria-label={t('home.search')} placeholder={t('home.search')} value={query} onChange={(e) => setQuery(e.target.value)} /></div> : null}
        {!data.hydrated ? <p className="empty"><Spinner /></p> : none ? <p className="empty">{q ? t('home.none', { name: query.trim() }) : t('home.empty')}</p> : null}
        {pinned.bots.length || pinned.groups.length ? <section><h2 className="over">{t('home.pinned')}</h2><ul className="roster">{pinned.bots.map((r) => <BotRow key={r.bot.id} r={r} />)}{pinned.groups.map((g) => <GroupRow key={g.id} g={g} />)}</ul></section> : null}
        {sorted.folders.map((f) => (q && !f.bots.length && !f.groups.length ? null : (
          <section key={f.name}><h2 className="over"><button type="button" aria-expanded={!shut[f.name]} onClick={() => setShut((s) => { const n = { ...s }; if (n[f.name]) delete n[f.name]; else n[f.name] = true; return n; })}><Icon name="folder" size={14} /><span dir="auto">{f.name}</span><small>{f.bots.length + f.groups.length}</small></button></h2>
            {shut[f.name] && !q ? null : <ul className="roster">{f.bots.map((r) => <BotRow key={r.bot.id} r={r} />)}{f.groups.map((g) => <GroupRow key={g.id} g={g} />)}</ul>}</section>)))}
        {sorted.groups.length ? <section><h2 className="over">{t('home.groups')}</h2><ul className="roster">{sorted.groups.map((g) => <GroupRow key={g.id} g={g} />)}</ul></section> : null}
        {sorted.bots.length ? <section><h2 className="over">{t('home.agents')}</h2><ul className="roster">{sorted.bots.map((r) => <BotRow key={r.bot.id} r={r} />)}</ul></section> : null}
      </div>
      {making ? <Sheet title={t('home.new')} onClose={() => setMaking(false)}><ul className="menu">{([['bot', 'new.agent', 'edit'], ['groupEdit', 'new.group', 'chats'], ['folder', 'new.folder', 'folder']] as const).map(([at, key, icon]) => <li key={at}><button type="button" onClick={() => client.go({ at })}><Icon name={icon} />{t(key)}</button></li>)}</ul></Sheet> : null}
    </main>
  );
}
