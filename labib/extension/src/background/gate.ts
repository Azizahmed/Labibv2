/**
 * The person's yes, and the only place it is kept. Nothing an agent, a page or a content script sends can answer an
 * ask: answers come in through `answer`, which the background calls for its own side panel alone.
 *
 * A site is asked about once and then allowed for this sharing, or for good (`sites`, shown and removed in the settings).
 * A sensitive step is asked about every time: `always` is not an answer to it.
 */
import type { AllowedSite, Ask, AskAnswer, SensitiveKind } from '../shared/types';
import { CodedError } from '../shared/failure';

export interface GateDeps {
  onChange(): void;
  save(sites: AllowedSite[]): void;
  /** whether the browser lets the extension into the site; asked for by the panel, in the person's own click */
  reachable(site: string): Promise<boolean>;
  now?: () => number;
  /** the person switched "all sites" on (settings): no site is asked about, each sensitive step still is */
  all?: () => boolean;
}
type NewAsk = { tabId: number; botId: string; botName: string; site: string } & ({ kind: 'site' } | { kind: 'sensitive'; what: SensitiveKind; label: string });

export class Gate {
  asks: Ask[] = [];
  private waiting = new Map<string, (a: AskAnswer) => void>();
  private n = 0;
  constructor(private o: GateDeps, public sites: AllowedSite[] = []) {}

  always(site: string): boolean { return this.o.all?.() === true || this.sites.some((s) => s.site === site); }

  forget(site: string): void {
    this.sites = this.sites.filter((s) => s.site !== site);
    this.o.save(this.sites);
    this.o.onChange();
  }

  /** Waits for the person. A stop, or the call's own end, takes the ask down and throws. */
  ask(a: NewAsk, signal: AbortSignal): Promise<AskAnswer> {
    signal.throwIfAborted();
    const ask = { ...a, id: `ask_${Date.now().toString(36)}_${++this.n}_${crypto.randomUUID().slice(0, 8)}`, createdAt: (this.o.now ?? Date.now)() } as Ask;
    return new Promise<AskAnswer>((resolve, reject) => {
      const end = () => { this.waiting.delete(ask.id); this.asks = this.asks.filter((x) => x.id !== ask.id); signal.removeEventListener('abort', stopped); this.o.onChange(); };
      const stopped = () => { end(); reject(signal.reason); };
      this.waiting.set(ask.id, (answer) => { end(); resolve(answer); });
      signal.addEventListener('abort', stopped, { once: true });
      this.asks = [...this.asks, ask];
      this.o.onChange();
    });
  }

  async answer(id: string, answer: AskAnswer): Promise<void> {
    const ask = this.asks.find((a) => a.id === id);
    if (!ask) throw new CodedError('ask_gone');
    if (answer !== 'once' && answer !== 'always' && answer !== 'deny') throw new CodedError('bad_answer');
    if (ask.kind === 'sensitive' && answer === 'always') throw new CodedError('bad_answer');
    if (ask.kind === 'site' && answer !== 'deny') {
      if (!(await this.o.reachable(ask.site))) throw new CodedError('site_blocked');
      if (answer === 'always' && !this.always(ask.site)) {
        this.sites = [...this.sites, { site: ask.site, at: (this.o.now ?? Date.now)() }];
        this.o.save(this.sites);
      }
    }
    this.waiting.get(id)?.(answer);
  }
}

export { hostPattern } from '../shared/hosts';
