import { useEffect, useState } from 'react';
import { FOLDER_NAME_MAX } from '@appubot/protocol';
import { Button, Dialog, Input } from '../../components/ui';
import { useT } from '../../lib/i18n';
import type { Modal } from '../../lib/store';

/** A sidebar folder's name, new or changed. */
export function FolderDialog({ modal, onClose }: { modal: Extract<Modal, { kind: 'folder' }> | null; onClose: () => void }) {
  const t = useT();
  const [name, setName] = useState(modal?.name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (modal) { setName(modal.name ?? ''); setError(null); setBusy(false); }
  }, [modal]);

  if (!modal) return null;
  const save = async () => {
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    try {
      const ok = await modal.onSave(clean);
      if (ok === false) setError(t('folders.exists'));
      else onClose();
    } finally {
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={modal.name === undefined ? t('sidebar.newFolder') : t('folders.rename')}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>{t('common.cancel')}</Button>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void save()}>{t('common.save')}</Button>
        </>
      )}
    >
      <div className="flex flex-col gap-2">
        <Input
          autoFocus
          value={name}
          maxLength={FOLDER_NAME_MAX}
          placeholder={t('folders.name')}
          aria-label={t('folders.name')}
          onChange={(e) => { setName(e.target.value); setError(null); }}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void save(); } }}
        />
        {error ? <p className="text-note text-danger">{error}</p> : null}
      </div>
    </Dialog>
  );
}
