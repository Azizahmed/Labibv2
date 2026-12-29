/**
 * A team at home: a Najdi front, its stepped crest and plaster line, and a room for each agent. On the front page it is the
 * Founding team's, and leads to that team's page (`page`); there, each room leads to its agent further down.
 */
import { Repeat } from './Crest';
import { Door } from './Door';
import { FaceImg } from './Demo';
import type { Member, Team } from '@/lib/catalogue';
import { t, type Key, type Lang } from '@/lib/strings';

type Props = { lang: Lang } & ({ team: Team; page: string } | { team: Team & { members: Member[] }; page?: undefined });

export function House({ lang, team, page }: Props) {
  const does = (i: number) => (page !== undefined ? t(lang, `work.founding.${i}` as Key) : (team as { members: Member[] }).members[i]!.job[lang]);
  return (
    <figure className="house" aria-labelledby={page ? 'house-name' : undefined} aria-label={page ? undefined : team.title[lang]}>
      <Repeat id="crest" w={48} h={36} d="M0 36V30H6V24H12V12H18V0H30V12H36V24H42V30H48V36z" />
      <div className="wall">
        {page ? <figcaption><b id="house-name"><a href={page}>{team.title[lang]}</a></b><span>{t(lang, 'work.founding')}</span></figcaption> : null}
        <Repeat id="vents" w={36} h={16} d="M18 0L30 16H6z" />
        <ul style={{ '--rooms': team.agents.length } as React.CSSProperties}>
          {team.agents.map((a, i) => (
            <li key={a.id}>
              <a href={`${page ?? ''}#agent-${i + 1}`}>
                <Door id={`room-${i}`} open={74}><FaceImg agent={a} size={72} /></Door>
                <b>{a.name[lang]}</b><small>{does(i)}</small>
              </a>
            </li>
          ))}
        </ul>
        {page ? <p className="enter"><a className="btn" href={page}>{t(lang, 'team.see')}</a></p> : null}
      </div>
      <div className="ground" />
    </figure>
  );
}
