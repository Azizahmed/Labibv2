/**
 * Sharing an agent (protocol `agentShare.ts`): the parts the window's two dialogs draw. `AgentContentsView` shows a
 * shared agent in full: its instructions and every skill's files, each text file whole (the sharer's check before it
 * goes, and the receiver's before Add: they become orders to their own agent), with what never goes and what stayed
 * behind for the sharer. Plain elements, so it renders in tests and in any dialog.
 */
import type { ReactNode } from 'react';
import { t, tn } from '@appubot/chat-core';
import { AGENT_SHARE_NEVER, type AgentShareContents, type AgentSharePreview } from '@appubot/protocol';

/** a refusal said in the person's language by its code, else the message as it came */
export function agentShareError(e: unknown, fallback: string): string {
  const code = (e as { code?: unknown } | null)?.code;
  if (typeof code === 'string') {
    const key = `labib.agentShare.error.${code}`;
    const words = t(key);
    if (words !== key) return words;
  }
  const message = (e as { message?: unknown } | null)?.message;
  return typeof message === 'string' && message ? message : fallback;
}

/** "3 skills" / «3 مهارات» */
export const skillsText = (n: number): string => (n === 0 ? t('labib.agentShare.skills_zero') : tn('labib.agentShare.skills', n));

/** a size as a person reads it */
/** how an added agent arrives, in the permission picker's own words for Auto and Full access (they can't disagree) */
export const arrivesText = (): string => t('labib.agentShare.add.arrives', { mode: t('labib.app.mode.auto'), desc: t('labib.app.mode.desc.auto'), full: t('labib.app.mode.bypassPermissions') });

export function sizeText(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  if (bytes < 1_000_000) return `${Math.ceil(bytes / 1000)} KB`;
  return `${(bytes / 1_000_000).toFixed(1)} MB`;
}

const BOX = 'max-h-64 overflow-auto whitespace-pre-wrap break-words rounded-lg border border-fg/10 bg-fg/[.03] p-3 font-mono text-[12px] leading-relaxed text-fg/90';
const HEAD = 'text-note font-medium text-muted';

/**
 * A shared agent as it is: face, name and description, its instructions and its skills, every text file in full.
 * With `contents` (the sharer's), what never goes and what stayed behind are listed too.
 */
export function AgentContentsView({ preview, contents, face, top }: { preview: AgentSharePreview; contents?: AgentShareContents; face?: ReactNode; top?: ReactNode }) {
  return (
    <div className="flex flex-col gap-4 text-copy" data-agent-contents="">
      <div className="flex items-center gap-3">
        {face}
        <span className="flex min-w-0 flex-col text-start">
          <bdi className="truncate font-medium text-fg">{preview.name}</bdi>
          {preview.job ? <bdi className="truncate text-note text-muted">{preview.job}</bdi> : null}
        </span>
      </div>
      {top}
      {contents ? (
        <>
          {contents.leftOut.length ? (
            <section className="flex flex-col gap-1">
              <h3 className={HEAD}>{t('labib.agentShare.leftOut')}</h3>
              <ul className="flex flex-col gap-0.5">
                {contents.leftOut.map((l) => (
                  <li key={l.path} className="text-note text-muted"><bdi className="font-mono" dir="ltr">{l.path}</bdi> · {t(`labib.agentShare.leftOut.${l.reason}`)}</li>
                ))}
              </ul>
            </section>
          ) : null}
          <section className="flex flex-col gap-1">
            <h3 className={HEAD}>{t('labib.agentShare.never')}</h3>
            <p className="text-note text-muted">{AGENT_SHARE_NEVER.map((k) => t(`labib.agentShare.never.${k}`)).join(' · ')}</p>
          </section>
        </>
      ) : null}
      <section className="flex flex-col gap-1.5">
        <h3 className={HEAD}>{t('labib.agentShare.instructions')}</h3>
        {preview.instructions.trim()
          ? <pre className={BOX} dir="auto" data-agent-instructions="">{preview.instructions}</pre>
          : <p className="text-muted">{t('labib.agentShare.noInstructions')}</p>}
      </section>
      <section className="flex flex-col gap-1.5">
        <h3 className={HEAD}>{skillsText(preview.skills.length)}</h3>
        {preview.skills.map((s) => (
          <details key={s.name} className="rounded-lg border border-fg/10 px-3 py-2" open={preview.skills.length <= 3}>
            <summary className="cursor-pointer text-start">
              <span className="inline-flex flex-wrap items-baseline gap-x-2">
                <bdi className="font-medium text-fg">{s.name}</bdi>
                {s.description ? <bdi className="text-note text-muted">{s.description}</bdi> : null}
              </span>
            </summary>
            <div className="mt-2 flex flex-col gap-2">
              {s.files.map((f) => (
                <div key={f.path} className="flex flex-col gap-1">
                  <span className="font-mono text-[12px] text-muted" dir="ltr">{f.path}</span>
                  {f.text !== undefined
                    ? <pre className={BOX} dir="auto" data-skill-file={`${s.name}/${f.path}`}>{f.text}</pre>
                    : <span className="text-note text-muted">{t('labib.agentShare.notText', { size: sizeText(f.bytes) })}</span>}
                </div>
              ))}
            </div>
          </details>
        ))}
      </section>
    </div>
  );
}

/** the preview's agent (dev/mockHandlers.ts): two skills, one with a second file, and one file left out */
export function previewSharedAgent(now = Date.now()): AgentShareContents {
  return {
    name: 'Ledger', job: 'Keeps the books and files invoices',
    instructions: 'You keep the books for a small shop in Riyadh.\n- Answer in short lines.\n- Ask before you send anything to a client.\n- Amounts in SAR, with 15% VAT shown apart.',
    avatarStyle: { shape: 'squircle', colour: 3 },
    skills: [
      { name: 'file-invoice', description: 'Files an invoice into the right month', files: [
        { path: 'SKILL.md', bytes: 212, text: '---\nname: file-invoice\ndescription: Files an invoice into the right month\n---\n1. Read the invoice date.\n2. Put it in Invoices/<year>/<month>.\n3. Add a line to the ledger.' },
        { path: 'template.md', bytes: 48, text: 'Invoice for {{client}} · {{amount}} SAR' },
      ] },
      { name: 'vat-summary', description: 'ملخص ضريبة القيمة المضافة للربع', files: [
        { path: 'SKILL.md', bytes: 140, text: '---\nname: vat-summary\ndescription: ملخص ضريبة القيمة المضافة للربع\n---\nاجمع الفواتير ثم احسب الضريبة.' },
      ] },
    ],
    bytes: 1830, createdAt: now,
    leftOut: [{ path: 'file-invoice/.env', reason: 'secret' }],
  };
}

export { AGENT_SHARE_AR, AGENT_SHARE_EN } from './strings';
