// LABIB: Labib's logo inside the app is the new brand kit's mark in every look, light and dark (@labib/ui/theme
// `LabibLogo`; the owner, wave 4, 2026-12-08: the new logo replaces the owl everywhere). AppuBot's marks (its icon's
// visor and eyes, chat-core `APP_MARK`) are its trademark and are never drawn here.
import { LabibLogo } from '@labib/ui/theme';

/** Labib's logo: the mark (Settings › About, the connecting screen, onboarding, What's new…). */
export function Logo({ size = 40, className }: { size?: number; className?: string }) {
  return <LabibLogo size={size} className={className} />;
}

/**
 * LABIB: the logo set inside whatever fill sits behind it: a team's tile wears the mark (its own sage and cream) on the
 * team's colour.
 */
export function LogoMark({ size = 40, className }: { size?: number; className?: string }) {
  return (
    <span aria-hidden className={`flex size-full items-center justify-center ${className ?? ''}`}>
      <LabibLogo size={Math.round(size * 0.66)} decorative />
    </span>
  );
}
