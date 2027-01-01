import { useEffect, useState } from 'react';
import { agoWords } from '@labib/ui/appWords'; // LABIB: "5m ago" in the interface's language
import { keep, st } from '../settingsWords'; // LABIB: About in the interface's language (العربية 6)
import type { AppUpdateStatus } from '@appubot/protocol';
import { ExternalLink, Mail, RefreshCw } from '../../../components/ui/icons'; // LABIB: Mail for Email support
import { Button, Logo, cn } from '../../../components/ui';
import { macCall, refreshMacSystem, useAppUpdate, useMacSystem } from '../../../lib/thisMac';
import { FOUNDER_X_HANDLE, FOUNDER_X_URL, TELEGRAM_GROUP_HANDLE, TELEGRAM_GROUP_URL, X_HANDLE, X_URL } from '../../../lib/links';
import { SUPPORT_EMAIL, emailSupport, reportProblem } from '../../support/support'; // LABIB: support is email
import { restartToUpdate } from '../../update/restartToUpdate';
import { native } from '../../../lib/native';
import { CREDITS_TITLE, LINKS_TITLE, SHOW_CREDITS, WHATS_NEW_TITLE, settingAnchorId } from '../nav';
import { CreditsDialog } from '../CreditsDialog';
// LABIB: What's new is a part of About, after Developer and before the credits (wave 5 #7)
import { WhatsNewSection } from '../../whatsNew/WhatsNew';
import { SETTINGS_ROW, SettingRow, SettingsCard, SettingsGroup } from './shared';
// LABIB: the developer Inspector's switch (labib/packages/ui/src/inspector)
import { getLocale, t } from '@appubot/chat-core';
import { sitePage } from '@labib/ui/chatWordsCore'; // LABIB: the website in the interface's language
import { useInspectorSetting } from '@labib/ui/inspector';
import { Switch } from '../../../components/ui/Switch';

/** Where AppuBot lives outside the app (the same as the website's); a row may carry more than one link. */
const LINKS: { title: string; description: string; links: { label: string; url: string }[] }[] = [
  // LABIB: each description said in the interface's language when drawn
  { title: 'Website', get description() { return st('about.websiteDesc'); }, get links() { return [{ label: 'labib.bot', url: sitePage(getLocale()) }]; } },
  // LABIB: the X row only once Labib has an account (lib/links.ts), and no line about AppuBot's maker
  ...(X_URL ? [{ title: 'On X', get description() { return st('about.xDesc'); }, links: [{ label: X_HANDLE, url: X_URL }, ...(FOUNDER_X_URL ? [{ label: FOUNDER_X_HANDLE, url: FOUNDER_X_URL }] : [])] }] : []),
  ...(TELEGRAM_GROUP_URL ? [{ title: 'Telegram group', get description() { return st('about.telegramDesc'); }, links: [{ label: TELEGRAM_GROUP_HANDLE, url: TELEGRAM_GROUP_URL }] }] : []),
  // LABIB: no Email row here: Email support (support@labib.bot) leads the group, in place of Crisp's chat
];

/** the line under the version: where AppuBot's own update stands */
function updateLine(u: AppUpdateStatus | undefined): string {
  switch (u?.state) {
    case undefined: case 'idle': return '';
    // LABIB: in the interface's language, the version and percent kept whole
    case 'unsupported': return st('about.unsupported');
    case 'checking': return st('about.checking');
    case 'up-to-date': return u.checkedAt && agoWords(u.checkedAt, Date.now(), 'en') !== 'just now' ? st('about.upToDateChecked', { ago: agoWords(u.checkedAt) }) : st('about.upToDate');
    case 'downloading': return st('about.downloading', { version: keep(u.version ?? ''), percent: keep(`${u.percent ?? 0}%`) });
    case 'ready': return st('about.ready', { version: keep(u.version ?? '') });
    case 'error': return st('about.error', { error: u.error ?? st('about.unknownError') });
  }
}

function UpdateButton({ update }: { update: AppUpdateStatus | undefined }) {
  const [checking, setChecking] = useState(false);
  if (!update || update.state === 'unsupported') return null;
  if (update.state === 'ready') {
    return <Button size="sm" variant="primary" icon={RefreshCw} onClick={() => void restartToUpdate(update.version)}>{st('about.restart') /* LABIB: in the interface's language */}</Button>;
  }
  const busy = checking || update.state === 'checking' || update.state === 'downloading';
  return (
    <Button
      size="sm" variant="outline" icon={RefreshCw} loading={busy} disabled={busy}
      onClick={async () => {
        setChecking(true);
        await macCall('system.checkForUpdate', {}, { errorTitle: st('couldNotCheck') }); // LABIB: in the interface's language
        await refreshMacSystem();
        setChecking(false);
      }}
    >
      {st('checkUpdates') /* LABIB: in the interface's language */}
    </Button>
  );
}

