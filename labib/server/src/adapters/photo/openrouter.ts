import { SERVICES } from '@labib/photos/services';
import type { PhotoAsk, PhotoProvider } from './types';

/** within what a proxy in front of this server waits for an answer; a photo takes a few seconds to half a minute */
const TIMEOUT_MS = 90_000;

/** Photos through OpenRouter with Labib's own key: the same calls the app makes with a person's key (labib/packages/photos). */
export class OpenRouterPhotos implements PhotoProvider {
  readonly name = 'OpenRouter';
  readonly model: string;
  constructor(private o: { apiKey: string; model: string; fetch?: typeof fetch }) { this.model = o.model; }

  make(ask: PhotoAsk): Promise<Buffer> {
    return SERVICES.openrouter.make({ key: this.o.apiKey, fetch: this.o.fetch ?? fetch, timeoutMs: TIMEOUT_MS }, { model: this.model, ...ask });
  }
}
