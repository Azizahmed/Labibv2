/** The Founding team at home: a Najdi front, its stepped crest and plaster line, and a room for each agent. */
import { Repeat } from './Crest';
import { Door } from './Door';
import { FaceImg } from './Demo';
import type { Team } from '@/lib/catalogue';
import { t, type Key, type Lang } from '@/lib/strings';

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
