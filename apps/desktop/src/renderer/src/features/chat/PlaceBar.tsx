// LABIB: a message that waits for a free place on the cloud computer (`Thread.place`): as many agents work there as the
// plan allows at once. Under the message, that it waits, with Edit and Cancel (`WaitsForPlace`); docked on the composer,
// why it waits and where to find a larger plan (`PlaceBar`). The words are @labib/outward `placeWords`, as on the phone.
import { useState } from 'react';
import { motion } from 'motion/react';
import type { Message, ThreadPlace } from '@appubot/protocol';
import { placeWords } from '@labib/outward';
import { MOST_AGENTS_AT_ONCE } from '@labib/ui/accountPages';
import { Clock } from '../../components/ui/icons';
import { Button, Icon, cn } from '../../components/ui';
import { useLocale, useT } from '../../lib/i18n';
import { ui } from '../../lib/store';
import { BILLING_PLANS_TITLE, settingAnchorId } from '../settings/nav';
import { SENT_SIDE_LINE } from './chatSides';
import { editWaiting, editable, unsendWaiting } from './queued';

/** The place words in the interface's language. */
export const usePlaceWords = () => placeWords(useLocale() === 'ar' ? 'ar' : 'en');

/** Under a message in the line. It can be changed or taken back until its agent starts. */
export function WaitsForPlace({ msg }: { msg: Message }) {
  const w = usePlaceWords();
  const t = useT();
  const [busy, setBusy] = useState(false);
  const act = (fn: () => Promise<unknown>) => { if (busy) return; setBusy(true); void fn().finally(() => setBusy(false)); };
  return (
    <div className={cn('flex min-h-6 items-center justify-end gap-2 pe-0.5 text-[11px] text-muted', SENT_SIDE_LINE)} role="status">
      <span className="inline-flex items-center gap-1"><Icon icon={Clock} size={11} />{w.short}</span>
      {editable(msg) ? <button type="button" disabled={busy} className="text-muted underline-offset-2 hover:underline" onClick={() => act(() => editWaiting(msg))}>{t('chat.send.edit')}</button> : null}
      <button type="button" disabled={busy} className="font-medium text-fg-2 underline-offset-2 hover:underline" onClick={() => act(() => unsendWaiting(msg))}>{w.cancel}</button>
    </div>
  );
}

/** Over the composer: why it waits, and larger plans (none on the largest one). */
export function PlaceBar({ place }: { place: ThreadPlace }) {
  const w = usePlaceWords();
  return (
    <motion.section
      role="status"
      aria-label={w.title}
      initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 4 }}
      transition={{ duration: 0.16, ease: 'easeOut' }}
      className="chat-approval squircle mb-1 flex w-full flex-wrap items-center gap-x-3 gap-y-2 rounded-t-card rounded-b-md border border-b-transparent border-[color:var(--ab-surface-border)] bg-[var(--ab-composer)] px-4 py-3"
    >
      <div className="min-w-0 flex-1 basis-64">
        <p className="flex min-w-0 items-center gap-2 text-ui font-medium text-fg"><Icon icon={Clock} size={14} className="shrink-0 text-muted" />{w.title}</p>
        <p className="mt-1 ps-[22px] text-note leading-snug text-muted">{w.body({ atOnce: place.atOnce, ahead: place.ahead })}</p>
      </div>
      {place.atOnce < MOST_AGENTS_AT_ONCE ? (
        <Button size="sm" variant="secondary" className="shrink-0" onClick={() => ui.openSettings('billing', settingAnchorId(BILLING_PLANS_TITLE))}>{w.upgrade}</Button>
      ) : null}
    </motion.section>
  );
}
