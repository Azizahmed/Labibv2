// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
// Settings › Billing's photos and voice minutes: what this account has left, and a payment page for more (@labib/ui/extras)
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import type { CloudExtra, CloudExtras } from '@appubot/protocol';
import { ExtrasRows, extrasShown, type ExtrasKit } from '@labib/ui/extras';
import { AudioLines, ImageIcon } from '../../components/ui/icons';
import { Button, Icon, SettingsCard } from '../../components/ui';
import { buyExtra, loadExtras } from './cloudAccount';
import { Meter, RowIcon } from './PlanParts';

const KIT: ExtrasKit = { Button, Meter };
const ICONS = {
  photos: <RowIcon><Icon icon={ImageIcon} size={16} /></RowIcon>,
  voice: <RowIcon><Icon icon={AudioLines} size={16} /></RowIcon>,
};

/** after a payment page opened, how often and how long to look for what was bought there */
const LOOK_MS = 10_000;
const LOOKS = 60;
const boughtOf = (e: CloudExtras | null): string => `${e?.photos?.bought.photos ?? 0}/${e?.voice?.bought.seconds ?? 0}`;

/** null while the first answer is on its way; read again each time the window comes to the front, and while a payment page is open */
export function useExtras(): { extras: CloudExtras | null; lost: boolean; buying: CloudExtra | null; opened: boolean; load: () => Promise<void>; buy: (extra: CloudExtra) => Promise<void> } {
  const [extras, setExtras] = useState<CloudExtras | null>(null);
  const [lost, setLost] = useState(false);
  const [buying, setBuying] = useState<CloudExtra | null>(null);
  const [opened, setOpened] = useState(false);
  const live = useRef(true);
  const load = useCallback(async () => {
    const r = await loadExtras();
    if (!live.current) return;
    if (r) setExtras(r);
    setLost(!r);
  }, []);
  useEffect(() => {
    live.current = true;
    void load();
    const onFocus = (): void => { void load(); };
    window.addEventListener('focus', onFocus);
    return () => { live.current = false; window.removeEventListener('focus', onFocus); };
  }, [load]);
  // what was bought is here: the line about the payment page goes
  const had = useRef<string | null>(null);
  useEffect(() => { if (opened && had.current !== null && boughtOf(extras) !== had.current) setOpened(false); }, [extras, opened]);
  useEffect(() => {
    if (!opened) return;
    let looks = 0;
    const timer = setInterval(() => { if (++looks > LOOKS) clearInterval(timer); else if (!document.hidden) void load(); }, LOOK_MS);
    return () => clearInterval(timer);
  }, [opened, load]);
  const buy = async (extra: CloudExtra): Promise<void> => {
    setBuying(extra);
    had.current = boughtOf(extras);
    const ok = await buyExtra(extra);
    if (!live.current) return;
    setBuying(null);
    if (ok) setOpened(true);
  };
  return { extras, lost, buying, opened, load, buy };
}

/** `section` draws the group around it; nothing at all where the server offers neither */
export function ExtrasCard({ section }: { section: (card: ReactNode) => ReactNode }) {
  const { extras, lost, buying, opened, load, buy } = useExtras();
  if (!extras && !lost) return null;
  if (extras && !extrasShown(extras).length) return null;
  if (!extras) {
    return section(
      <SettingsCard>
        <div className="flex flex-wrap items-center gap-3 px-4 py-3">
          <p role="alert" className="min-w-0 flex-1 text-copy text-muted">{t('labib.extras.loadFailed')}</p>
          <Button size="sm" variant="outline" onClick={() => void load()}>{t('labib.extras.again')}</Button>
        </div>
      </SettingsCard>,
    );
  }
  return section(
    <>
      <SettingsCard><ExtrasRows kit={KIT} extras={extras} buying={buying} icons={ICONS} onBuy={(x) => void buy(x)} /></SettingsCard>
      <p aria-live="polite" className="-mt-1 text-note leading-5 text-muted empty:hidden">{opened ? t('labib.extras.opened') : null}</p>
    </>,
  );
}
