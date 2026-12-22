/**
 * Chrome stops a service worker 30 seconds after its last event, and an open socket's silence counts as nothing. While
 * something needs the connection (the panel is open, a tab is shared, a sign-in waits, a reply waits to be sent) one
 * small call to the browser every 20 seconds keeps it running; with no reason left it is let go.
 */
export class Awake {
  private reasons = new Set<string>();
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(private onChange: (needed: boolean) => void = () => undefined) {}

  need(reason: string, on: boolean): void {
    const had = this.reasons.size > 0;
    if (on) this.reasons.add(reason); else this.reasons.delete(reason);
    const has = this.reasons.size > 0;
    if (has && !this.timer) this.timer = setInterval(() => { void chrome.runtime.getPlatformInfo(); }, 20_000);
    if (!has && this.timer) { clearInterval(this.timer); this.timer = null; }
    if (had !== has) this.onChange(has);
  }
  has(reason: string): boolean { return this.reasons.has(reason); }
}
