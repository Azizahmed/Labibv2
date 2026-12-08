/**
 * LABIB: Share agent (the agent panel's «مشاركة الوكيل», protocol `agentShare.ts`). The computer the agent is on reads
 * exactly what would go (`bots.share.contents`: name, description, look, instructions, skills in full; what never goes;
 * a skill file left out because it looks like a secret), and the person picks: a link (`bots.share.link`, on a cloud
 * computer only: a share link Settings › Shared pages lists and revokes) or a file (`bots.share.file`, saved where they
 * choose). Their click is the approval. Instructions that hold what looks like a key are refused until taken out.
 */
import { useEffect, useState } from 'react';
import { create } from 'zustand';
import type { AgentShareContents, Bot, SharedPage } from '@appubot/protocol';
import { AgentContentsView, agentShareError } from '@labib/ui/agentShare';
import { shareDate } from '@labib/ui/shares';
import { iso } from '@labib/ui/appWords';
import { AlertTriangle, CircleCheck, Copy, Download, Info, Link } from '../../components/ui/icons';
import { BotAvatar, Button, Dialog, Icon, Spinner } from '../../components/ui';
import { activeComputer, rpc } from '../../lib/gateway';
import { useT } from '../../lib/i18n';
import { useCloudLink } from '../cloud/cloudClient';
import { blobFrom, clientFor, type ComputerKey } from './MoveBotDialog';

export const useShareAgent = create<{ bot: Bot | null }>()(() => ({ bot: null }));
export const openShareAgent = (bot: Bot): void => useShareAgent.setState({ bot });

/** the computer on screen, as the transfer dialogs name it */
export function computerOnScreen(): ComputerKey {
  const team = useCloudLink.getState().team;
  return activeComputer() === 'cloud' ? (team ? `cloud:${team}` : 'cloud') : 'local';
}

/** the browser engine saves bytes where the person chooses (Electron asks where) */
function saveBlob(blob: Blob, name: string): void {
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 60_000);
}

type Done = { kind: 'link'; share: SharedPage } | { kind: 'file'; name: string };

/** dev: `?shareAgent=1` opens the dialog for the first agent once the roster is in (the browser mock) */
if ((import.meta.env.DEV || import.meta.env.VITE_APPUBOT_MOCK === '1') && typeof location !== 'undefined' && new URLSearchParams(location.search).get('shareAgent') === '1') {
  void import('../../lib/store').then(({ useStore }) => {
    const stop = useStore.subscribe((s) => {
      const first = s.bots[0];
      if (!first) return;
      stop();
      // a while after the roster: the mock's cloud computer connects in the meantime (`&on=cloud`)
      setTimeout(() => { const bot = useStore.getState().bots[0] ?? first; if (!useShareAgent.getState().bot) openShareAgent(bot); }, 2500);
    });
  });
}

