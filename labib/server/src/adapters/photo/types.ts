import type { PhotoShape } from '@appubot/protocol';

/**
 * What the included photos need from whoever makes them (services/photos.ts). The provider's key is the server's own: it
 * never leaves this process, and no failure's words hold it. Failures are `PhotoError`s (labib/packages/photos http.ts).
 */
export interface PhotoAsk {
  prompt: string;
  shape?: PhotoShape;
  /** `data:` addresses of the pictures to work from */
  pictures: string[];
}
export interface PhotoProvider {
  readonly name: string;
  readonly model: string;
  /** one photo's bytes (PNG, JPEG or WebP) */
  make(ask: PhotoAsk): Promise<Buffer>;
}
