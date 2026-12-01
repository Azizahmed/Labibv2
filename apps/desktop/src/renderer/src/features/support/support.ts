/**
 * Support. Opened from the account menu's Support, the quick switcher, Settings › About, the Help menu and the tray.
 */
import { native } from '../../lib/native';
// LABIB: support is email to Labib's own address (@labib/ui/support, from @labib/brand): no Crisp chat, which sent the
// customer's email and name to AppuBot's inbox (the owner's decision, Jadawel 1171 #25)
import { SUPPORT_EMAIL, supportMailto } from '@labib/ui/support';

export { SUPPORT_EMAIL }; // LABIB: from @labib/brand

export function emailSupport(): void {
  void native().openExternal(supportMailto()); // LABIB: the subject in the person's language
}
