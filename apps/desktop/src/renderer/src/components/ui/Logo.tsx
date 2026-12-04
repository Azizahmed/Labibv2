// LABIB: Labib's logo inside the app follows the look picked in Settings › Appearance (@labib/ui/theme `ThemedLogo`): the
// Labib theme's mark, or the original look's owl. The app icon is the mark for everyone (the owner, 2026-12-04). AppuBot's
// marks (its icon's visor and eyes, chat-core `APP_MARK`) are its trademark and are no longer drawn here.
import { ThemedLogo } from '@labib/ui/theme';
import owlTile from '../../assets/app-icon.png';
import owl from '../../assets/labib-owl.png';

/** Labib's logo: the mark (Labib theme) or the owl's tile (the original look, labib/packages/brand logo-original-512.png). */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  return <ThemedLogo size={size} original={owlTile} className={className} />;
}

/**
 * LABIB: the logo alone, set inside whatever fill sits behind it: a team's tile wears it on the team's colour. The mark
 * (Labib theme) carries its own sage and cream; the original look's owl stands without its navy tile.
 */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={`flex size-full items-center justify-center ${className ?? ''}`}>
      <ThemedLogo size={Math.round(size * 0.66)} original={owl} decorative />
    </span>
  );
}
