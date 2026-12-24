'use client';
/** Two computers, and a button that closes the one on your desk: the cloud one stays awake. */
import { useState } from 'react';
import { Mark } from './Mark';
import { t, type Lang } from '@/lib/strings';

export function Lid({ lang }: { lang: Lang }) {
  const [off, setOff] = useState(false);
  return (
    <>
      <div className="beds">
        <div className="bed"><Mark kind="computer" eyes={off ? 'closed' : 'open'} /><h3>{t(lang, 'cloud.own')}</h3><p aria-live="polite">{t(lang, off ? 'cloud.own.off' : 'cloud.own.on')}</p></div>
        <div className="bed"><Mark kind="cloud" /><h3>{t(lang, 'cloud.theirs')}</h3><p>{t(lang, 'cloud.theirs.line')}</p></div>
      </div>
      <p className="lid-switch needs-js"><button className="btn" type="button" onClick={() => setOff(!off)}>{t(lang, off ? 'cloud.open' : 'cloud.close')}</button></p>
    </>
  );
}
