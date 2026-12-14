import { useEffect, useRef, useState } from 'react';
import type { Provider } from '@appubot/protocol';
import { providerLogin, t as tr, tn } from '@appubot/chat-core';
import { iso, machinePhrase } from '@labib/ui/onboarding'; // LABIB: setup in the window's language (labib.setup.*)
// LABIB: a sign-in's plan ("No account needed", "API key") in the window's language, and the first bot named in it
import { engineDescriptionWords, firstBotName, planWords, setupBot } from '@labib/ui/appWords';
import { firstBotJob } from '@labib/ui/chatWords'; // LABIB: the first bot's job line in Arabic on an Arabic first run
import { useT } from '../../lib/i18n';
import { MIRROR_ARROW } from './StepShell';
import { ArrowRight, ChevronDown, RefreshCw } from '../../components/ui/icons';
import { Button, Icon, cn } from '../../components/ui';
import { call } from '../../lib/actions';
import { MACHINE } from '../../lib/platform';
import { byId, getState, setState, upsertBy, useStore } from '../../lib/store';
import { ProviderActions, ProviderMark, refreshProviders } from '../providers/ProviderRow';
import { StepShell } from './StepShell';
import { TaskCheck } from '../../components/rare/TaskCheck';

/** what each agent runs on, in a few words (LABIB: `labib.setup.agents.hint.<id>`) */
const HINTS = new Set(['claude-code', 'codex', 'cursor', 'grok', 'copilot', 'opencode']);
const hintOf = (id: string): string | undefined => (HINTS.has(id) ? tr(`labib.setup.agents.hint.${id}`) : undefined);
/**
 * always shown; the others once they are on this computer (or behind "More agents"). OpenCode leads: it needs no
 * account, AppuBot installs it by itself (core `freeAgent.ts`) and a new setup starts on it
 */
const MAIN = ['opencode', 'claude-code', 'codex'];

/** it can run a bot now: signed in, or installed with a login AppuBot can't check */
const usable = (p: Provider): boolean => {
  const k = providerLogin(p).kind;
  return k === 'logged_in' || k === 'unknown';
};

const order = (p: Provider): number => (MAIN.includes(p.id) ? MAIN.indexOf(p.id) : p.builtin ? 10 : 20);

/**
 * The agent bots run on (`settings.defaultProviderId`): pick one that's signed in, or install / sign in to one here.
 * Continue makes the pick the default and moves the first bot (the one setup made) onto it, switching the agent on if
 * it was off (Cursor, Grok, Copilot and OpenCode start off).
 */
