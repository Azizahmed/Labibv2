/**
 * The side panel's Details tab: everything a bot is set up with, changed here (there is no editor dialog; the avatar,
 * name and job are in the panel's top, features/bots/BotHero.tsx, and its threads are the tab before this one). One
 * card of one-line rows, the name at the left and its value or control at the end: the model with its effort, the
 * permission mode, computer use (and the way to allow it on a Mac that hasn't), chief, whose logins it uses on a team's
 * computer, its apps, its instructions (a row with a right arrow: it opens their editor in the tab, which saves by
 * itself) and how full the chat's context is. A model or mode picked here is the chat's at once and becomes the bot's
 * own, so its next threads start on it.
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { VOICE_OFFER, offersFastMode, type Bot } from '@appubot/protocol';
// LABIB: whose logins a team bot uses is said by @labib/ui/appWords (botLoginsWords)
import { AlertCircle, ChevronLeft, ChevronRight, Share2 } from '../../components/ui/icons';
import { EmptyState, Icon, MarkdownEditor, Select, SettingsCard, Switch, cn } from '../../components/ui';
import { confirm, updateBot } from '../../lib/actions';
import { standingOf, useTeamPeople } from './teamAgents'; // LABIB: agents the team shares
import { useAutoSave } from '../../lib/hooks';
import { t as tr, useT } from '../../lib/i18n'; // LABIB: the wizard row's words, and every row's own (release check 6cb8435, Found B)
import { botLoginsWords, iso } from '@labib/ui/appWords';
import { COMPUTER_USE } from '../../lib/platform';
import { selectSelectedBot, selectSelectedThread, ui, useStore } from '../../lib/store';
import { ModePicker, ThreadModelPicker } from '../chat/ComposerBar';
import { ContextRing } from '../chat/ContextRing';
import { useCloud } from '../cloud/cloudAccount';
import { useCloudLink } from '../cloud/cloudClient';
import { useComputerAccessMissing } from '../computer/PermissionRows';
import { ModelPicker, type ModelPick } from '../providers/ModelPicker';
import { PermissionPicker, genericMode } from '../providers/PermissionPicker';
import { PERMISSIONS_TITLE, settingAnchorId } from '../settings/nav';
// LABIB: the bot's own voice (cloud voice by API, labib/packages/ui voiceCloud)
import { BotVoiceRow, type BotVoiceBridge } from '@labib/ui/voiceCloud';
import { FullAccessNote } from '@labib/ui/notices'; // LABIB: Full access on an engine the countdown can't hold
import { rpc } from '../../lib/gateway';
import { openShareAgent } from './ShareAgentDialog'; // LABIB: Share agent
import { useLabibAgent } from './LabibAgentHost'; // LABIB: Labib always leads (feedback 2026-12-20 #6)
const LABIB_VOICE_BRIDGE: BotVoiceBridge = { voices: (id) => rpc('voice.cloud.voices', { id }).then((r) => r.voices, () => undefined) };

const ROW = 'flex min-h-11 items-center gap-3 px-3.5 py-1.5';
const ROW_LABEL = 'shrink-0 text-copy text-fg';
/** a picker at a row's end: its value in the row's own type, its chevron on the row's right edge, a long name cut short */
const ROW_PICKER = '-me-2 [&>button]:text-ui [&_.truncate]:min-w-0 [&_.truncate]:shrink'; // LABIB: logical, so it reaches the row's end in Arabic too
/** LABIB: a row's way in points onward in either direction */
const ONWARD = 'shrink-0 text-muted rtl:-scale-x-100';

/** One line of a list: what it is at the left, its value or control at the end. */
function Row({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className={ROW}>
      <span className={ROW_LABEL}>{label}</span>
      <span className="flex min-w-0 flex-1 items-center justify-end gap-1.5">{children}</span>
    </div>
  );
}

