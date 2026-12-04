import { Button, Dialog } from '../../components/ui';
// LABIB: #13 and #14 (Jadawel 1171): pairing a phone
import { useT } from '../../lib/i18n';
import { useThisComputer } from '../cloud/thisComputer';
import { PairingView } from './PairingView';
import { st } from './settingsWords'; // LABIB: in the interface's language

/**
 // LABIB: #13 and #14 (Jadawel 1171): pairing a phone
 * Pairing a phone: the QR (PairingView). On this computer the QR and code carry its own addresses (the Wi-Fi,
 * Tailscale, Labib Connect). While a cloud computer is on screen the QR is for THAT computer: it carries its public
 * address and its key, so the phone connects straight to it, end to end encrypted, from anywhere (Labib's phone app
 * has no account sign-in to find it by).
 */
export function PairDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const computer = useThisComputer();
  // LABIB: #13 and #14 (Jadawel 1171): pairing a phone
  const t = useT();
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={st('pairPhone') /* LABIB: in the interface's language */}
      // LABIB: #13 and #14 (Jadawel 1171): pairing a phone
      description={computer.remote ? t('labib.pair.cloud.description') : st('pair.dialogDesc')}
      footer={<Button variant="primary" data-autofocus onClick={onClose}>{st('done')}</Button>}
    >
      {/* LABIB: #13 and #14 (Jadawel 1171): pairing a phone */}
      <PairingView className="pt-2 pb-1" />
    </Dialog>
  );
}