export function AgentsStep({ onNext, onBack }: { onNext: () => void; onBack: () => void }) {
  const providers = useStore((s) => s.providers);
  const defaultId = useStore((s) => s.settings?.defaultProviderId ?? 'claude-code');
  const [picked, setPicked] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);
  const t = useT(); // LABIB: in the interface's language

  const list = providers.filter((p) => !p.profile).sort((a, b) => order(a) - order(b));
  const shown = list.filter((p) => MAIN.includes(p.id) || providerLogin(p).kind !== 'not_installed' || more);
  const hidden = list.length - shown.length;
  // what Continue will use: the one picked, else the default when it can run, else the first that can
  const ready = list.filter(usable);
  const selected = [picked, defaultId].map((id) => ready.find((p) => p.id === id)).find(Boolean) ?? ready[0];

  // back from signing in (Terminal, the browser): look again, at most every few seconds
  const lastCheck = useRef(0);
  useEffect(() => {
    const f = () => {
      if (Date.now() - lastCheck.current < 4000) return;
      lastCheck.current = Date.now();
      void refreshProviders();
    };
    window.addEventListener('focus', f);
    return () => window.removeEventListener('focus', f);
  }, []);

  // LABIB: Skip still names the bot setup made in the window's language («لبيب» in Arabic)
  const skip = async () => {
    // LABIB: the bot setup made, not the Office manager it makes beside it (release check a3af6a0, Found A)
    const { bots, system } = getState();
    const first = setupBot(bots, system?.officeManagerId);
    const name = firstBotName(bots, system?.officeManagerId);
    // LABIB: with its job line in Arabic too while it is still the core's (chatWords round), even when the core already gave
    // it its Arabic name («المساعد»: release check 3a7306c, Found A)
    const job = first ? firstBotJob(first.job) : undefined;
    if (first && (name || job)) await call('bots.update', { id: first.id, patch: { ...(name ? { name } : {}), ...(job ? { job } : {}) } }, { errorTitle: t('labib.setup.couldNotSave') });
    onNext();
  };

  const proceed = async () => {
    if (!selected) return onNext();
    setSaving(true);
    try {
      if (!selected.enabled) {
        const res = await call('providers.upsert', {
          id: selected.id, name: selected.name, description: selected.description, command: selected.command, args: selected.args,
          env: selected.env, icon: selected.icon, enabled: true, installHint: selected.installHint,
        }, { errorTitle: t('labib.setup.agents.turnOnFailed', { name: iso(selected.name) }) });
        if (!res) return;
        setState((s) => ({ providers: upsertBy(s.providers, res, byId) }));
      }
      if (selected.id !== defaultId) {
        const s = await call('settings.update', { defaultProviderId: selected.id, defaultModelId: '' }, { errorTitle: t('labib.setup.couldNotSave') });
        if (!s) return;
        setState({ settings: s });
      }
      // the bot setup made rides along (it hasn't talked yet, so nothing is lost)
      // LABIB: the bot setup made, not the Office manager beside it (release check a3af6a0, Found A); on an Arabic first
      // run it is named «لبيب» as it goes (the core names it "Labib"; release check 6cb8435)
      const { bots, system } = getState();
      const first = setupBot(bots, system?.officeManagerId);
      const name = firstBotName(bots, system?.officeManagerId);
      const job = first ? firstBotJob(first.job) : undefined; // LABIB: its job line in Arabic too, with or without a new name (release check 3a7306c)
      if (first && (first.providerId !== selected.id || name || job)) await call('bots.update', { id: first.id, patch: { ...(first.providerId !== selected.id ? { providerId: selected.id } : {}), ...(name ? { name } : {}), ...(job ? { job } : {}) } }, { errorTitle: t('labib.setup.agents.moveFailed', { name: iso(first.name) }) });
      // LABIB: on a fresh install Labib (the Office manager) is the sole agent, so move it to the chosen engine too (keeping its fixed name)
      const manager = system?.officeManagerId ? bots.find((b) => b.id === system.officeManagerId) : undefined;
      if (manager && manager.providerId !== selected.id) {
        await call('bots.update', { id: manager.id, patch: { providerId: selected.id } }, { errorTitle: t('labib.setup.agents.moveFailed', { name: iso(manager.name) }) });
      }
      onNext();
    } finally {
      setSaving(false);
    }
  };

  return (
    <StepShell
      title={t('labib.setup.agents.title')}
      body={t('labib.setup.agents.body')}
      onBack={onBack}
      actions={
        <>
          {/* LABIB: skipping names the first bot in the window's language too */}
          {!selected ? <Button size="lg" variant="ghost" onClick={() => void skip()}>{t('labib.setup.skip')}</Button> : null}
          <Button size="lg" variant="primary" iconRight={ArrowRight} loading={saving} disabled={!selected} onClick={() => void proceed()} className={MIRROR_ARROW}>{t('labib.setup.continue')}</Button>
        </>
      }
    >
      <div className="grid grid-cols-1 gap-2.5 min-[760px]:grid-cols-2">
        {shown.map((p) => (
          <AgentCard key={p.id} provider={p} selected={selected?.id === p.id} onPick={() => setPicked(p.id)} />
        ))}
      </div>
      {!list.length ? <div className="py-8 text-center text-copy text-muted">{t('labib.setup.agents.looking', { machine: machinePhrase('this', MACHINE) })}</div> : null}
      <div className="mt-4 flex items-center justify-center gap-1 text-ui text-muted">
        {hidden > 0 ? (
          <button type="button" onClick={() => setMore(true)} className="ab-pill squircle flex items-center gap-1 rounded-control-sm px-2 py-1 hover:text-fg">
            {tn('labib.setup.agents.more', hidden)} <Icon icon={ChevronDown} size={13} />
          </button>
        ) : null}
        {hidden > 0 ? <span aria-hidden>·</span> : null}
        <button
          type="button" disabled={checking}
          onClick={async () => { setChecking(true); await refreshProviders(); setChecking(false); }}
          className="ab-pill squircle flex items-center gap-1 rounded-control-sm px-2 py-1 hover:text-fg disabled:opacity-60"
        >
          <Icon icon={RefreshCw} size={12} className={cn(checking && 'animate-spin')} />
          {checking ? t('labib.setup.agents.checking') : t('labib.setup.agents.checkAgain')}
        </button>
      </div>
    </StepShell>
  );
}

