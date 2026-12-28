/** What the pages show of the app: its window with a sales team on one job, the approval card, a phone, a quotation. */
import type { Lang, Key } from '@/lib/strings';
import { t } from '@/lib/strings';
import type { DeviceState } from '@/lib/devices';
import { faceSrc, type Team, type TeamAgent } from '@/lib/catalogue';
import { Face } from './Face';
import { Icon } from './Icon';
import type { IconName } from './icons';
import { Mark } from './Mark';
import { Words } from './Words';

/** a face that keeps still: a picture of its own (app/faces) */
export const FaceImg = ({ agent, size, eager = false }: { agent: TeamAgent; size: number; eager?: boolean }) =>
  <img className="ff-img" src={faceSrc(agent)} alt="" width={size} height={size} loading={eager ? undefined : 'lazy'} decoding="async" />;

/** who does what on the sales team, in the catalogue's order (test/facts.test.ts holds the order) */
export const roles = (sales: Team) => { const [lead, finder, writer, quoter, keeper] = sales.agents as [TeamAgent, TeamAgent, TeamAgent, TeamAgent, TeamAgent]; return { lead, finder, writer, quoter, keeper }; };

const RAIL: IconName[] = ['chat', 'tasks', 'store', 'dash', 'folder', 'pages', 'routine', 'flow'];
const Rail = ({ few = false }: { few?: boolean }) => <div className="rail" aria-hidden="true"><Mark />{RAIL.slice(0, few ? 5 : 8).map((i) => <i key={i} className={i === 'chat' ? 'on' : undefined}><Icon name={i} size={17} /></i>)}</div>;

export function Who({ lang, agent, line, size = 34, on = false }: { lang: Lang; agent: TeamAgent; line: string; size?: number; on?: boolean }) {
  return <div className={on ? 'who on' : 'who'}><span className={on ? 'dot' : undefined}><FaceImg agent={agent} size={size} eager /></span><span><b>{agent.name[lang]}</b><small>{line}</small></span></div>;
}

export function Quote({ lang }: { lang: Lang }) {
  const row = (label: Key, v: string) => <div><span>{t(lang, label)}</span><span>{v}</span></div>;
  return (
    <div className="card quote nums">
      <p>{t(lang, 'demo.quote.title')}<span>{t(lang, 'demo.quote.example')}</span></p>
      {row('demo.quote.line', '18,000')}{row('demo.quote.vat', '2,700')}{row('demo.quote.total', `20,700 ${t(lang, 'price.currency')}`)}
    </div>
  );
}

export const Say = ({ lang, agent, children }: { lang: Lang; agent: TeamAgent; children: React.ReactNode }) =>
  <div className="say"><FaceImg agent={agent} size={32} eager /><b>{agent.name[lang]}</b><div>{children}</div></div>;

export const Bold = ({ lang, text, agent }: { lang: Lang; text: Key; agent: TeamAgent }) => <Words text={t(lang, text)} parts={{ name: <b>{agent.name[lang]}</b> }} />;

