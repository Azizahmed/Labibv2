/**
 * LABIB: what the window does by itself about the home (docs/HOME-DESIGN.md, "The window"); it draws nothing:
 * - goes over to the cloud computer when the home gets there, and back when it comes back, the open chat staying open;
 * - goes back to the cloud computer by itself after the daily copy was opened because it couldn't be reached;
 * - says once, on a card, that a move ended (kept over a restart until read).
 * Mounted once, whatever computer is on screen.
 */
import { useEffect, useRef } from 'react';
import { machineParams, t } from '../../lib/i18n';
import { dismissToast, pushToast, ui, useStore } from '../../lib/store';
import { useCloud } from './cloudAccount';
import { cloudClientReady, switchComputer, useCloudLink } from './cloudClient';
import { useHomeInCloud } from './home';
import { homeFollow, homeMemo, needsSignIn, seenHome, tooBigLeft, type HomeMemo, type HomeSeen } from './homeView';
import { useSync } from './syncStore';

const ID = 'home-moved';
const MEMO_KEY = 'labib.home';
/** how often the cloud computer is tried again while the copy is read */
const RETURN_EVERY_MS = 10_000;

function readMemo(): HomeMemo | null {
  try { return JSON.parse(localStorage.getItem(MEMO_KEY) ?? 'null') as HomeMemo | null; } catch { return null; }
}
function writeMemo(m: HomeMemo | null): void {
  try { if (m) localStorage.setItem(MEMO_KEY, JSON.stringify(m)); } catch { /* no storage: the card is this run's */ }
}

export function HomeNotices() {
  const status = useSync((s) => s.status);
  const view = useCloud((s) => s.view);
  const computer = useCloudLink((s) => s.computer);
  const team = useCloudLink((s) => s.team);
  const ready = useCloudLink((s) => s.ready);
  const switching = useCloudLink((s) => s.switching);
  const placing = useCloudLink((s) => s.placing);
  const homeCloud = useHomeInCloud();

  // the window follows the home
  const seen = useRef<HomeSeen | null>(null);
  useEffect(() => {
    if (!status || switching || placing) return;
    const now = seenHome(status, view);
    const to = homeFollow(seen.current, now, { computer, ...(team ? { team } : {}) });
    seen.current = now;
    if (to) void switchComputer(to, undefined, { keep: true });
  }, [status, view, switching, placing, computer, team]);

  // reading the copy: back to the cloud as soon as it answers
  const reading = homeCloud && computer === 'local' && !placing;
  const paired = !!view?.paired;
  useEffect(() => {
    if (!reading) return;
    let over = false;
    let timer: ReturnType<typeof setTimeout>;
    const back = () => void switchComputer('cloud', undefined, { keep: 'place' });
    const attempt = async (): Promise<void> => {
      // never paired: trying would try to pair, and say each time that it couldn't
      if (paired && !document.hidden) {
        try { await cloudClientReady(); if (!over) back(); } catch { /* still out of reach */ }
      }
      if (!over) timer = setTimeout(() => void attempt(), RETURN_EVERY_MS);
    };
    timer = setTimeout(() => void attempt(), RETURN_EVERY_MS);
    const online = () => { if (!paired) back(); };
    window.addEventListener('online', online);
    return () => { over = true; clearTimeout(timer); window.removeEventListener('online', online); };
  }, [reading, paired]);

  // a move that ended, once
  const memo = useRef<HomeMemo | null>(readMemo());
  useEffect(() => {
    if (!status) return;
    memo.current = homeMemo(memo.current, status);
    writeMemo(memo.current);
  }, [status]);

  const card = status?.move ? undefined : memo.current?.card;
  // going up, its sign-ins are the cloud computer's: said once that computer has said what it has
  const there = card === 'cloud' ? computer === 'cloud' && !team && ready : card === 'computer' ? computer === 'local' : false;
  const signIn = useStore((s) => card === 'cloud' && needsSignIn(s.bots, s.providers));
  // files too big to come: the cloud computer has them until it is deleted
  const left = card === 'computer' ? tooBigLeft(status, !!view?.computer?.copy) : '';
  useEffect(() => {
    if (!card || !there) return;
    const mac = machineParams();
    const read = () => {
      dismissToast(ID);
      if (!memo.current) return;
      const { card: _read, ...rest } = memo.current;
      memo.current = rest;
      writeMemo(memo.current);
    };
    pushToast({
      id: ID, source: ID, level: 'info', sticky: true, onClose: read,
      title: card === 'cloud' ? t('labib.app.home.movedUpTitle') : t('labib.app.home.movedBackTitle', mac),
      body: card === 'computer' ? [t('labib.app.home.movedBack'), left].filter(Boolean).join(' ') : t(signIn ? 'labib.app.home.movedUpSignIn' : 'labib.app.home.movedUp', mac),
      actions: [
        ...(signIn ? [{ label: t('labib.app.home.signIn'), primary: true, onClick: () => { read(); ui.openSettings('providers'); } }] : []),
        ...(left ? [{ label: t('labib.app.home.bigBilling'), primary: true, onClick: () => { read(); ui.openSettings('billing'); } }] : []),
        { label: t('labib.acct.oneNotice.ok'), primary: !signIn && !left, onClick: read },
      ],
    });
  }, [card, there, signIn, left]);
  return null;
}
