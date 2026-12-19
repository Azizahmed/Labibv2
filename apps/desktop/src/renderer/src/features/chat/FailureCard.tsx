// A turn that failed, as a card with what fixes it (2026-11-17, the owner's "for model errors and other stuff make
// cards instead of a red error, with the ability to fix, like a model pick"; rules and words in chat-core
// `turnFailure.ts`): what went wrong in plain words, then the fixes for it right there: the chat's own model picker,
// Try again (the same message once more), Sign in / Install (Settings › Agents), New thread. The agent's own words
// sit under them, small, to read or copy. Only the chat's latest message offers the fixes: a failure further up is
// LABIB: #9 (Jadawel 1171): the sign-in card, in both languages
// history, and gets the words alone. A turn that stopped on a missing sign-in (the agent isn't signed in on that
// computer: a moved bot's first message on a new cloud computer) says "Sign in to <agent> on <computer> to continue"
// instead, in the interface's language, with the Sign in button that opens Settings › Agents (its own sign-in flows).
import { useState } from 'react';
import type { Message } from '@appubot/protocol';
// LABIB: #9 (Jadawel 1171): the sign-in card, in both languages
import { agentDisplayName, signInNeeded, turnFailure, type FailureFix } from '@appubot/chat-core';
import { AlertTriangle, LogIn, RefreshCw, SquarePen } from '../../components/ui/icons';
import { Button, Icon } from '../../components/ui';
import { sendMessage, startThread } from '../../lib/actions';
// LABIB: #9 (Jadawel 1171): the sign-in card, in both languages
import { machineParams, useT } from '../../lib/i18n';
import { ui, useStore } from '../../lib/store';
import { ThreadModelPicker } from './ComposerBar';
// LABIB: #9 (Jadawel 1171): the sign-in card, in both languages
import { useCloudLink } from '../cloud/cloudClient';
import { useScreenTitle } from '../cloud/DesktopView';
// LABIB: the card's own words in the interface's language, and the core's refusals under it (release check 6cb8435)
import { failureWords } from '@labib/ui/appWords';
import { resendOf } from './resend';

export function FailureCard({ msg, botName }: { msg: Message; botName: string }) {
  const thread = useStore((s) => s.threads.find((t) => t.id === msg.threadId));
  const providers = useStore((s) => s.providers);
  const provider = providers.find((p) => p.id === thread?.providerId);
  // the message this turn answered (the user's last one before it, with whatever it carried), and whether this is the
  // chat's latest message
  const asked = useStore((s) => {
    const c = s.convo[msg.threadId];
    const at = c ? c.ids.indexOf(msg.id) : -1;
    if (!c || at < 0) return undefined;
    for (let i = at - 1; i >= 0; i--) {
      const m = c.byId[c.ids[i]!];
      if (!m) continue;
      return m.role === 'user' && resendOf(m) ? m : undefined;
    }
    return undefined;
  });
  const latest = useStore((s) => { const c = s.convo[msg.threadId]; return !!c && c.ids[c.ids.length - 1] === msg.id; });
  const [busy, setBusy] = useState(false);
  // LABIB: #9 (Jadawel 1171): the sign-in card, in both languages
  const t = useT();
  // the computer the bot runs on, as its own name: "Sarthak’s Cloud Computer", or "this computer" on this one
  const remote = useCloudLink((c) => c.computer === 'cloud');
  const remoteName = useScreenTitle(useCloudLink((c) => c.team));
  const computer = remote ? remoteName : machineParams().thisMachine;
  const signIn = signInNeeded(msg.parts, msg.error);
  const signInProvider = (signIn?.providerId ? providers.find((p) => p.id === signIn.providerId) : undefined) ?? provider;
  const agentName = signInProvider ? agentDisplayName(signInProvider, providers) : undefined;
  const base = failureWords(turnFailure(msg.error, { botName, agentName, asked: !!asked }), { botName, agentName, asked: !!asked }); // LABIB: in the interface's language
  const f = signIn
    ? { ...base, kind: 'sign-in' as const, title: t('labib.signIn.title', { agent: agentName ?? t('labib.signIn.thisAgent'), computer }), body: t('labib.signIn.body', { bot: botName, agent: agentName ?? t('labib.signIn.thisAgent') }), fixes: ['agents' as const, ...(asked ? ['retry' as const] : [])], agentsLabel: t('labib.signIn.action'), detail: '' }
    : base;
  const fixes: FailureFix[] = latest && thread ? f.fixes : [];
  // the same message once more, its pictures and files too; always a message (never the answer to a question)
  const retry = async () => {
    const again = asked ? resendOf(asked) : null;
    if (!thread || !again || busy) return;
    setBusy(true);
    try { await sendMessage(thread.botId, thread.id, again.text, again.images, { attachments: again.attachments, asMessage: true }); } finally { setBusy(false); }
  };
  const buttons = fixes.filter((x) => x !== 'model');
  return (
    <section aria-label={f.title} className="chat-generative glass-raised squircle w-full max-w-[34rem] rounded-card">
      <div className="flex flex-col gap-3 px-4 pt-3.5 pb-3.5">
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 grid size-6 shrink-0 place-items-center rounded-full bg-[color-mix(in_srgb,var(--ab-warning)_16%,transparent)] text-warning">
            <Icon icon={AlertTriangle} size={13} />
          </span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <span className="text-copy leading-snug font-semibold text-fg">{f.title}</span>
            {f.body ? <span className="text-ui leading-snug text-muted">{f.body}</span> : null}
          </div>
        </div>
        {fixes.includes('model') && thread ? (
          // the chat's own picker, here: a pick goes to this chat at once, and Try again sends on it
          <div className="ab-pill squircle flex items-center justify-between gap-3 rounded-control bg-[color-mix(in_srgb,var(--ab-fg)_5%,transparent)] py-1 pe-1.5 ps-3">
            <span className="shrink-0 text-ui text-muted">{t('labib.app.bot.model')}</span>{/* LABIB: in the interface's language */}
            <ThreadModelPicker thread={thread} side="top" align="end" className="min-w-0 [&>button]:text-ui [&_.truncate]:min-w-0 [&_.truncate]:shrink" />
          </div>
        ) : null}
        {buttons.length ? (
          <div className="flex flex-wrap items-center gap-2">
            {buttons.map((fix, i) => {
              const variant = i === 0 ? 'primary' : 'secondary';
              // LABIB: #9 (Jadawel 1171): the sign-in card, in both languages
              if (fix === 'retry') return <Button key={fix} size="sm" variant={variant} icon={RefreshCw} loading={busy} onClick={() => void retry()}>{t('labib.signIn.retry')}</Button>;
              if (fix === 'agents') return <Button key={fix} size="sm" variant={variant} icon={LogIn} onClick={() => ui.openSettings('providers')}>{f.agentsLabel}</Button>;
              return <Button key={fix} size="sm" variant={variant} icon={SquarePen} onClick={() => void startThread(thread!.botId)}>{t('labib.app.fail.newThread')}</Button>; // LABIB: in the interface's language
            })}
          </div>
        ) : null}
        {f.detail ? <p dir="auto" /* LABIB: the agent's English keeps its period at its end */ className="selectable line-clamp-3 text-note leading-snug break-words text-[color-mix(in_srgb,var(--ab-fg)_42%,transparent)]" title={f.detail}>{f.detail}</p> : null}
      </div>
    </section>
  );
}
