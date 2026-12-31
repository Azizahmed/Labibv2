'use client';
/** What the help and status pages read when they are opened: the articles and incidents the operators wrote in the panel. */
import { useEffect, useState } from 'react';
import { apiFetch, fmtDateTime } from '@/lib/api';
import { t, type Key, type Lang } from '@/lib/strings';

interface Incident { id: string; part: string; status: string; ar: string; en: string; startedAt: number; endedAt: number | null }
const PARTS = ['all', 'app', 'computers', 'signin', 'payments', 'website', 'relay'];
const STATES = ['looking', 'found', 'watching', 'over'];

export function ServiceNow({ lang }: { lang: Lang }) {
  const [read, setRead] = useState<{ now: number; items: Incident[] } | 'failed' | null>(null);
  useEffect(() => {
    const go = () => void apiFetch<{ now: number; items: Incident[] }>('/v1/public/status').then(setRead, () => setRead('failed'));
    go();
    const every = setInterval(() => { if (!document.hidden) go(); }, 60_000);
    return () => clearInterval(every);
  }, []);
  if (!read) return <p role="status">{t(lang, 'status.reading')}</p>;
  // the server that answers this is the one everything else needs: no answer is itself an answer
  if (read === 'failed') return <p className="alert alert-err" role="status">{t(lang, 'status.failed')}</p>;
  const now = read.items.filter((x) => !x.endedAt), past = read.items.filter((x) => x.endedAt);
  const one = (x: Incident) => (
    <li key={x.id}>
      <h3>{PARTS.includes(x.part) ? t(lang, `status.part.${x.part}` as Key) : x.part}: {STATES.includes(x.status) ? t(lang, `status.state.${x.status}` as Key) : x.status}</h3>
      <p className="ops-text" dir="auto">{x[lang]}</p>
      <p className="line">{t(lang, 'status.began', { at: fmtDateTime(x.startedAt, lang) })}{x.endedAt ? ` ${t(lang, 'status.ended', { at: fmtDateTime(x.endedAt, lang) })}` : ''}</p>
    </li>
  );
  return (
    <>
      <p className={now.length ? 'alert alert-warn' : 'alert alert-ok'} role="status">{t(lang, now.length ? 'status.some' : 'status.good')}</p>
      {now.length ? <ul className="credits">{now.map(one)}</ul> : null}
      <p className="line">{t(lang, 'status.at', { at: fmtDateTime(read.now, lang) })}</p>
      <h2>{t(lang, 'status.past')}</h2>
      {past.length ? <ul className="credits">{past.map(one)}</ul> : <p>{t(lang, 'status.none')}</p>}
    </>
  );
}

interface Article { slug: string; titleAr: string; titleEn: string | null; bodyAr: string; bodyEn: string | null }
/** an article's text: paragraphs, "## " a heading, "- " a list. Text only, never markup from the server */
export function ArticleText({ text }: { text: string }) {
  return <>{text.trim().split(/\n{2,}/).map((part, i) => {
    const lines = part.split('\n');
    if (lines.every((l) => /^\s*-\s+/.test(l))) return <ul key={i}>{lines.map((l, k) => <li key={k}>{l.replace(/^\s*-\s+/, '')}</li>)}</ul>;
    if (lines.length === 1 && /^##\s+/.test(part)) return <h3 key={i}>{part.replace(/^##\s+/, '')}</h3>;
    return <p key={i} className="ops-text">{part}</p>;
  })}</>;
}
export function Articles({ lang }: { lang: Lang }) {
  const [items, setItems] = useState<Article[]>([]);
  const [open, setOpen] = useState('');
  useEffect(() => {
    setOpen(decodeURIComponent(location.hash.slice(1)));
    void apiFetch<{ items: Article[] }>('/v1/public/help').then((r) => setItems(r.items), () => undefined);
  }, []);
  // an address that names an article opens on it once it is read
  useEffect(() => { if (open && items.some((a) => a.slug === open)) document.getElementById(open)?.scrollIntoView(); }, [items, open]);
  if (!items.length) return null;
  return (
    <div className="help-list">
      {items.map((a) => {
        const en = lang === 'en' && a.bodyEn ? a.bodyEn : null, body = lang === 'en' ? en ?? a.bodyAr : a.bodyAr, own = lang === 'ar' || !!en;
        return <details key={a.slug} id={a.slug} open={a.slug === open}><summary dir="auto">{lang === 'en' ? a.titleEn ?? a.titleAr : a.titleAr}</summary><div dir={own ? undefined : 'rtl'} lang={own ? undefined : 'ar'}><ArticleText text={body} /></div></details>;
      })}
    </div>
  );
}
