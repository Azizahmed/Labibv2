/**
 * How the agent works, on its card: its model, its permissions and the folder it works in, each changed where it is read
 * with the window's own pickers (`HireBridge.pickers`, the ones an agent's side panel has). The form's last step
 * (HirePage's WorkStep) changes the same three. Made on the opening page, before there is an agent, they hold for
 * whichever one is picked next (`HireState.start`).
 */
import { useRef, type ReactNode } from 'react';
import { t } from '@appubot/chat-core';
import type { PermissionChoice } from '@appubot/protocol';
import { APPROVAL_MODE, approvalOf, setApproval, setFolder, setModel, type HireState } from '@labib/catalogue';
import { modeKindName } from '../appWords';
import { FolderField, splitPath } from '../FolderField';
import { defaultEngine, usableProviders, type HireBridge } from '../hireStore';
import { FullAccessNote } from '../notices/FullAccessNote';
import './library.css';

export interface HowProps {
  page: HireState;
  update: (f: (s: HireState) => HireState) => void;
  bridge: HireBridge;
}

export function AgentFacts({ page, update, bridge, disabled }: HowProps & { disabled: boolean }) {
  const engine = page.providerId ?? defaultEngine(bridge);
  const mode = APPROVAL_MODE[page.approval];
  const folder = page.folder ? splitPath(page.folder.trim()).tail : t('labib.new.ownFolder');
  const { Permission, Folder } = bridge.pickers ?? {};
  const picking = useRef(false);
  const { pickFolder } = bridge;
  /** this computer's own folder window, straight from the card */
  const choose = pickFolder && (async () => {
    if (picking.current) return;
    picking.current = true;
    const path = await pickFolder().catch(() => null).finally(() => { picking.current = false; });
    if (path) update((p) => setFolder(p, path));
  });
  return (
    <>
      <fieldset className="lb-agent-facts" disabled={disabled} aria-label={t('labib.agent.step.work')}>
        <Fact label={t('labib.app.bot.model')}><ModelField page={page} update={update} bridge={bridge} /></Fact>
        <Fact label={t('labib.new.asks')}>
          {Permission ? <Permission label={t('labib.new.asks')} engine={engine} value={mode} onChange={(id) => update((p) => setApproval(p, approvalOf(id)))} /> : modeKindName(mode as PermissionChoice)}
        </Fact>
        <Fact label={t('labib.new.worksIn')}>
          {Folder ? (
            <Folder
              label={t('labib.new.worksIn')} text={folder} clearLabel={t('labib.wizard.folder.useOwn')}
              {...(choose ? { onOpen: () => void choose() } : {})} {...(page.folder ? { onClear: () => update((p) => setFolder(p, undefined)) } : {})}
            >
              {(close) => <WorksIn page={page} update={update} bridge={bridge} onPicked={close} />}
            </Folder>
          ) : folder}
        </Fact>
      </fieldset>
      {/* Full access on an engine whose commands the countdown can't hold: said here too, where it can be picked */}
      <FullAccessNote providerId={engine} engine={usableProviders(bridge).find((p) => p.id === engine)?.name} full={page.approval === 'full'} />
    </>
  );
}

const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="lb-fact"><span>{label}</span><div>{children}</div></div>
);

/** The model with its engine and effort, in the window's own picker. */
export function ModelField({ page, update, bridge, field = false }: HowProps & { field?: boolean }) {
  const Model = bridge.pickers?.Model;
  const engine = defaultEngine(bridge);
  if (!Model) return <>{usableProviders(bridge).find((p) => p.id === (page.providerId ?? engine))?.name ?? t('labib.app.mode.agentDefault')}</>;
  const { providerId, modelId, effort, fast } = page;
  return <Model label={t('labib.app.bot.model')} value={{ providerId, modelId, effort, fast }} engine={engine} field={field} onChange={(next) => update((p) => setModel(p, next))} />;
}

/** The folder it works in: one of its own unless another is chosen, or typed where the computer on screen isn't this one. */
export function WorksIn({ page, update, bridge, onPicked }: HowProps & { /** opened to choose a folder: the list shows at once, and this follows a pick */ onPicked?: () => void }) {
  return (
    <div className="lb-works">
      <FolderField
        value={page.folder ?? ''} label={t('labib.new.worksIn')} checked browsing={!!onPicked}
        onChange={(path) => update((p) => setFolder(p, path))}
        {...(onPicked ? { onPicked } : {})}
        {...(bridge.pickFolder ? { pick: bridge.pickFolder } : {})} {...(bridge.browseFolder ? { browse: bridge.browseFolder } : {})}
      />
      {page.folder ? <button type="button" className="lb-link" onClick={() => update((p) => setFolder(p, undefined))}>{t('labib.wizard.folder.useOwn')}</button> : null}
      <p className="lb-hint" style={{ margin: 0 }}>{page.folder ? t('labib.wizard.folder.keeps') : t('labib.agent.work.folderNote')}</p>
    </div>
  );
}