/**
 * The bot's own agent, model and effort, for a bot with no chat on screen (its chats' picker is `ThreadModelPicker`).
 * Another agent has other models: the one picked there, else its own default (the default agent's default model), and
 * the same permission choice, which the bot keeps as that agent's own.
 */
function BotModel({ bot }: { bot: Bot }) {
  const defaultProviderId = useStore((s) => s.settings?.defaultProviderId ?? 'claude-code');
  const defaultModelId = useStore((s) => s.settings?.defaultModelId ?? '');
  const defaultEffort = useStore((s) => s.settings?.defaultEffort ?? 'medium');
  const defaultModeId = useStore((s) => s.settings?.defaultModeId ?? 'auto');
  const pick = (n: ModelPick) => {
    const patch: Parameters<typeof updateBot>[1] = {};
    if (n.providerId && n.providerId !== bot.providerId) {
      patch.providerId = n.providerId;
      patch.modelId = n.modelId ?? (n.providerId === defaultProviderId ? defaultModelId : '');
      patch.modeId = genericMode(bot.modeId ?? '') || defaultModeId;
    } else if (n.modelId !== undefined) patch.modelId = n.modelId;
    if (n.effort !== undefined) patch.effort = n.effort;
    if (n.fast !== undefined) patch.fast = n.fast;
    if (Object.keys(patch).length) void updateBot(bot, patch, { errorTitle: tr('labib.app.bot.saveFailed') }); // LABIB: in the interface's language
  };
  return (
    <ModelPicker
      context="bot"
      variant="chrome"
      side="bottom"
      align="end"
      className={ROW_PICKER}
      providerId={bot.providerId}
      modelId={bot.modelId ?? ''}
      effort={bot.effort}
      defaultEffort={defaultEffort}
      fast={bot.fast}
      fastAvailable={offersFastMode(bot.providerId)}
      onChange={pick}
    />
  );
}

/**
 * A team's cloud computer (§6.11): whose logins the bot uses. On "each person uses their own" it is the person whose
 * device made it, and an admin can hand it to someone else; on "shared" every bot uses the team's.
 */
function LoginsRow({ bot }: { bot: Bot }) {
  const cloud = useStore((s) => s.system?.cloud);
  const teamId = useCloudLink((s) => (s.computer === 'cloud' ? s.team : undefined));
  const admin = useCloud((s) => !!s.view?.teams?.find((t) => t.team.id === teamId)?.team.canManage);
  if (!cloud?.logins) return null;
  const members = cloud.members ?? [];
  const value = bot.memberId ?? '';
  const owner = value ? { email: members.find((m) => m.id === value)?.email ?? value } : undefined;
  const canPick = admin && cloud.logins === 'own' && members.length > 0;
  // LABIB: said in the interface's language
  return (
    <Row label={tr('labib.app.bot.logins')}>
      {canPick ? (
        <Select fit value={value} onChange={(e) => void updateBot(bot, { memberId: e.target.value }, { errorTitle: tr('labib.app.bot.saveFailed') })} aria-label={tr('labib.app.bot.whoseLogins') /* LABIB: in the interface's language */}>
          <option value="">{tr('labib.app.bot.noOne')}</option>
          {members.map((m) => <option key={m.id} value={m.id}>{m.email}</option>)}
        </Select>
      ) : <span className="min-w-0 truncate text-ui text-muted">{botLoginsWords(cloud.logins, owner) /* LABIB: in the interface's language */}</span>}
    </Row>
  );
}

/**
 * LABIB: on a team's computer, the agent's own person opens it to everyone on the team (`Bot.shared`): they chat with it
 * and read its chats, and it keeps running on its person's sign-ins. Asked first, since its chats so far open with it.
 */
