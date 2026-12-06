/**
 * LABIB: My tasks kept per computer between visits (keptTasks.ts): a cloud computer's list goes in its `remembered`
 * and so into its saved copy, which brings it back at the next launch while the computer wakes; this Mac's stays in
 * memory only (the window's localStorage keeps no one's tasks).
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Task } from '@appubot/protocol';

vi.mock('../../lib/native', () => ({ native: () => ({ version: 'test' }) }));
vi.mock('../../lib/macName', () => ({ macName: () => 'Test Mac' }));

import { readKeptTasks } from '@labib/ui/tasks/host';
import { setActiveComputer, setCloudGateway, type GatewayLike } from '../../lib/gateway';
import { getState, setState } from '../../lib/store';
import { restoreComputer, serializeComputer } from '../cloud/cloudCacheData';
import { useCloudLink } from '../cloud/cloudClient';
import { KEPT_TASKS_KEY, forgetMacTasks, keepTasks, keptTasks, tasksWhere } from './keptTasks';

const task = (id: string, title: string): Task => ({
  id, title, notes: '', status: 'todo', priority: 'normal', assignee: { kind: 'person' }, shared: false, blockedBy: [],
  source: { kind: 'person' }, suggested: [], createdAt: 1, updatedAt: 1,
});
const fakeCloud = { state: 'connected', snapshot: null, connect() {}, close() {}, call: async () => ({}), onAny: () => () => {}, onState: () => () => {}, fileUrl: () => '' } as unknown as GatewayLike;

afterEach(() => {
  setActiveComputer('local');
  setCloudGateway(null);
  useCloudLink.setState({ team: undefined });
  setState({ remembered: {} });
  forgetMacTasks();
});

describe('My tasks kept per computer', () => {
  it('this Mac’s list stays in memory, out of `remembered` (and so out of localStorage)', () => {
    expect(tasksWhere()).toBe('local');
    expect(keptTasks()).toBeNull();
    const k = { items: [task('t_mac1', 'On this Mac')], sync: null };
    keepTasks(k);
    expect(keptTasks()).toEqual(k);
    expect(getState().remembered[KEPT_TASKS_KEY]).toBeUndefined();
  });

  it('a cloud computer’s list goes in its saved copy and comes back from it', () => {
    setCloudGateway(fakeCloud);
    setActiveComputer('cloud');
    expect(tasksWhere()).toBe('cloud:');
    const k = { items: [task('t_cloud1', 'Renew the Istimara')], sync: { app: 'googlecalendar', apps: [{ slug: 'googlecalendar', name: 'Google Calendar' }] } };
    keepTasks(k);
    expect(keptTasks()).toEqual(k);
    // the copy written for this computer carries it, and a launch that restores the copy shows it
    const restored = restoreComputer(serializeComputer(getState(), []));
    expect(readKeptTasks(restored?.state.remembered?.[KEPT_TASKS_KEY]?.value)).toEqual(k);
  });

  it('a team’s cloud computer is a computer of its own', () => {
    setCloudGateway(fakeCloud);
    setActiveComputer('cloud');
    useCloudLink.setState({ team: 'tm_1' });
    expect(tasksWhere()).toBe('cloud:tm_1');
  });

  it('a list too big for the copy is not kept', () => {
    setCloudGateway(fakeCloud);
    setActiveComputer('cloud');
    const huge = Array.from({ length: 300 }, (_, i) => ({ ...task(`t_${i}`, `Task ${i}`), notes: 'x'.repeat(3990) }));
    keepTasks({ items: huge, sync: null });
    expect(getState().remembered[KEPT_TASKS_KEY]).toBeUndefined();
  });
});
