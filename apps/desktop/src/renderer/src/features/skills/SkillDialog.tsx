import { useEffect, useState } from 'react';
import { firstStrongDir } from '@appubot/chat-core'; // LABIB: SKILL.md in its own direction
import type { Skill } from '@appubot/protocol';
import { Trash2 } from '../../components/ui/icons';
import { Badge, Button, Dialog, Field, Input, MarkdownEditor, Spinner } from '../../components/ui';
import { call, confirm } from '../../lib/actions';
import { setState, upsertBy } from '../../lib/store';
import { skillKey } from './SkillsPanel';
import { t } from '../../lib/i18n'; // LABIB: the badges in the interface's language
import { iso } from '@labib/ui/appWords'; // LABIB: the dialog in the interface's language (labib.ft.sk.*)

export const SKILL_NAME_RE = /^[a-z0-9][a-z0-9-]{1,40}$/;

// LABIB: a new skill's starting text is `labib.ft.sk.template`, in the interface's language

/** View / edit a skill's SKILL.md (or write a new one). */
export function SkillDialog({ open, onClose, botId, name }: { open: boolean; onClose: () => void; botId: string; name?: string }) {
  const isNew = !name;
  const [skill, setSkill] = useState<Skill | null>(null);
  const [skillName, setSkillName] = useState('');
  const [description, setDescription] = useState('');
  const [body, setBody] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [touched, setTouched] = useState(false);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    setTouched(false);
    setSaving(false);
    setSkill(null);
    if (!name) {
      setSkillName('');
      setDescription('');
      setBody(t('labib.ft.sk.template')); // LABIB: Arabic
      setLoading(false);
      return;
    }
    setSkillName(name);
    setDescription('');
    setBody('');
    setLoading(true);
    void call('skills.get', { botId, name }, { errorTitle: t('labib.ft.sk.loadFailed') /* LABIB: Arabic */ }).then((k) => {
      if (!alive) return;
      setLoading(false);
      if (!k) return;
      setSkill(k);
      setDescription(k.description);
      setBody(k.body ?? '');
    });
    return () => { alive = false; };
  }, [open, botId, name]);

  const trimmedName = skillName.trim();
  const nameValid = SKILL_NAME_RE.test(trimmedName);
  const showNameError = isNew && touched && trimmedName.length > 0 && !nameValid;
  const canSave = nameValid && body.trim().length > 0 && !loading;

  const save = async () => {
    setTouched(true);
    if (!canSave || saving) return;
    setSaving(true);
    const saved = await call(
      'skills.save',
      { botId, name: trimmedName, description: description.trim(), body },
      { errorTitle: t('labib.ft.sk.saveFailed'), success: t(isNew ? 'labib.ft.sk.created' : 'labib.ft.sk.saved') }, // LABIB: Arabic
    );
    setSaving(false);
    if (!saved) return;
    setState((s) => ({ skills: upsertBy(s.skills, saved, skillKey) }));
    onClose();
  };

  const remove = () => {
    if (!name) return;
    // LABIB: in the interface's language
    confirm({
      title: t('labib.ft.sk.deleteTitle', { name: iso(name) }),
      body: t('labib.ft.sk.deleteBody'),
      confirmLabel: t('labib.ft.sk.deleteConfirm'),
      danger: true,
      onConfirm: async () => {
        const res = await call('skills.delete', { botId, name }, { errorTitle: t('labib.ft.sk.deleteFailed') });
        if (!res) return;
        setState((s) => ({ skills: s.skills.filter((k) => !(k.name === name && (k.botId ?? '') === botId)) }));
        onClose();
      },
    });
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={
        isNew ? t('labib.ft.sk.new') /* LABIB: Arabic */ : (
          <span className="flex items-center gap-2">
            <span className="font-mono text-[18px]">{name}</span>
            {/* LABIB: the badges in the interface's language, as the Skills tab says them */}
            {skill?.source === 'taught' ? <Badge tone="accent">{t('labib.app.skills.taught')}</Badge> : skill?.source === 'bundled' ? <Badge>{t('labib.app.skills.builtIn')}</Badge> : null}
          </span>
        )
      }
      // LABIB: in the interface's language, the path kept whole, logical margin
      description={isNew ? t('labib.ft.sk.newBody') : skill?.path ? <span dir="ltr" className="font-mono text-note select-text">{skill.path}</span> : undefined}
      footer={
        <>
          {!isNew && skill?.source !== 'bundled' ? (
            <Button variant="danger" icon={Trash2} onClick={remove} className="me-auto" disabled={loading}>{t('labib.ft.sk.delete')}</Button>
          ) : null}
          <Button variant="ghost" onClick={onClose}>{t('labib.ft.sk.cancel')}</Button>
          <Button variant="primary" loading={saving} disabled={!canSave} onClick={() => void save()}>
            {t(isNew ? 'labib.ft.sk.create' : 'labib.ft.sk.save')}
          </Button>
        </>
      }
    >
      {loading ? (
        <div className="flex h-64 items-center justify-center text-muted"><Spinner size={20} /></div>
      ) : (
        <div className="flex flex-col gap-4">
          {isNew ? (
            // LABIB: Arabic; the name is Latin, read left to right
            <Field
              label={t('labib.ft.sk.name')}
              hint={showNameError
                ? <span className="text-danger">{t('labib.ft.sk.nameError')}</span>
                : t('labib.ft.sk.nameHint')}
            >
              <Input
                autoFocus
                data-autofocus
                value={skillName}
                onChange={(e) => setSkillName(e.target.value.toLowerCase().replace(/\s+/g, '-'))}
                onBlur={() => setTouched(true)}
                placeholder="file-monthly-invoices"
                dir="ltr"
                className="font-mono text-copy"
                aria-invalid={showNameError}
                maxLength={41}
              />
            </Field>
          ) : null}
          {/* LABIB: Arabic; what is typed reads in its own direction, and so does SKILL.md (as a code view) */}
          <Field label={t('labib.ft.sk.description')} hint={t('labib.ft.sk.descriptionHint')}>
            <Input dir="auto" value={description} onChange={(e) => setDescription(e.target.value)} placeholder={t('labib.ft.sk.descriptionPlaceholder')} />
          </Field>
          <div dir={firstStrongDir(body) ?? 'ltr'} className="contents">
          <MarkdownEditor
            value={body}
            onChange={setBody}
            label="SKILL.md"
            ariaLabel="SKILL.md"
            className="max-h-[480px] min-h-[320px]"
          />
          </div>
        </div>
      )}
    </Dialog>
  );
}
