/**
 * LABIB: the files too big to copy (`sync.status` `tooBig`): one line, their names for who asks. Spans only: it sits in a
 * paragraph in Settings › Account and under the plan cards.
 */
import { useState } from 'react';
import { t } from '../../lib/i18n';
import { tooBigWords } from './homeView';
import { useSync } from './syncStore';

export function TooBigFiles({ className }: { className?: string }) {
  const words = tooBigWords(useSync((s) => s.status));
  const [open, setOpen] = useState(false);
  if (!words) return null;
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