function AgentCard({ provider: p, selected, onPick }: { provider: Provider; selected: boolean; onPick: () => void }) {
  const v = providerLogin(p);
  const ok = usable(p);
  const t = useT(); // LABIB: in the interface's language
  const status = v.kind === 'logged_in' ? [t('labib.setup.agents.ready'), planWords(p.auth?.plan)].filter(Boolean).join(' · ') // LABIB: the plan in the window's language
    : v.kind === 'unknown' ? t('labib.setup.agents.installed')
      : v.kind === 'logged_out' ? t('labib.setup.agents.signedOut')
        : v.kind === 'error' ? t('labib.setup.agents.error')
          : t('labib.setup.agents.notInstalled');
  return (
    <div
      role={ok ? 'radio' : undefined}
      aria-checked={ok ? selected : undefined}
      tabIndex={ok ? 0 : undefined}
      onClick={ok ? onPick : undefined}
      onKeyDown={ok ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onPick(); } } : undefined}
      className={cn(
        'glass-raised squircle flex min-h-[72px] items-center gap-3.5 rounded-[16px] px-4 py-3 text-start transition-[background-color,box-shadow] duration-150',
        ok && 'cursor-pointer hover:bg-surface-2',
        selected && '!border-transparent !bg-[color-mix(in_srgb,var(--ab-accent)_7%,var(--ab-surface))] shadow-[0_0_0_1.5px_var(--ab-accent)]',
        'focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--ab-bg),0_0_0_4px_var(--ab-ring)]',
      )}
    >
      <ProviderMark provider={p} size={38} />
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2">
          {/* LABIB: the name is never cut beside the badge (in Arabic it read "…ude Code"): it keeps its width and reads
              left to right, and the badge gives way first */}
          <span dir="auto" className="max-w-full shrink-0 truncate text-copy font-medium text-fg">{p.name}</span>
          {p.id === 'claude-code' ? <span className="ab-pill min-w-0 truncate rounded-[5px] bg-surface-2 px-2 py-px text-[11px] font-medium text-fg-2">{t('labib.setup.recommended')}</span> : null}
        </div>
        <div className="mt-0.5 flex min-w-0 items-center gap-1.5 text-note">
          <span className={cn('size-1.5 shrink-0 rounded-full', ok ? 'bg-success' : v.kind === 'logged_out' ? 'bg-attention' : 'bg-surface-3')} />
          <span className={cn('truncate', ok ? 'text-fg-2' : 'text-muted')} title={p.lastError ?? hintOf(p.id) ?? (p.description ? engineDescriptionWords(p.description) : undefined) /* LABIB: in the interface's language */}>{status}</span>
        </div>
      </div>
      {ok ? (
        <TaskCheck checked={selected} />
      ) : (
        // its own buttons don't pick the card
        <div onClick={(e) => e.stopPropagation()}><ProviderActions provider={p} compact /></div>
      )}
    </div>
  );
}
