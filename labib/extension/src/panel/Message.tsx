/** One message of a chat: its words as they come, files, and what the agent asks. */
import { memo, useEffect, useRef, useState } from 'react';
import Markdown from 'react-markdown';
import gfm from 'remark-gfm';
import { createSmoothRevealState, isAppendOnly, isLocalId, stepSmoothReveal } from '@appubot/chat-core';
import type { Message as Msg, Part } from '@appubot/protocol';
import { client, useModel, useT } from './client';
import { Button, Spinner, TextInput, dirOf, doingOf } from './ui';

/** Text that arrives in lumps is let out evenly (chat-core `streaming`), and at once for a person who asked for less motion. */
export function useReveal(text: string, live: boolean): string {
  const [n, setN] = useState(live ? 0 : text.length);
  const now = useRef({ text, n, live });
  const calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!isAppendOnly(now.current.text, text)) now.current.n = text.length;
  now.current = { text, n: now.current.n, live };
  useEffect(() => {
    if (calm || now.current.n >= text.length) { now.current.n = text.length; setN(text.length); return undefined; }
    const s = createSmoothRevealState(now.current.n);
    let raf = 0;
    const step = (at: number) => {
      const r = stepSmoothReveal(s, at, now.current.text.length, now.current.n);
      if (r.emitCount !== null) { now.current.n = r.emitCount; setN(r.emitCount); }
      if (!r.done) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [text, calm]);
  return calm || (!live && n >= text.length) ? text : text.slice(0, n);
}

/** Markdown with no HTML and no remote pictures: an address in an agent's words is a link to press, never a request made by showing it. */
export const Words = memo(function Words({ text }: { text: string }) {
  return (
    <div className="words" dir={dirOf(text)}>
      <Markdown remarkPlugins={[gfm]} components={{
        a: ({ href, children }) => (/^(https?|mailto):/i.test(href ?? '') ? <a href={href} target="_blank" rel="noreferrer noopener">{children}</a> : <span>{children}</span>),
        img: ({ src, alt }) => (typeof src === 'string' && /^https?:/i.test(src) ? <a href={src} target="_blank" rel="noreferrer noopener">{alt || src}</a> : <span>{alt}</span>),
        table: ({ children }) => <div className="wide"><table>{children}</table></div>,
        p: ({ children, node: _n, ...p }) => <p dir="auto" {...p}>{children}</p>, li: ({ children, node: _n, ...p }) => <li dir="auto" {...p}>{children}</li>,
      }}>{text}</Markdown>
    </div>
  );
});
function Live({ text, live }: { text: string; live: boolean }) { return <Words text={useReveal(text, live)} />; }

const blobUrl = (type: string, b64: string): string => URL.createObjectURL(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type }));

/** A picture of the chat, read from the computer through the connection. */
function Picture({ part }: { part: Extract<Part, { type: 'image' }> }) {
  const t = useT();
  const [src, setSrc] = useState(part.data ? `data:${part.mimeType};base64,${part.data}` : '');
  const url = part.url ?? (part.fileId ? `/files/${part.fileId}` : '');
  useEffect(() => {
    if (part.data || !url) return undefined;
    let made = '';
    let gone = false;
    client.call('file.read', { url }).then((f) => { if (gone || !/^image\/(png|jpe?g|gif|webp|avif|bmp)/.test(f.type)) return; made = blobUrl(f.type, f.base64); setSrc(made); }, () => undefined);
    return () => { gone = true; if (made) URL.revokeObjectURL(made); };
  }, [part.data, url]);
  return src ? <img className="pic" src={src} alt={t('chat.image')} /> : <span className="pic none"><Spinner /></span>;
}

function FileLine({ part }: { part: Extract<Part, { type: 'file' }> }) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const f = part.file;
  const save = async () => {
    setBusy(true);
    await client.try(async () => {
      const r = await client.call('file.read', { url: f.url });
      const a = document.createElement('a');
      a.href = blobUrl(r.type || 'application/octet-stream', r.base64);
      a.download = f.name;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
    });
    setBusy(false);
  };
  return <div className="file"><span className="grow" dir="auto">{f.name}</span>{f.url ? <Button kind="quiet" busy={busy} onClick={() => void save()}>{t('chat.save')}</Button> : null}</div>;
}

