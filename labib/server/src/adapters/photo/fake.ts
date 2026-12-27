import type { PhotoAsk, PhotoProvider } from './types';

/** one grey pixel */
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mOsr6//DwAFgwJ/mWPmKwAAAABJRU5ErkJggg==', 'base64');

/** Photos for development and the tests: the same small picture each time. `failWith` makes the next ones fail as a provider would. */
export class FakePhotos implements PhotoProvider {
  readonly name = 'fake';
  readonly model = 'fake-photo';
  /** every photo asked for, in order */
  readonly asked: PhotoAsk[] = [];
  failWith: Error | null = null;
  /** resolves before each answer (tests hold several under way) */
  gate: Promise<void> | null = null;

  async make(ask: PhotoAsk): Promise<Buffer> {
    this.asked.push(ask);
    if (this.gate) await this.gate;
    if (this.failWith) throw this.failWith;
    return PNG;
  }
}
