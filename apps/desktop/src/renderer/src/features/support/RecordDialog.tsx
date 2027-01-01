/** LABIB: what agents sent, posted, paid or deleted (labib/packages/outward `OutwardRecord`), from Settings › General. */
import { useEffect, useState } from 'react';
import { t } from '@appubot/chat-core';
import { RecordList, type RecordEntry } from '@labib/ui/notices';
import { Button, Dialog } from '../../components/ui';
import { openThread } from '../../lib/actions';
import { errorMessage, rpc } from '../../lib/gateway';
import { getState, ui } from '../../lib/store';
import { SectionLoading, SettingRow, SettingsError } from '../settings/sections/shared';

export function RecordSettingRow() {
  return (
    <SettingRow title={t('labib.record.title')} description={t('labib.record.desc')}>
      <Button size="sm" variant="outline" onClick={() => ui.openModal({ kind: 'outward-record' })}>{t('labib.record.open')}</Button>
    </SettingRow>
  );
}

function Items({ onClose }: { onClose: () => void }) {
  const [items, setItems] = useState<RecordEntry[] | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const load = (): void => { setFailed(null); void rpc('outward.history').then((r) => setItems(r.items), (e: unknown) => setFailed(errorMessage(e))); };
  useEffect(load, []);
  if (failed) return <SettingsError onRetry={load}>{failed}</SettingsError>;
  if (!items) return <SectionLoading />;
  return (
    <RecordList
      items={items} botName={(id) => getState().bots.find((b) => b.id === id)?.name}
      onOpen={(e) => { onClose(); void openThread(e.threadId); }}
    />
  );
}

export function RecordDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Dialog open={open} onClose={onClose} title={t('labib.record.title')} description={t('labib.record.lead')}>
      {open ? <Items onClose={onClose} /> : null}
    </Dialog>
  );
}
