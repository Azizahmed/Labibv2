/**
 * LABIB: an agent whose person is no longer on the team, in place of its chat (only an admin sees one): what it is, and
 * the two things an admin may do with it, give it to someone or delete it. Whoever gets it reads its chats, and the words say so.
 */
import { useState } from 'react';
import type { Bot } from '@appubot/protocol';
import { BotAvatar, Button, Select } from '../../components/ui';
import { deleteBot, updateBot } from '../../lib/actions';
import { useT } from '../../lib/i18n';
import type { TeamPeople } from './teamAgents';

export function LeftAgent({ bot, team }: { bot: Bot; team: TeamPeople }) {
  const t = useT();
  const [to, setTo] = useState(team.me);
  return (
    <div className="flex h-full min-w-0 flex-1 flex-col">
      <div className="drag h-16 shrink-0" />
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-6 pb-20 text-center">
        <BotAvatar bot={bot} size={64} still />
        <div className="flex max-w-[440px] flex-col gap-1.5">
          <h2 className="text-title font-semibold text-fg">{t('labib.teamAgent.left', { name: bot.name })}</h2>
          <p className="text-copy leading-relaxed text-muted">{t('labib.teamAgent.leftBody')}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-2">
          <Select fit value={to} onChange={(e) => setTo(e.target.value)} aria-label={t('labib.teamAgent.giveTo')}>
            {team.here.map((p) => <option key={p.id} value={p.id}>{p.id === team.me ? t('labib.teamAgent.me') : p.email}</option>)}
          </Select>
          <Button variant="primary" onClick={() => void updateBot(bot, { memberId: to }, { errorTitle: t('labib.app.bot.saveFailed') })}>{t('labib.teamAgent.give')}</Button>
          <Button variant="ghost" onClick={() => deleteBot(bot, { body: t('sidebar.deleteBot.body'), confirmLabel: t('common.delete') })}>{t('labib.teamAgent.delete')}</Button>
        </div>
      </div>
    </div>
  );
}
