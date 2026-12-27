// LABIB: the whole file is Labib's (registered in docs/UPSTREAM.md)
// Dev-only: what the mock's account has left of its photos and voice minutes, one account for both mock computers.
// The mock has no payment page: what is bought is there a moment later, as after a paid checkout.
import type { CloudExtra, CloudExtras, CloudPhotoAllowance } from '@appubot/protocol';

const SAR10 = { amount: 1000, currency: 'SAR', display: 'SAR 10', interval: 'once' as const, taxInclusive: true };
const bought = { photos: 0, voice: 0 };
const renewsAt = (): number => Date.now() + 12 * 86_400_000;

export function mockPhotoAllowance(plan = true): CloudPhotoAllowance {
  const mine = plan ? { photos: 200, used: 64, renewsAt: renewsAt() } : undefined;
  return {
    available: true, remaining: (mine ? mine.photos - mine.used : 0) + 7 + bought.photos,
    free: { photos: 10, used: 3 }, ...(mine ? { plan: mine } : {}), bought: { photos: bought.photos, used: 0 }, pack: { photos: 100, price: SAR10 },
  };
}

export function mockExtras(plan = true): CloudExtras {
  const mine = plan ? { seconds: 5 * 3600, usedSeconds: 4200, renewsAt: renewsAt() } : undefined;
  return {
    photos: mockPhotoAllowance(plan),
    voice: {
      available: true, remainingSeconds: (mine ? mine.seconds - mine.usedSeconds : 0) + 520 + bought.voice,
      free: { seconds: 900, usedSeconds: 380 }, ...(mine ? { plan: mine } : {}), bought: { seconds: bought.voice, usedSeconds: 0 }, extraHour: SAR10,
    },
  };
}

export function mockBuyExtra(extra: CloudExtra): void {
  if (extra === 'photos') bought.photos += 100; else bought.voice += 3600;
}
