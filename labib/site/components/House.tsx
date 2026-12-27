/** The Founding team at home: a Najdi front, its stepped crest and plaster line, and a room for each agent. */
import { Door } from './Door';
import { FaceImg } from './Demo';
import type { Team } from '@/lib/catalogue';
import { t, type Key, type Lang } from '@/lib/strings';

/** the crest along the roof, and the small openings under it, as one repeating picture */
const Repeat = ({ id, w, h, d }: { id: string; w: number; h: number; d: string }) => (
  <svg className={id} width="100%" height={h} aria-hidden="true" focusable="false"><defs><pattern id={`house-${id.replace(' ', '-')}`} width={w} height={h} patternUnits="userSpaceOnUse"><path d={d} fill="currentColor" /></pattern></defs><rect width="100%" height={h} fill={`url(#house-${id.replace(' ', '-')})`} /></svg>
);

export const Crest = ({ id }: { id: string }) => <Repeat id={`crest ${id}`} w={32} h={24} d="M0 24V20H4V16H8V8H12V0H20V8H24V16H28V20H32V24z" />;

export function House({ lang, team }: { lang: Lang; team: Team }) {
  return (
    <figure className="house" aria-labelledby="house-name">
      <Repeat id="crest" w={48} h={36} d="M0 36V30H6V24H12V12H18V0H30V12H36V24H42V30H48V36z" />
      <div className="wall">
        <figcaption><b id="house-name">{team.title[lang]}</b><span>{t(lang, 'work.founding')}</span></figcaption>
        <Repeat id="vents" w={36} h={16} d="M18 0L30 16H6z" />
        <ul>
          {team.agents.map((a, i) => (
            <li key={a.id}>
              <Door id={`room-${i}`} open={74}><FaceImg agent={a} size={72} /></Door>
              <b>{a.name[lang]}</b><small>{t(lang, `work.founding.${i}` as Key)}</small>
            </li>
          ))}
        </ul>
      </div>
      <div className="ground" />
    </figure>
  );
}
