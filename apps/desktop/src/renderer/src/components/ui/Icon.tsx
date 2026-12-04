import { cn } from './cn';
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, type IconComponent } from './icons';

// LABIB: an arrow or chevron that says forward or back points the way the page reads (right to left in Arabic); a
// disclosure chevron that turns down when open turns the other way there (`rtl:-rotate-90`)
const SIDEWAYS = new Set<IconComponent>([ArrowRight, ArrowLeft, ChevronRight, ChevronLeft]);
export const turnsInRtl = (icon: IconComponent): boolean => SIDEWAYS.has(icon);

export function Icon({ icon: C, size = 18, strokeWidth, className }: { icon: IconComponent; size?: number; strokeWidth?: number; className?: string }) {
  return <C size={size} strokeWidth={strokeWidth} className={cn('shrink-0', SIDEWAYS.has(C) && 'rtl:-scale-x-100', className)} aria-hidden />; // LABIB: Arabic
}
