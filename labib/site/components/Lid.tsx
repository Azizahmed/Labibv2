'use client';
/** The visitor's computer beside the cloud one, and a button that closes the first: the cloud one stays awake. */
import { useState } from 'react';
import { Mark } from './Mark';
import { t, type Lang } from '@/lib/strings';

export function Lid({ lang, own, theirs }: { lang: Lang; own: React.ReactNode; theirs: React.ReactNode }) {
  const [off, setOff] = useState(false);
  return (
    <div className="beds">
      <div className="bed">
        <div className="look"><Mark kind="computer" eyes={off ? 'closed' : 'open'} /><button className="btn sm needs-js" type="button" onClick={() => setOff(!off)}>{t(lang, off ? 'cloud.open' : 'cloud.close')}</button></div>
        <h3>{t(lang, 'pricing.free')}</h3><p className="state" aria-live="polite">{t(lang, off ? 'cloud.own.off' : 'cloud.own.on')}</p>
        {own}
      </div>
      <div className="bed paid">
        <div className="look"><Mark kind="cloud" /></div>
        <h3>{t(lang, 'pricing.paid')}</h3><p className="state">{t(lang, 'cloud.theirs.line')}</p>
        {theirs}
      </div>
    </div>
  );
}