/** the app's window in the first screen. Its buttons work (components/Stage.tsx); `data-step`: when each part shows */
export function AppWindow({ lang, team }: { lang: Lang; team: Team }) {
  const { lead, finder, writer, quoter, keeper } = roles(team);
  const again = <button className="btn sm needs-js" type="button" data-act="ask">{t(lang, 'demo.again')}</button>;
  return (
    <div className="app kit-look" role="group" aria-label={t(lang, 'demo.label')}>
      <Rail />
      <div className="roster">
        <div className="ws">{t(lang, 'demo.workspace')}<Icon name="down" size={16} /></div>
        <Who lang={lang} agent={lead} line={t(lang, 'demo.lead.line')} />
        <Who lang={lang} agent={finder} line={t(lang, 'demo.finder.line')} />
        <Who lang={lang} agent={writer} line={t(lang, 'demo.writer.line')} on />
        <Who lang={lang} agent={quoter} line={t(lang, 'demo.quoter.line')} />
        <Who lang={lang} agent={keeper} line={t(lang, 'demo.keeper.line')} />
      </div>
      <div className="chat">
        <div className="tabs"><b><FaceImg agent={lead} size={18} eager />{team.title[lang]}</b></div>
        <div className="talk">
          <p className="me">{t(lang, 'demo.me')}</p>
          <Say lang={lang} agent={lead}>{t(lang, 'demo.lead.says', { quoter: quoter.name[lang], writer: writer.name[lang] })}</Say>
          <Say lang={lang} agent={quoter}>{t(lang, 'demo.quoter.says')}<Quote lang={lang} /></Say>
          <div aria-live="polite">
            <div data-step="ask"><div className="ask"><p><Icon name="shield" /><span><Bold lang={lang} text="demo.ask" agent={writer} /></span></p><div className="acts"><button className="btn sm main needs-js" type="button" data-act="count">{t(lang, 'demo.allow')}</button><button className="btn sm no needs-js" type="button" data-act="no">{t(lang, 'demo.reject')}</button></div></div></div>
            <div data-step="count"><div className="ask"><p><Face face={writer.face} id="count-face" size={28} state="writing" animate /><span><Bold lang={lang} text="demo.sending" agent={writer} /></span><span className="count nums" data-left aria-hidden="true" /><button className="btn sm needs-js" type="button" data-act="ask"><Icon name="undo" size={16} />{t(lang, 'demo.undo')}</button></p></div></div>
            <div data-step="sent"><div className="ask"><p><Icon name="check" /><span>{t(lang, 'demo.sent', { name: keeper.name[lang] })}</span>{again}</p></div></div>
            <div data-step="no"><div className="ask"><p><Icon name="close" /><span>{t(lang, 'demo.rejected', { name: writer.name[lang] })}</span>{again}</p></div></div>
          </div>
        </div>
      </div>
    </div>
  );
}

/** a small window, for the download page */
export function MiniApp({ lang, team }: { lang: Lang; team: Team }) {
  const { lead, quoter } = roles(team);
  return (
    <div className="app mini kit-look">
      <Rail few />
      <div className="chat">
        <div className="tabs"><b><FaceImg agent={lead} size={18} />{team.title[lang]}</b></div>
        <div className="talk"><p className="me">{t(lang, 'download.mini.me')}</p><Say lang={lang} agent={quoter}>{t(lang, 'download.mini.says')}<Quote lang={lang} /></Say></div>
      </div>
    </div>
  );
}

export function Phone({ lang, team }: { lang: Lang; team: Team }) {
  const { lead, finder, writer, quoter, keeper } = roles(team);
  return (
    <div className="phone kit-look" role="img" aria-label={t(lang, 'devices.phoneLabel', { name: writer.name[lang] })}>
      <div className="scr" aria-hidden="true">
        <div className="bar"><span>{t(lang, 'devices.chats')}</span><Mark /></div>
        <div className="ask"><p><FaceImg agent={writer} size={30} /><span><Bold lang={lang} text="demo.ask" agent={writer} /></span></p><div className="acts"><span className="btn sm main">{t(lang, 'demo.allow')}</span><span className="btn sm no">{t(lang, 'demo.reject')}</span></div></div>
        <Who lang={lang} agent={quoter} line={t(lang, 'demo.quoter.says')} size={38} />
        <Who lang={lang} agent={lead} line={t(lang, 'demo.lead.line')} size={38} />
        <Who lang={lang} agent={finder} line={t(lang, 'demo.finder.line')} size={38} />
        <Who lang={lang} agent={keeper} line={t(lang, 'demo.keeper.line')} size={38} />
        <div className="foot-tabs"><span className="on"><Icon name="chat" size={22} /></span><Icon name="team" size={22} /><Icon name="shield" size={22} /><Icon name="gear" size={22} /></div>
      </div>
    </div>
  );
}

/** whether you can have it today, in words and with a dot: green for yes, dark for subscribers, hollow for later */
export const Has = ({ lang, state }: { lang: Lang; state: DeviceState }) => <span className={`status ${{ 'devices.now': 'done', 'devices.subscribers': '', 'devices.soon': 'free' }[state]}`}>{t(lang, state)}</span>;
