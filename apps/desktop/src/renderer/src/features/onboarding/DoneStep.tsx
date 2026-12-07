import { useEffect, useState } from 'react';
import { motion } from 'motion/react';
import { t } from '@appubot/chat-core';
// LABIB: setup in the window's language (labib.setup.done.*); the cloud link as the sidebar's card says it
import { cloudPromoCta } from '@labib/ui/cloudPromo';
import { iso, machinePhrase } from '@labib/ui/onboarding';
import { useT } from '../../lib/i18n';
import { MIRROR_ARROW } from './StepShell';
import { ArrowRight, CalendarClock, Cloud, FolderSearch, MousePointerClick, type IconComponent } from '../../components/ui/icons';
import { BotAvatar, Button, Icon, Spinner, cn } from '../../components/ui';
import { sendMessage } from '../../lib/actions';
import { COMPUTER_USE, MACHINE, PLATFORM } from '../../lib/platform';
import { ui, useStore } from '../../lib/store';
import { StepShell } from './StepShell';
import { runDownloadsStarter, useDownloadsToAllow } from '../settings/sections/folderStarter'; // LABIB: Tidy my Downloads checks the folders first

const SHEETS = PLATFORM === 'darwin' ? 'Numbers' : PLATFORM === 'win32' ? 'Excel' : 'LibreOffice Calc';

/**
 * what to try first: one that reads files, one in an app (computer use), one on a schedule. LABIB: in the window's
 * language, the prompt too, so the bot is asked in the language the person reads
 */
const tries = (): { icon: IconComponent; title: string; prompt: string; downloads?: true }[] => [
  // LABIB: `downloads`: it works in the person's Downloads, which agents may not open yet (wave 3, #3c)
  { icon: FolderSearch, title: t('labib.setup.done.tidy'), prompt: t('labib.setup.done.tidyPrompt'), downloads: true },
  ...(COMPUTER_USE ? [{ icon: MousePointerClick, title: t('labib.setup.done.budget', { app: SHEETS }), prompt: t('labib.setup.done.budgetPrompt', { app: SHEETS }) }] : []),
  { icon: CalendarClock, title: t('labib.setup.done.briefing'), prompt: t('labib.setup.done.briefingPrompt') },
];

/**
 * The end: the first bot cheers, three things to try (one click sends it to that bot and opens the app on its chat) and
 * Start chatting, which finishes setup so the bot says hello by itself (the computer greets on `onboarded`). For
 * someone with no cloud computer, one quiet line under the three offers it once more (`onCloud`: on to the plans).
 */
