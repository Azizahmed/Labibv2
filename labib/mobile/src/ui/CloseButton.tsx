/**
 * The phone's one close control, the desktop's `@labib/ui` CloseButton at a phone's size: a round ✕ on the quiet
 * surface, named "Close" / "إغلاق". Every sheet and full-screen viewer closes with it (and with Back, or a tap on the
 * dim), at its top end corner; nothing else beside it says Close or Cancel.
 */
import { useWords } from './hooks';
import { IconButton } from './kit';

export function CloseButton({ onClose, label, disabled }: { onClose: () => void; label?: string; disabled?: boolean }) {
  const { t } = useWords();
  return <IconButton icon="x" label={label ?? t('common.close')} onPress={onClose} size={36} disabled={disabled} />;
}
