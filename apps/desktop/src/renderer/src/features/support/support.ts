/**
 * Support. Opened from the account menu's Support, the quick switcher, Settings › About, the Help menu and the tray.
 */
import { native } from '../../lib/native';
// LABIB: support is email to Labib's own address (@labib/ui/support, from @labib/brand): no Crisp chat, which sent the
// customer's email and name to AppuBot's inbox (the owner's decision, Jadawel 1171 #25)
import { SUPPORT_EMAIL, supportMailto } from '@labib/ui/support';
import { ui } from '../../lib/store'; // LABIB
import { useCloud } from '../cloud/cloudAccount'; // LABIB

export { SUPPORT_EMAIL }; // LABIB: from @labib/brand

/** LABIB: a report under the person's account (ReportDialog.tsx); signed out there is no account to answer, so an email */
export function reportProblem(): void {
  if (useCloud.getState().view?.signedIn) ui.openModal({ kind: 'report' });
  else emailSupport();
}

export function emailSupport(): void {
  void native().openExternal(supportMailto()); // LABIB: the subject in the person's language
}
