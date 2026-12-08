/**
 * LABIB (wave 4): Marketplace › Skills › Upload skill. The person picks a SKILL.md or a `.skill` package; it is read
 * here at once with the same reader the computer uses (@labib/ui/skillPackage: frontmatter with a name and a
 * description, sizes, no path out of the skill's folder, no symbolic link), so what is wrong is said straight away. A
 * good one shows on its own shelf with the usual "+ Add / On N of M" picker: switching it on for an agent sends the
 * file's bytes in the call (`skills.install`, over the channel to a cloud computer), and the computer checks it again
 * and installs it whole into that agent's skills folder, where the wizard's skills live, so it then shows under the
 * person's own skills. A skill of that name an agent already has is never overwritten silently: Replace theirs asks first.
 */
import { useRef, useState } from 'react';
import { SKILL_UPLOAD, type Skill } from '@appubot/protocol';
import { readSkillPackage, SKILL_UPLOAD_ACCEPT, SkillPackageError, skillPackageReason, type SkillPackageReason } from '@labib/ui/skillPackage';
import { CloseButton } from '@labib/ui/CloseButton';
import { Sparkles, Upload } from '../../components/ui/icons';
import { Button, Spinner, Tooltip } from '../../components/ui';
import { errorMessage, rpc } from '../../lib/gateway';
import { useT } from '../../lib/i18n';
import { pushToast, setState, ui, upsertBy, useStore } from '../../lib/store';
import { holders } from '@labib/ui/market';
import { listWords } from '@labib/ui/appWords';
import { skillKey } from '../skills/SkillsPanel';
import { COLUMNS, MarketRow, Shelf } from './marketKit';
import { SkillAction, SkillTile } from './marketSkillKit';

export type Uploaded =
  | { state: 'reading'; fileName: string }
  | { state: 'ready'; fileName: string; data: string; name: string; description: string; files: number }
  | { state: 'failed'; fileName: string; reason: SkillPackageReason | null; error?: string };

/** Bytes as base64, a piece at a time (a 10 MB package would overflow one `String.fromCharCode` call). */
export function toBase64(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

/** A picked file read and checked as the computer will. */
export async function readUpload(f: File): Promise<Uploaded> {
  if (f.size > SKILL_UPLOAD.packageMax) return { state: 'failed', fileName: f.name, reason: 'tooBig' };
  try {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const pkg = await readSkillPackage(f.name, bytes);
    return { state: 'ready', fileName: f.name, data: toBase64(bytes), name: pkg.name, description: pkg.description, files: pkg.files.length };
  } catch (e) {
    if (e instanceof SkillPackageError) return { state: 'failed', fileName: f.name, reason: e.reason };
    return { state: 'failed', fileName: f.name, reason: null, error: errorMessage(e) };
  }
}

/** Upload skill: the file dialog, then what was read goes to `onRead`. */
export function UploadSkillButton({ onRead }: { onRead: (u: Uploaded) => void }) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input} type="file" accept={SKILL_UPLOAD_ACCEPT} hidden
        onChange={(e) => {
          const f = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          if (!f) return;
          onRead({ state: 'reading', fileName: f.name });
          void readUpload(f).then(onRead);
        }}
      />
      <Tooltip label={t('labib.market.skills.uploadHint')} side="bottom">
        <Button variant="secondary" icon={Upload} onClick={() => input.current?.click()}>{t('labib.market.skills.upload')}</Button>
      </Tooltip>
    </>
  );
}

/** Why an upload can't be installed, in the person's language. */
export function uploadProblem(t: (k: string, p?: Record<string, string | number>) => string, u: Extract<Uploaded, { state: 'failed' }>): string {
  return u.reason ? t(`labib.market.skills.bad.${u.reason}`) : t('labib.market.skills.failed', { name: u.fileName, bot: '', error: u.error ?? '' });
}

/** The uploaded skill's shelf: reading, why it can't be used, or the skill with its agent picker (and Replace theirs). */
export function UploadedSkill({ up, held, onClose }: { up: Uploaded; held: readonly Skill[]; onClose: () => void }) {
  const t = useT();
  const bots = useStore((s) => s.bots);
  const [replacing, setReplacing] = useState(false);
  const close = <CloseButton onClose={onClose} className="-me-2" />;
  if (up.state === 'reading') {
    return (
      <Shelf title={t('labib.market.skills.uploaded')} action={close}>
        <p className="flex items-center gap-2 py-3 text-copy text-muted"><Spinner size={14} /><bdi>{t('labib.market.skills.uploadReading', { file: up.fileName })}</bdi></p>
      </Shelf>
    );
  }
  if (up.state === 'failed') {
    return (
      <Shelf title={t('labib.market.skills.uploaded')} action={close}>
        <div className="py-3" role="alert">
          <p className="text-copy font-medium text-danger" dir="auto">{t('labib.market.skills.badTitle', { file: up.fileName })}</p>
          <p className="selectable mt-0.5 text-copy leading-snug text-danger">{uploadProblem(t, up)}</p>
        </div>
      </Shelf>
    );
  }
  const have = holders(held, up.name);
  const owners = bots.filter((b) => have.has(b.id));
  const replace = () => ui.openModal({
    kind: 'confirm', danger: true, title: t('labib.market.skills.replaceTitle', { name: up.name }),
    body: t('labib.market.skills.replaceBody', { agents: listWords(owners.map((b) => b.name)) }),
    confirmLabel: t('labib.market.skills.replace'),
    onConfirm: async () => {
      setReplacing(true);
      try {
        const saved = await rpc('skills.install', { botIds: owners.map((b) => b.id), package: { fileName: up.fileName, data: up.data }, replace: true });
        setState((s) => ({ skills: saved.reduce((list, k) => upsertBy(list, k, skillKey), s.skills) }));
        pushToast({ level: 'success', title: t('labib.market.skills.replaced', { name: up.name }) });
      } catch (e) {
        const reason = skillPackageReason(e instanceof Error ? e.message : undefined);
        pushToast({ level: 'error', title: t('labib.market.skills.badTitle', { file: up.fileName }), body: reason ? t(`labib.market.skills.bad.${reason}`) : errorMessage(e) });
      }
      setReplacing(false);
    },
  });
  return (
    <Shelf title={t('labib.market.skills.uploaded')} action={close} hint={t('labib.market.skills.uploadPick')}>
      <div className={COLUMNS}>
        {have.size ? (
          <div className="col-span-full flex flex-wrap items-center gap-x-3 gap-y-1 pb-1">
            <p className="min-w-0 flex-1 text-ui leading-snug text-warning">{t('labib.market.skills.uploadSame', { name: up.name })}</p>
            <Button size="sm" variant="secondary" disabled={replacing} onClick={replace}>{replacing ? <Spinner size={12} /> : null}{t('labib.market.skills.replace')}</Button>
          </div>
        ) : null}
        <MarketRow
          picture={<SkillTile icon={Sparkles} />} title={up.name} line={up.description || t('labib.market.skills.uploadFrom', { file: up.fileName })}
          action={<SkillAction name={up.name} title={up.name} source={{ kind: 'package', name: up.name, fileName: up.fileName, data: up.data }} held={held} removable={false} />}
        />
      </div>
    </Shelf>
  );
}