function Question({ part, live }: { part: Extract<Part, { type: 'question' }>; live: boolean }) {
  const t = useT();
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const answer = async (a: string) => { if (!a.trim() || busy) return; setBusy(true); await client.try(() => client.rpc('chat.answer', { questionId: part.questionId, answer: a.trim() })); setBusy(false); };
  const open = live && part.answer === undefined && !part.declined;
  return (
    <div className="ask">
      <p dir={dirOf(part.question)}>{part.question}</p>
      {part.answer !== undefined ? <p className="hint">{t('chat.answered', { name: part.answer })}</p> : null}
      {!open ? null : part.form ? <p className="hint">{t('chat.form')}</p> : <>
        <div className="row wrap">{part.options.map((o) => <Button key={o} disabled={busy} onClick={() => void answer(o)}>{o}</Button>)}</div>
        <form className="row" onSubmit={(e) => { e.preventDefault(); void answer(text); }}><TextInput aria-label={t('chat.answer')} placeholder={t('chat.answer')} value={text} onChange={(e) => setText(e.target.value)} /><Button type="submit" kind="main" busy={busy} disabled={!text.trim()}>{t('chat.send')}</Button></form>
      </>}
    </div>
  );
}

const STEPS: ReadonlySet<Part['type']> = new Set(['tool_call', 'thought', 'plan'] as const);

export const MessageView = memo(function MessageView({ m, failed, onRetry }: { m: Msg; failed?: boolean; onRetry?: () => void }) {
  const t = useT();
  const live = m.status === 'streaming';
  const mine = m.role === 'user';
  if (!mine && m.status === 'cancelled' && !m.parts.length) return m.stopReason?.startsWith('unread:') ? null : <p className="note">{t('chat.stopped')}</p>;
  // what it did on the way (tools, thoughts, plans) is never shown, nor how much of it there was
  const shown = m.parts.filter((p) => !STEPS.has(p.type));
  const last = m.parts[m.parts.length - 1];
  if (!mine && !live && m.status !== 'error' && m.status !== 'cancelled' && !shown.length && !failed) return null;
  return (
    <article className={`msg ${mine ? 'mine' : 'theirs'} ${isLocalId(m.id) ? 'local' : ''}`}>
      {shown.map((p, k) => {
        switch (p.type) {
          case 'text': return p.text.trim() ? (mine ? <div key={k} className="words" dir={dirOf(p.text)}>{p.text}</div> : <Live key={k} text={p.text} live={live && p === last} />) : null;
          case 'image': return <Picture key={k} part={p} />;
          case 'file': return <FileLine key={k} part={p} />;
          case 'question': return <Question key={p.questionId} part={p} live={live} />;
          case 'system': return <p key={k} className={`note ${p.level}`} dir="auto">{p.text}</p>;
          case 'voice': return p.transcript && !m.parts.some((x) => x.type === 'text') ? <div key={k} className="words" dir="auto">{p.transcript}</div> : null;
          case 'component': case 'app': return p.text ? <Words key={k} text={p.text} /> : <p key={k} className="hint">{t('chat.card', { name: p.title ?? '' })} {t('chat.open')}</p>;
          case 'page': return <p key={k} className="hint"><b dir="auto">{p.title}</b> {t('chat.open')}</p>;
          default: return null;
        }
      })}
      {live && (!last || !['question', 'text'].includes(last.type)) ? <p className="working"><Spinner /> {t(doingOf(m.parts) === 'working' ? 'working' : 'chat.thinking')}</p> : null}
      {m.status === 'cancelled' && m.parts.length ? <p className="note">{t('chat.stopped')}</p> : null}
      {m.status === 'error' ? <p className="note error" dir="auto">{m.error || t('e.failed')}</p> : null}
      {failed ? <p className="note error">{t('chat.failed')} <button type="button" className="link inline" onClick={onRetry}>{t('retry')}</button></p> : null}
    </article>
  );
});

/** The computer's own approval cards for this chat (`permissions.respond`). */
export function Pending({ threadId }: { threadId: string }) {
  const t = useT();
  const { data } = useModel();
  const [busy, setBusy] = useState('');
  return <>{data.pending.filter((p) => p.threadId === threadId).map((p) => (
    <section key={p.id} className="card attn" role="alertdialog" aria-label={p.title}>
      <h2>{t('perm.title', { name: data.bots.find((b) => b.id === p.botId)?.name ?? '' })}</h2>
      <p dir="auto">{p.title}</p>
      {p.rawInput && typeof p.rawInput === 'object' ? <pre dir="ltr">{JSON.stringify(p.rawInput, null, 1).slice(0, 1500)}</pre> : null}
      <div className="row wrap">{p.options.map((o) => <Button key={o.optionId} kind={o.kind === 'allow_once' ? 'main' : o.kind.startsWith('reject') ? 'quiet' : 'plain'} disabled={!!busy} busy={busy === o.optionId} onClick={async () => { setBusy(o.optionId); await client.try(() => client.rpc('permissions.respond', { id: p.id, optionId: o.optionId })); setBusy(''); }}>{t(`perm.${o.kind}`)}</Button>)}</div>
    </section>
  ))}</>;
}
