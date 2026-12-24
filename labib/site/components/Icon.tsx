import { ICONS, type IconName } from './icons';

/** one of the app's icons, decorative: the words beside it say the same. `flip` turns it round in a right-to-left page */
export function Icon({ name, size = 18, flip = false }: { name: IconName; size?: number; flip?: boolean }) {
  return <svg className={flip ? 'ic flip' : 'ic'} viewBox="0 0 24 24" width={size} height={size} fill="none" aria-hidden="true" focusable="false" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />;
}
