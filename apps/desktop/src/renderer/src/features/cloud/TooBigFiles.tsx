/**
 * LABIB: the files too big to copy (`sync.status` `tooBig`): one line for those here and one for those in the cloud, their names for who asks. Spans only: it sits in a
 * paragraph in Settings › Account and under the plan cards.
 */
import { useState } from 'react';
import { t } from '../../lib/i18n';
import { tooBigLeft, tooBigWords } from './homeView';
import { useCloud } from './cloudAccount';
import { useSync } from './syncStore';

export function TooBigFiles({ className }: { className?: string }) {
  const status = useSync((s) => s.status);
  const kept = useCloud((s) => !!s.view?.computer?.copy);
  return <>{tooBigWords(status, kept).map((words) => <TooBigLine key={words.text} words={words} className={className} />)}</>;
}

function TooBigLine({ words, className }: { words: ReturnType<typeof tooBigWords>[number]; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className={className ? `block ${className}` : 'block'} data-too-big="">
      {words.text}
      {words.names.length ? (
        <>
          {' '}
          <button type="button" className="cursor-pointer text-fg-2 underline underline-offset-2" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {t(open ? 'labib.app.home.bigHide' : 'labib.app.home.bigShow')}
          </button>
        </>
      ) : null}
      {open ? (
        <span className="selectable mt-1 block">
          {words.names.map((n, i) => <span key={i} className="block truncate"><bdi>{n}</bdi></span>)}
          {words.more ? <span className="block">{words.more}</span> : null}
        </span>
      ) : null}
    </span>
  );
}

/** Those only a kept cloud computer has, across its card in Billing: before it is deleted, there or by itself. */
export function TooBigLeft() {
  const line = tooBigLeft(useSync((s) => s.status), true);
  return line ? <p className="border-t border-[color-mix(in_srgb,var(--ab-fg)_6%,transparent)] px-4 py-3 text-copy leading-5 text-fg" data-too-big="">{line}</p> : null;
}