export function ShareAgentDialog() {
  const t = useT();
  const bot = useShareAgent((s) => s.bot);
  const onCloud = useCloudLink((s) => s.computer === 'cloud');
  const [contents, setContents] = useState<AgentShareContents | null>(null);
  const [busy, setBusy] = useState<'link' | 'file' | null>(null);
  const [done, setDone] = useState<Done | null>(null);
  const [failed, setFailed] = useState('');
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    setContents(null); setBusy(null); setDone(null); setFailed(''); setCopied(false);
    if (!bot) return;
    let live = true;
    rpc('bots.share.contents', { id: bot.id }).then((c) => { if (live) setContents(c); }, (e) => { if (live) setFailed(agentShareError(e, t('labib.agentShare.failed'))); });
    return () => { live = false; };
  }, [bot?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { if (!busy) useShareAgent.setState({ bot: null }); };

  const makeLink = async () => {
    if (!bot) return;
    setFailed(''); setBusy('link');
    try {
      const r = await rpc('bots.share.link', { id: bot.id });
      setDone({ kind: 'link', share: r.share });
    } catch (e) { setFailed(agentShareError(e, t('labib.agentShare.failed'))); }
    setBusy(null);
  };
  const saveFile = async () => {
    if (!bot) return;
    setFailed(''); setBusy('file');
    try {
      const key = computerOnScreen();
      const g = await clientFor(key);
      const { file } = await g.call('bots.share.file', { id: bot.id });
      saveBlob(await blobFrom(g, key, file), file.name);
      setDone({ kind: 'file', name: file.name });
    } catch (e) { setFailed(agentShareError(e, t('labib.agentShare.failed'))); }
    setBusy(null);
  };
  const copy = (url: string) => { void navigator.clipboard.writeText(url).catch(() => undefined); setCopied(true); setTimeout(() => setCopied(false), 1600); };

  const name = bot?.name ?? '';
  const face = bot ? <BotAvatar bot={bot} size={36} still /> : null;
  const problem = failed ? <div className="flex gap-2 text-copy text-danger"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span dir="auto">{failed}</span></div> : null;

  if (done) {
    return (
      <Dialog
        open={!!bot}
        onClose={close}
        size="md"
        title={done.kind === 'link' ? t('labib.agentShare.linkTitle', { name: iso(name) }) : t('labib.agentShare.fileTitle', { name: iso(name) })}
        footer={<Button size="sm" variant="primary" onClick={close}>{t('labib.agentShare.done')}</Button>}
      >
        <div className="flex flex-col gap-3 text-copy">
          {done.kind === 'link' ? (
            <>
              <div className="flex items-center gap-2">
                <input readOnly value={done.share.url} dir="ltr" onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 rounded-control border border-fg/15 bg-fg/[.03] px-2.5 py-1.5 font-mono text-[12px] text-fg outline-none" aria-label={t('labib.agentShare.linkTitle', { name: iso(name) })} data-agent-link="" />
                <Button size="sm" variant="outline" icon={Copy} onClick={() => copy(done.share.url)}>{copied ? t('labib.agentShare.copied') : t('labib.agentShare.copy')}</Button>
              </div>
              <p className="text-muted">{t('labib.agentShare.linkBody', { date: iso(shareDate(done.share.expiresAt)) })}</p>
            </>
          ) : (
            <div className="flex gap-2 text-fg"><Icon icon={CircleCheck} size={16} className="mt-0.5 shrink-0 text-success" /><span>{t('labib.agentShare.fileBody', { file: iso(done.name) })}</span></div>
          )}
          <p className="text-note text-muted">{t('labib.agentShare.snapshot')}</p>
        </div>
      </Dialog>
    );
  }

  const blocked = contents?.blocked === 'instructions_secret';
  return (
    <Dialog
      open={!!bot}
      onClose={close}
      size="lg"
      title={t('labib.agentShare.title', { name: iso(name) })}
      description={t('labib.agentShare.desc')}
      footer={(
        <>
          <Button size="sm" variant={onCloud ? 'ghost' : 'primary'} icon={Download} disabled={!contents || blocked || !!busy} loading={busy === 'file'} onClick={() => void saveFile()}>{t('labib.agentShare.saveFile')}</Button>
          {onCloud ? <Button size="sm" variant="primary" icon={Link} disabled={!contents || blocked || !!busy} loading={busy === 'link'} onClick={() => void makeLink()}>{t('labib.agentShare.makeLink')}</Button> : null}
        </>
      )}
    >
      {contents ? (
        <AgentContentsView
          preview={contents}
          contents={contents}
          face={face}
          top={(
            <div className="flex flex-col gap-2">
              {blocked ? <div className="flex gap-2 text-danger"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span>{t('labib.agentShare.blocked')}</span></div> : null}
              <div className="flex gap-2 text-note text-muted"><Icon icon={Info} size={14} className="mt-0.5 shrink-0" /><span>{t('labib.agentShare.snapshot')}</span></div>
              {onCloud ? null : <div className="flex gap-2 text-note text-muted"><Icon icon={Info} size={14} className="mt-0.5 shrink-0" /><span>{t('labib.agentShare.noLink')}</span></div>}
            </div>
          )}
        />
      ) : failed ? null : <div className="flex items-center gap-2 text-copy text-muted"><Spinner size={14} />{t('labib.agentShare.loading')}</div>}
      {busy ? <div className="mt-3 flex items-center gap-2 text-copy text-muted"><Spinner size={14} />{t(busy === 'link' ? 'labib.agentShare.making' : 'labib.agentShare.packing')}</div> : null}
      {problem ? <div className="mt-3">{problem}</div> : null}
    </Dialog>
  );
}