export function AboutSection() {
  // the app's own version and update are this Mac's, also with an AppuBot computer on screen (lib/thisMac.ts): the
  // app has to update there too, and it used to show no status and no button
  const update = useAppUpdate();
  const [credits, setCredits] = useState(false);

  useEffect(() => { void refreshMacSystem(); }, []);

  const version = useMacSystem((s) => s.version, native().version);
  const inspector = useInspectorSetting(); // LABIB: the developer Inspector
  const line = updateLine(update);

  return (
    <div className="space-y-6">
      {/* the app: its icon, its name over its version, and where its update stands in one quiet line; the button sits
          level with the middle of the card */}
      <SettingsCard divided={false} className={cn(SETTINGS_ROW, 'flex items-center gap-4')}>
        {/* LABIB: the new brand kit's mark (the app icon's), in every look (wave 4) */}
        <Logo size={48} className="shrink-0" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          {/* LABIB: in the interface's language, the version kept whole */}
          <div className="text-[15px] leading-5 font-medium text-fg">{st('about.name')}</div>
          <div className="selectable text-[13px] leading-[18px] text-fg-2 tabular-nums">{st('about.version', { version: keep(version) })}</div>
          {line ? (
            <div className={cn('selectable text-[13px] leading-[18px] text-muted', update?.state === 'error' && 'text-danger', update?.state === 'ready' && 'text-fg-2')}>{line}</div>
          ) : null}
        </div>
        <div className="shrink-0"><UpdateButton update={update} /></div>
      </SettingsCard>

      <SettingsGroup title={LINKS_TITLE}>
        {/* LABIB: Email support in place of Crisp's "Chat with Sarthak" (the owner's decision, Jadawel 1171 #25) */}
        <SettingRow title={t('labib.report.title')} description={t('labib.report.about')}>
          <Button size="sm" variant="outline" onClick={reportProblem}>{t('labib.report.title')}</Button>
        </SettingRow>
        <SettingRow title={t('labib.support.email')} description={t('labib.support.about', { email: SUPPORT_EMAIL })}>
          <Button size="sm" variant="outline" icon={Mail} onClick={emailSupport}><bdi>{SUPPORT_EMAIL}</bdi></Button>
        </SettingRow>
        {LINKS.map((l) => (
          <SettingRow key={l.title} title={l.title} description={l.description}>
            <div className="flex flex-wrap justify-end gap-2">
              {l.links.map((k) => (
                <Button key={k.url} size="sm" variant="outline" iconRight={ExternalLink} onClick={() => void native().openExternal(k.url)}><bdi>{k.label}</bdi>{/* LABIB: in the interface's language */}</Button>
              ))}
            </div>
          </SettingRow>
        ))}
      </SettingsGroup>

      {/* LABIB: the developer Inspector: off unless switched on here; its panel opens with the button or the shortcut */}
      <SettingsGroup title={t('labib.inspector.group')}>
        <SettingRow title={t('labib.inspector.setting')} description={t('labib.inspector.settingHint', { keys: inspector.keys })}>
          <div className="flex items-center gap-2">
            {inspector.enabled ? <Button size="sm" variant="outline" onClick={inspector.open}>{t('labib.inspector.open')}</Button> : null}
            <Switch checked={!!inspector.enabled} disabled={inspector.enabled === null} label={t('labib.inspector.setting')} onChange={inspector.setEnabled} />
          </div>
        </SettingRow>
      </SettingsGroup>

      {/* LABIB: What's new, every day's notes with this version's open (wave 5 #7); the old What's new page id and the
          tray's What's New land here (store.ts `openSettings`, WHATS_NEW_ANCHOR), its title found by Settings' search */}
      <SettingsGroup title={WHATS_NEW_TITLE} bare>
        <WhatsNewSection />
      </SettingsGroup>

      {/* Whose work Labib is made with, the last thing on the page: one quiet button that opens the list, the project
          Labib started from first with its licence and notice in full. LABIB: hidden for now (`SHOW_CREDITS`): Rare UI's
          licence asks for a credit people can find, with its link (apps/desktop/scripts/licenses/RareUI.txt), and while
          this is hidden that place is the website's Licences page; the installed app also carries THIRD_PARTY_NOTICES.txt */}
      {SHOW_CREDITS ? (
        <>
          <div id={settingAnchorId(CREDITS_TITLE)} className="mt-8 flex scroll-mt-24 justify-center">
            <button
              type="button" onClick={() => setCredits(true)}
              className="ab-press ab-pill rounded-control px-2.5 py-1 text-note text-muted/80 hover:text-fg focus-visible:text-fg"
            >
              {st('about.credits') /* LABIB: in the interface's language */}
            </button>
          </div>
          <CreditsDialog open={credits} onClose={() => setCredits(false)} />
        </>
      ) : null}
    </div>
  );
}
