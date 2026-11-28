import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { calmConn } from './calmConn';
import type { Conn } from './conn';

const up: Conn = { phase: 'connected', route: 'relay', protocolVersion: 3 };
const retrying: Conn = { phase: 'reconnecting', route: 'relay' };

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

describe('calmConn', () => {
  it('says nothing about a drop that is over within the grace, and says the line is up only once', () => {
    const seen: Conn[] = [];
    const c = calmConn((x) => seen.push(x), 5000);
    c.push(up);
    c.push(retrying);
    vi.advanceTimersByTime(3000);
    c.push(up);
    vi.advanceTimersByTime(10_000);
    expect(seen).toEqual([up]);
  });

  it('says reconnecting once a drop outlasts the grace, and connected again when it is over', () => {
    const seen: Conn[] = [];
    const c = calmConn((x) => seen.push(x), 5000);
    c.push(up);
    c.push(retrying);
    c.push(retrying); // the client says it again on its next try: the clock is not restarted
    vi.advanceTimersByTime(4999);
    expect(seen).toEqual([up]);
    vi.advanceTimersByTime(2);
    expect(seen).toEqual([up, retrying]);
    c.push(up);
    expect(seen).toEqual([up, retrying, up]);
  });

  it('never holds back anything else: a first connect, a reconnect that follows no good line, offline, unauthorized', () => {
    const seen: Conn[] = [];
    const c = calmConn((x) => seen.push(x), 5000);
    c.push({ phase: 'finding' });
    c.push({ phase: 'connecting', route: 'relay' });
    c.push(retrying);
    c.push(up);
    c.push({ phase: 'unauthorized' });
    expect(seen.map((x) => x.phase)).toEqual(['finding', 'connecting', 'reconnecting', 'connected', 'unauthorized']);
    c.push(up);
    c.push({ phase: 'offline', code: 'no_host' });
    expect(seen.at(-1)).toEqual({ phase: 'offline', code: 'no_host' });
  });

  it('a held drop is forgotten when the link is disposed', () => {
    const seen: Conn[] = [];
    const c = calmConn((x) => seen.push(x), 5000);
    c.push(up);
    c.push(retrying);
    c.dispose();
    vi.advanceTimersByTime(10_000);
    expect(seen).toEqual([up]);
  });
});