function ShareWithTeamRow({ bot }: { bot: Bot }) {
  const team = useTeamPeople();
  const t = useT();
  if (!team) return null;
  const standing = standingOf(bot, team);
  if (standing.kind !== 'mine') return standing.by ? <Row label={t('labib.teamAgent.from')}><span dir="ltr" className="min-w-0 truncate text-ui text-muted">{standing.by}</span></Row> : null;
  const set = (shared: boolean) => updateBot(bot, { shared }, { errorTitle: t('labib.app.bot.saveFailed') });
  return (
    <Row label={t('labib.teamAgent.share')}>
      <Switch
        checked={!!bot.shared}
        label={t('labib.teamAgent.share')}
        onChange={(v) => {
          if (!v) { void set(false); return; }
          confirm({ title: t('labib.teamAgent.shareTitle', { name: bot.name }), body: t('labib.teamAgent.shareBody'), confirmLabel: t('labib.teamAgent.shareGo'), onConfirm: async () => { await set(true); } });
        }}
      />
    </Row>
  );
}

/**
 * How the bot should work, in its own words: the view behind Details' Instructions row. The code view's card fills the
 * tab under a way back; edits save by themselves a moment after typing stops (`useAutoSave`; ⌘S and going back save
 * now), so there is no Save button.
 */
function Instructions({ bot, onBack }: { bot: Bot; onBack: () => void }) {
  const t = useT(); // LABIB: said in the interface's language
  const saved = bot.instructions ?? '';
  const [draft, setDraft] = useState(saved);
  const { queue, flush, busy } = useAutoSave(900);
  // the bot changed them itself (update_bot), or another device did: take it unless an edit is on its way
  const editing = useRef(false);
  editing.current = busy || draft !== saved;
  useEffect(() => { if (!editing.current) setDraft(saved); }, [saved]);
  const edit = (value: string) => {
    setDraft(value);
    // shown at once; a refusal is toasted and put back by updateBot itself
    queue(() => updateBot(bot, { instructions: value }, { errorTitle: t('labib.app.bot.instructionsFailed') })); // LABIB: in the interface's language
  };
  return (
    <div className="flex h-full flex-col px-3.5 pt-1 pb-24">
      <div className="mb-2 flex h-8 shrink-0 items-center gap-2">
        <button
          type="button"
          onClick={() => { flush(); onBack(); }}
          // LABIB: logical sides and a back arrow that points back in Arabic too; its words in the interface's language
          className="ab-pill squircle -ms-1.5 inline-flex h-8 items-center gap-1 rounded-control-sm pe-3 ps-1.5 text-copy text-fg outline-none hover:bg-fg/5 focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]"
        >
          <Icon icon={ChevronLeft} size={15} className={ONWARD} />
          {t('labib.app.bot.instructions')}
        </button>
        <span className="flex-1" />
        {busy ? <span role="status" className="text-note text-muted">{t('labib.app.bot.saving') /* LABIB: in the interface's language */}</span> : null}
      </div>
      <MarkdownEditor
        value={draft}
        onChange={edit}
        // LABIB: said in the interface's language
        label={t('labib.app.bot.instructions')}
        ariaLabel={t('labib.app.bot.instructionsOf', { name: iso(bot.name) })}
        lineNumbers={false}
        spellCheck
        placeholder={t('labib.app.bot.instructionsHint') /* LABIB: in the interface's language */}
        onKeyDown={(e) => { if ((e.metaKey || e.ctrlKey) && (e.key === 'Enter' || e.key.toLowerCase() === 's')) { e.preventDefault(); flush(); } }}
        className="min-h-0 flex-1"
      />
    </div>
  );
}

