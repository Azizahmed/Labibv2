/**
 * LABIB: Add a shared agent (Marketplace › Agents, and a `labib://agent/add?link=…` link from a shared agent's page).
 * The computer on screen reads the link (it fetches only `https://<id>.c.labib.bot/p/<key>`) or the file the person
 * picks (uploaded to it first) into a preview kept there (`bots.share.open`); the dialog shows it in full, instructions
 * and every skill file, because they become orders to the person's own agent; Add (`bots.share.add`) makes the agent
 * from that same copy, on Auto, on this computer's own agent and login. A taken name gets "(copy)".
 */
import { useEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import type { AgentSharePreview, Bot } from '@appubot/protocol';
import { AGENT_SHARE } from '@appubot/protocol';
import { avatarForBot } from '@labib/avatar/core';
import { AgentContentsView, agentShareError, arrivesText } from '@labib/ui/agentShare';
import { iso } from '@labib/ui/appWords';
import { AlertTriangle, ArrowRight, CircleCheck, Info, ShieldCheck, Upload } from '../../components/ui/icons';
import { BotAvatar, Button, Dialog, Icon, Input, Spinner } from '../../components/ui';
import { useT } from '../../lib/i18n';
import { ui } from '../../lib/store';
import { clientFor, uploadTo } from './MoveBotDialog';
import { computerOnScreen } from './ShareAgentDialog';

export const useAddSharedAgent = create<{ open: boolean; link: string; file?: File; seq: number }>()(() => ({ open: false, link: '', seq: 0 }));
/** opens the dialog; with a link (a `labib://agent/add` link), it is read at once */
export const openAddSharedAgent = (link = ''): void => useAddSharedAgent.setState((s) => ({ open: true, link, file: undefined, seq: s.seq + 1 }));
/** opens the dialog on an agent's file (New agent's "Import a file", or one dropped there), read at once */
export const openSharedAgentFile = (file: File): void => useAddSharedAgent.setState((s) => ({ open: true, link: '', file, seq: s.seq + 1 }));

/** dev: `?addAgent=1` opens the dialog on a preview link (the browser mock) */
if ((import.meta.env.DEV || import.meta.env.VITE_APPUBOT_MOCK === '1') && typeof location !== 'undefined' && new URLSearchParams(location.search).get('addAgent') === '1') {
  setTimeout(() => openAddSharedAgent(`https://c7k2m9q4x1za.c.labib.bot/p/${'Lg4Kd7Pq2Ws9Xe1Rt6Yu3Io8Pa5Sd0Fg_Hj-KlZxCvB'}`), 1200);
}

type Opened = { fileId: string; preview: AgentSharePreview; from?: string; fileName?: string };

/** a stand-in bot for the face of an agent not added yet */
const faceOf = (p: AgentSharePreview): Bot => ({ id: `preview_${p.name}`, name: p.name, avatarStyle: avatarForBot({ id: p.name, name: p.name, avatarStyle: p.avatarStyle }) } as unknown as Bot);

export function AddSharedAgentDialog() {
  const t = useT();
  const { open, link: given, file: givenFile, seq } = useAddSharedAgent();
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState<'reading' | 'adding' | null>(null);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [added, setAdded] = useState<Bot | null>(null);
  const [failed, setFailed] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);

  const read = async (how: { url: string } | { file: File }) => {
    setFailed(''); setBusy('reading'); setOpened(null);
    try {
      const key = computerOnScreen();
      const g = await clientFor(key);
      if ('url' in how) {
        const r = await g.call('bots.share.open', { url: how.url.trim() }, { timeoutMs: 90_000 });
        setOpened(r);
      } else {
        if (how.file.size > AGENT_SHARE.packageBytesMax) throw { code: 'agent_share_too_large' };
        const up = await uploadTo(g, how.file, how.file.name);
        const r = await g.call('bots.share.open', { fileId: up.id });
        setOpened({ ...r, fileName: how.file.name });
      }
    } catch (e) { setFailed(agentShareError(e, t('labib.agentShare.add.failed'))); }
    setBusy(null);
  };
  useEffect(() => {
    if (!open) return;
    setLink(given); setBusy(null); setOpened(null); setAdded(null); setFailed('');
    if (givenFile) void read({ file: givenFile });
    else if (given) void read({ url: given });
  }, [seq]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { if (!busy) useAddSharedAgent.setState({ open: false }); };
  const add = async () => {
    if (!opened) return;
    setFailed(''); setBusy('adding');
    try {
      const g = await clientFor(computerOnScreen());
      const r = await g.call('bots.share.add', { fileId: opened.fileId, nameIfTaken: t('labib.agentShare.add.nameIfTaken', { name: opened.preview.name }) });
      setAdded(r.bot);
    } catch (e) { setFailed(agentShareError(e, t('labib.agentShare.add.failed'))); }
    setBusy(null);
  };
  const problem = failed ? <div className="flex gap-2 text-copy text-danger"><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0" /><span dir="auto">{failed}</span></div> : null;

  if (added) {
    return (
      <Dialog
        open={open} onClose={close} size="md" title={t('labib.agentShare.add.doneTitle', { name: iso(added.name) })}
        footer={(
          <>
            <Button size="sm" variant="ghost" onClick={close}>{t('labib.agentShare.done')}</Button>
            <Button size="sm" variant="primary" onClick={() => { close(); ui.selectBot(added.id); }}>{t('labib.agentShare.add.open', { name: iso(added.name) })}<Icon icon={ArrowRight} size={14} className="rtl:-scale-x-100" /></Button>
          </>
        )}
      >
        <div className="flex items-center gap-3 text-copy">
          <BotAvatar bot={added} size={36} still />
          <span className="flex items-center gap-2 text-fg"><Icon icon={CircleCheck} size={16} className="shrink-0 text-success" />{t('labib.agentShare.add.done', { name: iso(added.name) })}</span>
        </div>
      </Dialog>
    );
  }

  if (opened) {
    const p = opened.preview;
    return (
      <Dialog
        open={open} onClose={close} size="lg" title={t('labib.agentShare.add.title')}
        footer={(
          <>
            <Button size="sm" variant="ghost" disabled={!!busy} onClick={() => { setOpened(null); setFailed(''); }}>{t('labib.agentShare.add.another')}</Button>
            <Button size="sm" variant="primary" disabled={!!busy} loading={busy === 'adding'} onClick={() => void add()}>{t('labib.agentShare.add.add')}</Button>
          </>
        )}
      >
        <AgentContentsView
          preview={p}
          face={<BotAvatar bot={faceOf(p)} size={36} still />}
          top={(
            <div className="flex flex-col gap-2 text-note">
              <span className="text-muted" dir="auto">{opened.from ? t('labib.agentShare.add.from', { host: iso(opened.from) }) : t('labib.agentShare.add.fromFile', { file: iso(opened.fileName ?? '') })}</span>
              <div className="flex gap-2 rounded-lg border border-warning/30 bg-warning/[.06] p-2.5 text-fg" data-agent-warn=""><Icon icon={AlertTriangle} size={14} className="mt-0.5 shrink-0 text-warning" /><span>{t('labib.agentShare.add.warn')}</span></div>
              <div className="flex gap-2 text-muted"><Icon icon={ShieldCheck} size={14} className="mt-0.5 shrink-0" /><span>{arrivesText()}</span></div>
            </div>
          )}
        />
        {busy === 'adding' ? <div className="mt-3 flex items-center gap-2 text-copy text-muted"><Spinner size={14} />{t('labib.agentShare.add.adding')}</div> : null}
        {problem ? <div className="mt-3">{problem}</div> : null}
      </Dialog>
    );
  }

  return (
    <Dialog
      open={open} onClose={close} size="md" title={t('labib.agentShare.add.title')} description={t('labib.agentShare.add.desc')}
      footer={(
        <>
          <input
            ref={fileInput} type="file" hidden accept={`${AGENT_SHARE.ext},.zip`}
            onChange={(e) => { const f = e.currentTarget.files?.[0]; e.currentTarget.value = ''; if (f) void read({ file: f }); }}
          />
          <Button size="sm" variant="ghost" icon={Upload} disabled={!!busy} onClick={() => fileInput.current?.click()}>{t('labib.agentShare.add.pickFile')}</Button>
          <Button size="sm" variant="primary" disabled={!!busy || !link.trim()} loading={busy === 'reading'} onClick={() => void read({ url: link })}>{t('labib.agentShare.add.show')}</Button>
        </>
      )}
    >
      <form className="flex flex-col gap-3 text-copy" onSubmit={(e) => { e.preventDefault(); if (link.trim() && !busy) void read({ url: link }); }}>
        <label className="flex flex-col gap-1">
          <span className="text-note font-medium text-muted">{t('labib.agentShare.add.link')}</span>
          <Input value={link} dir="ltr" placeholder="https://….c.labib.bot/p/…" onChange={(e) => setLink(e.target.value)} disabled={!!busy} autoFocus />
        </label>
        <div className="flex gap-2 text-note text-muted"><Icon icon={Info} size={14} className="mt-0.5 shrink-0" /><span>{t('labib.agentShare.add.warn')}</span></div>
        {busy === 'reading' ? <div className="flex items-center gap-2 text-muted"><Spinner size={14} />{t('labib.agentShare.add.reading')}</div> : null}
        {problem}
      </form>
    </Dialog>
  );
}
