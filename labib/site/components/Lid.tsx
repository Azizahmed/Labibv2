'use client';
/** The visitor's computer beside the cloud one, and a button that closes the first: night falls on both, and the cloud one stays awake. */
import { useState } from 'react';
import { STRIP } from '@/lib/sadu';
import { t, type Lang } from '@/lib/strings';
import { Mark } from './Mark';
import { Sadu } from './Sadu';

export function Lid({ lang, own, theirs }: { lang: Lang; own: React.ReactNode; theirs: React.ReactNode }) {
  const [off, setOff] = useState(false);
  return (
    <div className="beds" data-night={off || undefined}>
      <div className="bed">
        <div className="look"><i /><Mark kind="computer" eyes={off ? 'closed' : 'open'} /><button className="btn sm needs-js" type="button" onClick={() => setOff(!off)}>{t(lang, off ? 'cloud.open' : 'cloud.close')}</button><Sadu grid={STRIP} cell={3} id="bed-own" /></div>
        <h3>{t(lang, 'pricing.free')}</h3><p className="tells" aria-live="polite">{t(lang, off ? 'cloud.own.off' : 'cloud.own.on')}</p>
        {own}
      </div>
      <div className="bed paid">
        <div className="look"><i /><Mark kind="cloud" /><Sadu grid={STRIP} cell={3} id="bed-cloud" /></div>
        <h3>{t(lang, 'pricing.paid')}</h3><p className="tells">{t(lang, 'cloud.theirs.line')}</p>
        {theirs}
      </div>
    </div>
  );
}