export function DoneStep({ onBack, onFinish, finishing, onCloud, trialDays = 0 }: {
  onBack: () => void;
  onFinish: () => Promise<boolean>;
  finishing: boolean;
  onCloud?: () => void;
  trialDays?: number;
}) {
  const bot = useStore((s) => s.bots[0]);
  const [sending, setSending] = useState<string | null>(null);
  const [cheer, setCheer] = useState(0);
  useT(); // LABIB: drawn again when the language changes
  const TRY = tries();
  useEffect(() => {
    const t = setTimeout(() => setCheer(1), 450);
    return () => clearTimeout(t);
  }, []);

  // a prompt goes first, so the bot answers it rather than greeting (it only greets an empty chat)
  // LABIB: Tidy my Downloads checks the folders first (wave 3, #3c): while Downloads isn't allowed, setup finishes and
  // Settings › Folders opens with it ready to add; Allow sends the prompt then (folderStarter.ts)
  const downloads = useDownloadsToAllow(bot?.id);
  const tryIt = async (prompt: string, needsDownloads = false) => {
    if (!bot || sending) return;
    setSending(prompt);
    ui.selectBot(bot.id);
    // LABIB: "Tidy my Downloads" asks to allow Downloads first, then starts (folderStarter, wave 3)
    if (needsDownloads && downloads) {
      if (await onFinish()) void runDownloadsStarter(bot.id, null, prompt);
      else setSending(null);
      return;
    }
    const sent = await sendMessage(bot.id, null, prompt);
    if (!sent || !(await onFinish())) setSending(null);
  };

  return (
    <StepShell
      /* LABIB: Labib's words through t()/lo(), in Arabic too */
      title={t('labib.setup.done.title')}
      body={bot ? t('labib.setup.done.body', { name: iso(bot.name) }) : t('labib.setup.done.bodyNoBot')}
      hero={
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.25, 1, 0.5, 1] }} className="mb-7">
          <BotAvatar bot={bot} color={bot ? undefined : '#E87031'} size={96} cheerKey={cheer} />
        </motion.div>
      }
      onBack={onBack}
      actions={ // LABIB: Labib's words through t()/lo(), in Arabic too
        <Button size="lg" variant="primary" iconRight={ArrowRight} loading={finishing && !sending} disabled={!!sending} onClick={() => { if (bot) ui.selectBot(bot.id); void onFinish(); }} className={MIRROR_ARROW} autoFocus>
          {bot ? t('labib.setup.done.sayHi', { name: iso(bot.name) }) : t('labib.setup.done.start')}
        </Button>
      }
    >
      <div className={cn('grid w-full gap-3', TRY.length === 3 ? 'min-[760px]:grid-cols-3' : 'min-[760px]:grid-cols-2')}>
        {TRY.map((it, i) => (
          <motion.button
            key={it.title} type="button" disabled={!bot || !!sending} onClick={() => void tryIt(it.prompt, it.downloads) /* LABIB: Downloads checked first */}
            initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.5, delay: 0.15 + 0.07 * i, ease: [0.25, 1, 0.5, 1] }}
            className={cn(
              'glass-raised squircle group flex flex-col rounded-[18px] p-4 text-start hover:bg-surface-2 disabled:pointer-events-none',
              sending && sending !== it.prompt && 'opacity-50',
            )}
          >
            <span className="flex w-full items-center justify-between">
              <span className="ab-pill flex size-8 items-center justify-center rounded-[10px] bg-accent-soft text-accent"><Icon icon={it.icon} size={16} /></span>
              {sending === it.prompt ? <Spinner size={14} className="text-muted" /> : <Icon icon={ArrowRight} size={15} className="text-muted opacity-0 transition-[opacity,translate] duration-150 group-hover:translate-x-0.5 group-hover:opacity-100 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" />}
            </span>
            <span className="mt-3 text-copy font-medium text-fg">{it.title}</span>
            {/* LABIB: while Downloads isn't allowed, the card says one tap allows it first (wave 3, #3c) */}
            <span className="mt-1 line-clamp-2 text-note leading-snug text-muted">{it.downloads && downloads ? t('labib.folders.downloadsFirst') : t('labib.setup.done.quoted', { prompt: it.prompt })}</span>
          </motion.button>
        ))}
      </div>
      {onCloud ? (
        <motion.button
          type="button" onClick={onCloud} disabled={!!sending}
          initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5, delay: 0.45 }}
          /* LABIB: the cloud line reads from the start side */
          className="ab-pill squircle group mx-auto mt-5 flex max-w-full items-center gap-2.5 rounded-control px-3.5 py-2 text-start text-ui text-muted hover:bg-surface-2 hover:text-fg disabled:pointer-events-none"
        >
          <Icon icon={Cloud} size={16} className="shrink-0 text-accent" />
          {/* LABIB: Labib's words through t()/lo(), in Arabic too; the arrow turns in Arabic */}
          <span className="min-w-0">{t('labib.setup.done.cloudLine', { machine: machinePhrase('your', MACHINE) })}</span>
          <span className="shrink-0 font-medium text-accent">{cloudPromoCta(trialDays)}</span>
          <Icon icon={ArrowRight} size={14} className="shrink-0 text-accent transition-[translate] duration-150 group-hover:translate-x-0.5 rtl:-scale-x-100 rtl:group-hover:-translate-x-0.5" />
        </motion.button>
      ) : null}
    </StepShell>
  );
}
