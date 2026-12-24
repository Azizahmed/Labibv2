/** Where the person writes, or speaks. */
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { client, clock, langOf, useModel, useT } from './client';
import { micAccess, record, type Recording } from './dictate';
import { isWebPage } from '../shared/hosts';
import { Icon, IconButton, Spinner, dirOf, useNow } from './ui';

const drafts = new Map<string, string>();

/** The page in front of the person, which goes with their message unless they switch it off. */
function PageChip() {
  const t = useT();
  const { state } = useModel();
  const [tab, setTab] = useState<{ title: string; icon?: string } | null>(null);
  useEffect(() => {
    let win: number | undefined;
    const read = () => void (async () => {
      win ??= (await chrome.windows.getCurrent()).id;
      const [x] = await chrome.tabs.query({ active: true, ...(win !== undefined ? { windowId: win } : {}) });
      setTab(x && isWebPage(x.url) ? { title: x.title || new URL(x.url!).host, ...(x.favIconUrl?.startsWith('data:') ? { icon: x.favIconUrl } : {}) } : null);
    })().catch(() => undefined);
    read();
    chrome.tabs.onActivated.addListener(read); chrome.tabs.onUpdated.addListener(read);
    return () => { chrome.tabs.onActivated.removeListener(read); chrome.tabs.onUpdated.removeListener(read); };
  }, []);
  const on = state!.settings.page;
  // never a page's name on a computer whose agents wouldn't hear of it
  if (on && state!.old) {
    const name = state!.computers.find((c) => c.active)?.name ?? '';
    return <button type="button" className="pagechip old" title={t('page.old.sub', { name })} onClick={() => client.toast(t('page.old.sub', { name }))}><Icon name="tab" size={14} /><span>{t('page.old', { name })}</span></button>;
  }
  return (
    <button type="button" className={`pagechip ${on ? 'on' : ''}`} aria-pressed={on} title={t(on ? 'page.on.sub' : 'page.off.sub')} onClick={() => void client.try(() => client.call('settings.set', { patch: { page: !on } }))}>
      {on && tab?.icon ? <img src={tab.icon} alt="" /> : <Icon name="tab" size={14} />}<span dir="auto">{!on ? t('page.off') : tab ? tab.title : t('page.none')}</span>
    </button>
  );
}

export function Composer({ id, placeholder, running, onSend, onStop, left, page }: { /** the chat it writes in: a draft waits there */ id: string; placeholder: string; running: boolean; onSend: (text: string) => Promise<void>; onStop: () => void; left?: ReactNode; /** the page in front goes with what is written here */ page?: boolean }) {
  const t = useT();
  const { state } = useModel();
  const [text, set] = useState(() => drafts.get(id) ?? '');
  const box = useRef<HTMLTextAreaElement>(null);
  const [rec, setRec] = useState<{ r: Recording; at: number } | null>(null);
  const [hearing, setHearing] = useState(false);
  const live = useRef<Recording | null>(null);
  const now = useNow(100, !!rec);
  const write = (v: string) => { set(v); drafts.set(id, v); };
  const connected = state?.conn?.phase === 'connected';

  useEffect(() => { const el = box.current; if (!el) return; el.style.height = 'auto'; el.style.height = `${Math.min(el.scrollHeight, 180)}px`; }, [text, rec]);
  useEffect(() => () => { live.current?.cancel(); }, []);

  const send = () => { const v = text.trim(); if (!v) return; write(''); void client.try(() => onSend(v)).then(() => undefined); };
  const key = (e: KeyboardEvent) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } };

  const finish = async () => {
    const r = live.current;
    live.current = null;
    setRec(null);
    if (!r) return;
    setHearing(true);
    await client.try(async () => {
      const audio = await r.stop();
      const heard = (await client.rpc('voice.transcribe', { audio, format: 'pcm16', keep: false })).text.trim();
      if (!heard) { client.toast(t('mic.nothing')); return; }
      const el = box.current;
      const at = el?.selectionStart ?? Infinity;
      set((v) => { const a = v.slice(0, at), b = v.slice(at); const next = `${a}${a && !/\s$/.test(a) ? ' ' : ''}${heard}${b && !/^\s/.test(b) ? ' ' : ''}${b}`; drafts.set(id, next); return next; });
    });
    setHearing(false);
    box.current?.focus();
  };
  const start = async () => {
    // the panel can't show Chrome's own question about the microphone: a page of the extension asks it once
    if ((await micAccess()) !== 'granted') { client.toast(t('mic.ask')); await client.try(() => client.call('mic.open')); return; }
    try { const r = await record(() => { void finish(); }); live.current = r; setRec({ r, at: Date.now() }); } catch (e) {
      if ((e as { code?: string }).code === 'mic_blocked') { client.toast(t('mic.ask')); await client.try(() => client.call('mic.open')); } else client.say(e);
    }
  };

  if (rec) return (
    <div className="composer rec">
      <IconButton name="close" label={t('cancel')} onClick={() => { live.current?.cancel(); live.current = null; setRec(null); }} />
      <span className="meter" aria-hidden><i style={{ transform: `scaleX(${0.04 + 0.96 * rec.r.level()})` }} /></span><time role="timer" dir="ltr">{clock(now - rec.at)}</time>
      <IconButton name="check" className="go" label={t('mic.stop')} onClick={() => void finish()} />
    </div>
  );
  return (
    <div className="composer">
      {page ? <PageChip /> : null}
      <textarea ref={box} rows={1} value={text} placeholder={placeholder} aria-label={placeholder} dir={text ? dirOf(text) : langOf(state) === 'ar' ? 'rtl' : 'ltr'} onChange={(e) => write(e.target.value)} onKeyDown={key} />
      <div className="tools">
        {left}
        <span className="grow" />
        {hearing ? <span className="hint" role="status"><Spinner /> {t('mic.busy')}</span> : <IconButton name="mic" label={t('mic.start')} disabled={!connected} onClick={() => void start()} />}
        {running && !text.trim() ? <IconButton name="stop" className="go" label={t('chat.stop')} onClick={onStop} /> : <IconButton name="send" className="go" label={t('chat.send')} disabled={!text.trim()} onClick={send} />}
      </div>
    </div>
  );
}