export function BotPanel() {
  const bot = useStore(selectSelectedBot);
  const isLabib = useLabibAgent(bot?.id); // LABIB: Labib leads everyone: its leader switch stays on (feedback 2026-12-20 #6)
  const thread = useStore(selectSelectedThread);
  const accessMissing = useComputerAccessMissing();
  const t = useT(); // LABIB: in the interface's language
  const voiceSettings = useStore((s) => s.settings?.voice); // LABIB: the Voice row's choices
  const providers = useStore((s) => s.providers); // LABIB: the Full access warning names the bot's engine
  /** the bot whose instructions are open (the row's right arrow) */
  const [instructionsFor, setInstructionsFor] = useState<string | null>(null);
  if (!bot) return <EmptyState title={t('labib.app.bot.none')} body={t('labib.app.bot.noneBody')} />; // LABIB: in the interface's language
  // the chat on screen, when it is this bot's
  const chat = thread?.botId === bot.id ? thread : undefined;
  const ctx = chat?.context;
  const pct = ctx ? Math.round(Math.min(1, ctx.used / ctx.size) * 100) : 0;
  const save = (patch: Parameters<typeof updateBot>[1]) => void updateBot(bot, patch, { errorTitle: t('labib.app.bot.saveFailed') }); // LABIB: in the interface's language
  // the Instructions row's own view (keyed by the bot, so another bot on screen starts on the list with its own text)
  if (instructionsFor === bot.id) return <Instructions key={bot.id} bot={bot} onBack={() => setInstructionsFor(null)} />;

  return (
    // room under the last row for the support bubble in the window's corner
    <div className="flex h-full flex-col gap-3 overflow-y-auto px-3.5 pt-1 pb-24">
      {/* a container: the model's row drops its effort and context size where the panel is narrow (ModelPicker).
          shrink-0 on every card: a card clips its content, so in a short window it would shrink instead of the tab scrolling */}
      <SettingsCard className="@container shrink-0">
        {/* LABIB: every row's words in the interface's language (release check 6cb8435, Found B) */}
        <Row label={t('labib.app.bot.model')}>
          {chat
            // the chat's at once, and the bot's own from then on
            ? <ThreadModelPicker thread={chat} side="bottom" align="end" className={ROW_PICKER} onModel={(modelId) => save({ modelId })} />
            : <BotModel bot={bot} />}
        </Row>
        {chat ? (
          chat.modes.length > 1 ? (
            <Row label={t('labib.app.bot.permissions') /* LABIB: in the interface's language */}>
              <ModePicker thread={chat} side="bottom" align="end" className={ROW_PICKER} onMode={(modeId) => save({ modeId })} />
            </Row>
          ) : null
        ) : (
          <Row label={t('labib.app.bot.permissions') /* LABIB: in the interface's language */}>
            <PermissionPicker variant="chrome" side="bottom" align="end" className={ROW_PICKER} providerId={bot.providerId} value={bot.modeId ?? ''} onChange={(modeId) => save({ modeId })} />
          </Row>
        )}
        {/* LABIB: on Full access, an engine whose terminal commands skip the countdown says so (labib/packages/outward engines.ts) */}
        <FullAccessNote
          className="mx-3.5 my-2.5"
          providerId={chat?.providerId ?? bot.providerId}
          engine={providers.find((p) => p.id === (chat?.providerId ?? bot.providerId))?.name}
          full={genericMode((chat ? chat.modeId : bot.modeId) ?? '') === 'bypassPermissions'}
        />
        {COMPUTER_USE ? (
          <Row label={t('labib.app.bot.computerUse') /* LABIB: in the interface's language */}>
            <Switch checked={bot.computerUse} onChange={(v) => save({ computerUse: v })} label={t('labib.app.bot.computerUse')} />
          </Row>
        ) : null}
        {/* macOS hasn't let AppuBot see and control the screen yet: a row like the others, its value the way to allow it */}
        {COMPUTER_USE && bot.computerUse && accessMissing ? (
          <Row label={t('labib.app.bot.macAccess') /* LABIB: in the interface's language */}>
            <button
              type="button"
              onClick={() => ui.openSettings('permissions', settingAnchorId(PERMISSIONS_TITLE))}
              aria-label={t('labib.app.bot.macAccessAria') /* LABIB: in the interface's language */}
              className="ab-pill squircle -me-2 inline-flex h-7 shrink-0 items-center gap-1.5 rounded-control-sm px-2 text-ui text-warning outline-none hover:bg-fg/5 focus-visible:shadow-[0_0_0_2px_var(--ab-ring)]"
            >
              <Icon icon={AlertCircle} size={14} className="shrink-0" />
              {t('labib.app.bot.allow') /* LABIB: in the interface's language */}
              <Icon icon={ChevronRight} size={13} className="shrink-0 opacity-70 rtl:-scale-x-100" />
            </button>
          </Row>
        ) : null}
        {/* a chief may message every bot at once and leads the groups it is in */}
        <Row label={t('labib.app.bot.chief')}>
          <Switch checked={isLabib || !!bot.chief} disabled={isLabib} onChange={(v) => save({ chief: v })} label={t('labib.app.bot.chiefSwitch')} />
        </Row>
        <ShareWithTeamRow bot={bot} />{/* LABIB */}
        <LoginsRow bot={bot} />
        {/* LABIB (item 87): the bot's own voice: hidden while Labib's server speaks and a person's own providers aren't offered (`VOICE_OFFER`) */}
        {VOICE_OFFER.providers ? (
          <BotVoiceRow kit={{ Row, Select }} bridge={LABIB_VOICE_BRIDGE} bot={bot} voice={voiceSettings} onSave={(voice) => save({ voice })} />
        ) : null}
        <button
          type="button"
          onClick={() => ui.openApps('connected')}
          className={cn(ROW, 'w-full text-start outline-none hover:bg-fg/[.04] focus-visible:bg-fg/[.04]') /* LABIB: logical */}
        >
          <span className={ROW_LABEL}>{t('labib.app.bot.apps') /* LABIB: in the interface's language */}</span>
          <span className="flex-1" />
          <Icon icon={ChevronRight} size={15} className={ONWARD /* LABIB: points onward in Arabic too */} />
        </button>
        <button
          type="button"
          onClick={() => setInstructionsFor(bot.id)}
          className={cn(ROW, 'w-full text-start outline-none hover:bg-fg/[.04] focus-visible:bg-fg/[.04]') /* LABIB: logical */}
        >
          <span className={ROW_LABEL}>{t('labib.app.bot.instructions')}</span>
          <span className="min-w-0 flex-1 truncate text-end text-ui text-muted">{bot.instructions?.trim() ? '' : t('labib.app.bot.noneYet')}</span>
          <Icon icon={ChevronRight} size={15} className={ONWARD} />
        </button>
        {/* LABIB: the bot wizard on this bot (name and look, instructions, skills, review) */}
        <button
          type="button"
          onClick={() => ui.openModal({ kind: 'new-bot', botId: bot.id })}
          className={cn(ROW, 'w-full text-start outline-none hover:bg-fg/[.04] focus-visible:bg-fg/[.04]')}
        >
          <span className={ROW_LABEL}>{t('labib.wizard.editRow')}</span>
          <span className="flex-1" />
          <Icon icon={ChevronRight} size={15} className={ONWARD} />
        </button>
        {/* LABIB: Share agent: what goes (name, description, look, instructions, skills), then a link or a file */}
        <button
          type="button"
          onClick={() => openShareAgent(bot)}
          className={cn(ROW, 'w-full text-start outline-none hover:bg-fg/[.04] focus-visible:bg-fg/[.04]')}
          data-share-agent=""
        >
          <span className={ROW_LABEL}>{t('labib.agentShare.row')}</span>
          <span className="flex-1" />
          <Icon icon={Share2} size={15} className="shrink-0 text-muted" />
        </button>
        {ctx ? (
          <Row label={t('labib.app.bot.context') /* LABIB: in the interface's language */}>
            <span className="text-ui tabular-nums text-muted">{t('labib.app.bot.contextFull', { pct: iso(`${pct}%`) })}</span>
            <span className="-me-1.5 inline-flex"><ContextRing thread={chat} bot={bot} /></span>
          </Row>
        ) : null}
      </SettingsCard>
    </div>
  );
}
