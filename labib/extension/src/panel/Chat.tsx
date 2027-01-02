/** A chat with an agent, and a group's room. */
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { isDefaultThreadTitle } from '@appubot/chat-core';
import { botThreads, groupChats, type GroupMessage, type Thread } from '@appubot/protocol';
import { client, useModel, useT, when, type T } from './client';
import { ConnLine } from './Computers';
import { Composer } from './Composer';
import { MessageView, Pending, Words } from './Message';
import { ShareSheet } from './Share';
import { Button, Face, GroupFace, IconButton, Sheet, Spinner, doingOf } from './ui';

const titleOf = (th: Thread, t: T): string => (isDefaultThreadTitle(th.title) ? t('chat.new') : th.title.trim());

/** The messages, kept at their end while the person is there; scrolled up, they stay where they are. */
function Scroll({ children, more, loading, onOlder, tick, first }: { children: ReactNode; more: boolean; loading: boolean; onOlder: () => void; tick: unknown; first: string | undefined }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const stuck = useRef(true);
  const [away, setAway] = useState(false);
  const old = useRef({ first, height: 0 });
  useLayoutEffect(() => {
    const el = ref.current!;
    if (old.current.first !== first && !stuck.current) el.scrollTop += el.scrollHeight - old.current.height;
    if (stuck.current) el.scrollTop = el.scrollHeight;
    old.current = { first, height: el.scrollHeight };
  }, [tick, first]);
  useEffect(() => {
    const el = ref.current!;
    const o = new ResizeObserver(() => { if (stuck.current) el.scrollTop = el.scrollHeight; });
    o.observe(el); if (el.firstElementChild) o.observe(el.firstElementChild);
    return () => o.disconnect();
  }, []);
  const onScroll = () => { const el = ref.current!; const near = el.scrollHeight - el.scrollTop - el.clientHeight < 60; stuck.current = near; setAway(!near); if (el.scrollTop < 200 && more && !loading) onOlder(); };
  return <div className="scrollbox"><div ref={ref} className="scroll" onScroll={onScroll}><div className="messages">{more ? <Button kind="quiet" busy={loading} onClick={onOlder}>{t('chat.older')}</Button> : null}{children}</div></div>{away ? <IconButton name="down" className="latest" label={t('chat.latest')} onClick={() => { const el = ref.current!; stuck.current = true; el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' }); }} /> : null}</div>;
}

export function Chat({ botId, threadId }: { botId: string; threadId?: string }) {
  const t = useT();
  const { data, state, failed } = useModel();
  const [sheet, setSheet] = useState<'chats' | 'share' | null>(null);
  const bot = data.bots.find((b) => b.id === botId);
  const thread = client.threadOf({ botId, ...(threadId ? { threadId } : {}) });
  const id = thread?.id;
  useEffect(() => { if (id) { client.data((d) => (d.unread[id] ? { ...d, unread: Object.fromEntries(Object.entries(d.unread).filter(([k]) => k !== id)) as typeof d.unread } : d)); void client.history(id); } }, [id, state?.conn?.phase, data.hydrated]);
  const list = (id && data.messages[id]) || [];
  const chat = id ? data.chats[id] : undefined;
  const running = thread?.status === 'running' || thread?.status === 'waiting' || list.some((m) => m.role === 'agent' && m.status === 'streaming');
  const chats = useMemo(() => botThreads(data.threads, botId), [data.threads, botId]);
  const shared = state!.shared.some((s) => s.botId === botId && !s.auto);
  if (!bot) return <main className="page"><header className="bar"><IconButton name="back" flip label={t('back')} onClick={() => client.go({ at: 'home' })} /></header><p className="empty">{data.hydrated ? null : <Spinner />}</p></main>;
  const fresh = async () => { const th = await client.try(() => client.rpc('threads.start', { botId, fresh: true })); if (th) { client.data((d) => ({ ...d, threads: [...d.threads.filter((x) => x.id !== th.id), th] })); client.go({ at: 'chat', botId, threadId: th.id }); } };
  return (
    <main className="page">
      <header className="bar"><IconButton name="back" flip label={t('back')} onClick={() => client.go({ at: 'home' })} />
        <button type="button" className="who" title={t('chat.settings')} onClick={() => client.go({ at: 'bot', botId })}><Face bot={bot} size={30} working={running && doingOf(list.findLast((m) => m.role === 'agent' && m.status === 'streaming')?.parts)} waiting={data.pending.some((p) => p.botId === botId)} /><span className="grow"><b dir="auto">{bot.name}</b><small dir="auto">{thread && chats.length > 1 ? titleOf(thread, t) : bot.job}</small></span></button>
        <IconButton name="chats" label={t('chat.chats')} onClick={() => setSheet('chats')} /><IconButton name="plus" label={t('chat.new')} onClick={() => void fresh()} /></header>
      <ConnLine />
      {/* its own key: with the message box's, React would leave the last chat's messages on the page */}
      <Scroll key={`messages ${id ?? ''}`} more={!!chat?.hasMore && list.length > 0} loading={!!chat?.loading} onOlder={() => { if (id) void client.history(id, true); }} tick={list} first={list[0]?.id}>
        {!list.length && (!id || chat?.loaded) ? <div className="hello"><Face bot={bot} size={72} /><p>{t('chat.start', { name: bot.name })}</p></div> : null}
        {!list.length && chat?.loading ? <p className="empty"><Spinner /></p> : null}
        {list.map((m) => <MessageView key={m.id} m={m} failed={!!failed[m.id]} onRetry={() => void client.try(() => client.send(botId, failed[m.id]!, id, m.id))} />)}
        {id ? <Pending threadId={id} /> : null}
      </Scroll>
      <Composer key={`box ${id ?? botId}`} id={id ?? botId} placeholder={t('chat.write', { name: bot.name })} running={running} page onSend={(text) => client.send(botId, text, id)} onStop={() => { if (id) void client.try(() => client.rpc('chat.cancel', { threadId: id })); }}
        left={<IconButton name="tab" className={shared ? 'on' : ''} label={t('share.tab')} disabled={state?.conn?.phase !== 'connected'} onClick={() => setSheet('share')} />} />
      {sheet === 'share' ? <ShareSheet botId={botId} {...(id ? { threadId: id } : {})} name={bot.name} onClose={() => setSheet(null)} /> : null}
      {sheet === 'chats' ? <Sheet title={t('chat.chats')} onClose={() => setSheet(null)}><ul className="menu">{chats.map((c) => <li key={c.id}><button type="button" aria-current={c.id === id || undefined} onClick={() => { setSheet(null); client.go({ at: 'chat', botId, threadId: c.id }); }}><span className="grow" dir="auto">{titleOf(c, t)}</span>{data.unread[c.id] ? <i className="dot" /> : null}<time>{when(c.updatedAt)}</time></button></li>)}</ul></Sheet> : null}
    </main>
  );
}

function RoomMessage({ m }: { m: GroupMessage }) {
  const { data } = useModel();
  const bot = m.from.botId ? data.bots.find((b) => b.id === m.from.botId) : undefined;
  if (m.from.kind === 'system') return <p className="note" dir="auto">{m.text}</p>;
  if (m.from.kind === 'user') return <article className={`msg mine ${m.id === m.clientId ? 'local' : ''}`}><div className="words" dir="auto">{m.text}</div></article>;
  return <article className="msg theirs room"><Face bot={bot} size={26} /><div className="grow"><b className="from" dir="auto">{bot?.name ?? m.from.name}</b><Words text={m.text} /></div></article>;
}

export function Room({ groupId, chatId }: { groupId: string; chatId?: string }) {
  const t = useT();
  const { data, state } = useModel();
  const [sheet, setSheet] = useState(false);
  const g = data.groups.find((x) => x.id === groupId);
  const key = client.groupKey({ groupId, ...(chatId ? { chatId } : {}) });
  useEffect(() => { if (key) void client.groupHistory(groupId, key); }, [groupId, key, state?.conn?.phase, data.hydrated]);
  if (!g || !key) return <main className="page"><header className="bar"><IconButton name="back" flip label={t('back')} onClick={() => client.go({ at: 'home' })} /></header><p className="empty">{data.hydrated ? null : <Spinner />}</p></main>;
  const list = data.groupMessages[key] ?? [];
  const chat = data.groupChats[key];
  const working = g.working.map((id) => data.bots.find((b) => b.id === id)?.name).filter(Boolean).join(', ');
  const threads = data.threads.filter((x) => x.source === 'group' && x.groupId === groupId).map((x) => x.id);
  return (
    <main className="page">
      <header className="bar"><IconButton name="back" flip label={t('back')} onClick={() => client.go({ at: 'home' })} />
        <button type="button" className="who" title={t('group.settings')} onClick={() => client.go({ at: 'groupEdit', groupId })}><GroupFace group={g} bots={data.bots} size={32} /><span className="grow"><b dir="auto">{g.name}</b><small dir="auto">{g.botIds.map((id) => data.bots.find((b) => b.id === id)?.name).filter(Boolean).join(', ')}</small></span></button>
        <IconButton name="chats" label={t('chat.chats')} onClick={() => setSheet(true)} /><IconButton name="plus" label={t('chat.new')} onClick={() => void client.try(async () => { const n = await client.rpc('groups.newChat', { id: groupId }); client.data((d) => ({ ...d, groups: d.groups.map((x) => (x.id === n.id ? n : x)) })); client.go({ at: 'group', groupId, ...(n.currentChatId ? { chatId: n.currentChatId } : {}) }); })} /></header>
      <ConnLine />
      <Scroll key={`messages ${key}`} more={!!chat?.hasMore && list.length > 0} loading={!!chat?.loading} onOlder={() => void client.groupHistory(groupId, key, true)} tick={list} first={list[0]?.id}>
        {!list.length ? chat?.loaded ? <div className="hello"><GroupFace group={g} bots={data.bots} size={72} /><p>{t('group.start')}</p></div> : <p className="empty"><Spinner /></p> : null}
        {list.map((m) => <RoomMessage key={m.id} m={m} />)}
        {threads.map((id) => <Pending key={id} threadId={id} />)}
        {working ? <p className="working"><Spinner /> <span dir="auto">{working}</span></p> : null}
      </Scroll>
      <Composer key={`box ${key}`} id={key} placeholder={t('chat.write', { name: g.name })} running={g.working.length > 0} onSend={(text) => client.sendToGroup(groupId, key, text)} onStop={() => void client.try(() => client.rpc('groups.stop', { id: groupId }))} />
      {sheet ? <Sheet title={t('chat.chats')} onClose={() => setSheet(false)}><ul className="menu">{[...groupChats(g)].reverse().map((c) => <li key={c.id}><button type="button" aria-current={c.id === key || undefined} onClick={() => { setSheet(false); client.go({ at: 'group', groupId, chatId: c.id }); }}><span className="grow" dir="auto">{c.title || c.lastMessagePreview || t('chat.new')}</span></button></li>)}</ul></Sheet> : null}
    </main>
  );
}
