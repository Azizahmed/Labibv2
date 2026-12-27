/** Numbers the pages promise that are set elsewhere in Labib. test/facts.test.ts reads each one's own home and fails when they part. */
export const FACTS = {
  /** the countdown before an agent sends, posts, pays or deletes, in seconds (labib/packages/outward) */
  undo: { usual: 8, min: 3, max: 30 },
  /** voice minutes a free account has, once (labib/server/src/config.ts, VOICE_FREE_SECONDS) */
  freeVoiceMinutes: 15,
  /** photos a free account has, once; a pack bought on top, and its price in SAR (labib/server/src/config.ts, PHOTO_*) */
  freePhotos: 10,
  photoPack: { photos: 100, sar: 10 },
  /** how long a cloud computer's data is kept after the plan ends (labib/server/src/config.ts, KEEP_DAYS_AFTER_END) */
  keepDays: 60,
  /** the first payment comes back when asked for within this many days (docs/legal/refunds) */
  refundDays: 14,
} as const;
