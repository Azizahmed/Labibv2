/**
 * LABIB, dev-only: the preview's dashboards (feedback 2026-12-29 #5): two with cards and an empty one, kept while the page
 * is open: new ones, names, moves, sizes and deletions all hold and say so (`dashboard.updated`).
 *   ?dash=none   opens with none at all (the empty list)
 * From the page's console, `mockAgentBoard('Name')` is an agent making one, as after a message from the list's chat.
 */
import { moveInOrder, type Dashboard, type DashboardBoard, type DashboardCard } from '@appubot/protocol';
import { GatewayError } from '../lib/gateway';
import type { MockGateway } from './MockGateway';
import type { Handlers } from './mockHandlers';

const DAY = 86_400_000;

function seed(): Dashboard {
  if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('dash') === 'none') return { cards: [], boards: [] };
  const now = Date.now();
  const months = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const card = (boardId: string, id: string, ago: number) => ({ boardId, id, botId: 'bot_ledger', updatedAt: now - ago * DAY });
  const cards: DashboardCard[] = [
    { ...card('default', 'crd_sales', 1), kind: 'number', title: 'Sales today', w: 1, h: 1, data: { value: 18_420, unit: 'SAR', change: '+12%', trend: 'up', spark: [9, 11, 10, 14, 13, 18] } },
    { ...card('default', 'crd_orders', 1), kind: 'number', title: 'Orders', w: 1, h: 1, data: { value: 96, change: '-3', trend: 'down', caption: 'Seven are waiting' } },
    { ...card('default', 'crd_goal', 1), kind: 'gauge', title: 'Month’s goal', w: 2, h: 2, data: { value: 72, unit: '%', label: 'of 400,000', tone: 'ok' } },
    { ...card('default', 'crd_trend', 2), kind: 'chart', title: 'Sales by month', w: 2, h: 2, data: { type: 'bar', labels: months, series: [{ name: 'Riyadh', values: [120, 140, 155, 150, 180, 210] }, { name: 'Jeddah', values: [80, 85, 95, 110, 108, 130] }] } },
    { ...card('default', 'crd_calc', 3), kind: 'app', title: 'VAT calculator', w: 2, h: 2, data: { html: '<p>Calculator</p>' } },
    { ...card('dsh_team', 'crd_todo', 4), kind: 'list', title: 'This week', w: 2, h: 2, data: { items: [{ text: 'Send the offers', done: true }, { text: 'Call the printer', meta: 'Sunday', tone: 'warn' }, { text: 'Book the hall', meta: 'Tuesday' }] } },
    { ...card('dsh_team', 'crd_note', 5), kind: 'note', title: 'Reminder', w: 2, h: 1, data: { text: 'The office is closed on Thursday.' } },
    { ...card('dsh_team', 'crd_steps', 5), kind: 'progress', title: 'Launch', w: 2, h: 2, data: { items: [{ label: 'Website', value: 90, tone: 'ok' }, { label: 'Store', value: 45, tone: 'warn' }] } },
  ];
  const boards: DashboardBoard[] = [{ id: 'default', name: 'Dashboard' }, { id: 'dsh_team', name: 'متابعة الفريق', createdAt: now - 9 * DAY }, { id: 'dsh_empty', name: 'Ideas', createdAt: now - 20 * DAY }];
  return { cards, boards };
}

let state: Dashboard | undefined;
const now = (): Dashboard => (state ??= seed());

/** the name of a dashboard a link shares, or undefined when it is gone */
export const mockBoard = (id: string): DashboardBoard | undefined => now().boards?.find((b) => b.id === id);

export function createDashboardHandlers(g: MockGateway, dropLink: (boardId: string) => void): Pick<Handlers,
  'dashboard.get' | 'dashboard.move' | 'dashboard.resize' | 'dashboard.remove' | 'dashboard.restore' | 'dashboard.refresh' | 'dashboard.allow' | 'dashboard.deny' | 'dashboard.allowNetwork' | 'dashboard.denyNetwork'
  | 'dashboard.createBoard' | 'dashboard.renameBoard' | 'dashboard.deleteBoard' | 'agent.dashboard.list' | 'agent.dashboard.set' | 'agent.dashboard.remove' | 'agent.dashboard.createBoard'> {
  const put = (next: Partial<Dashboard>): Dashboard => {
    const d: Dashboard = { ...now(), ...next };
    state = d;
    g.emit('dashboard.updated', d);
    return d;
  };
  const same = () => now();
  const make = (name: string): DashboardBoard => {
    const board = { id: `dsh_${Date.now().toString(36)}`, name, createdAt: Date.now() };
    put({ boards: [...(now().boards ?? []), board] });
    return board;
  };
  if (typeof window !== 'undefined') (window as unknown as { mockAgentBoard: (name: string) => string }).mockAgentBoard = (name) => make(name).id;
  return {
    'dashboard.get': same, 'dashboard.refresh': same, 'dashboard.allow': same, 'dashboard.deny': same, 'dashboard.allowNetwork': same, 'dashboard.denyNetwork': same, 'dashboard.restore': same,
    'dashboard.move': (p) => {
      const order = moveInOrder(now().cards.map((c) => c.id), p.id, p.before);
      return put({ cards: order.map((id) => now().cards.find((c) => c.id === id)!) });
    },
    'dashboard.resize': (p) => put({ cards: now().cards.map((c) => (c.id === p.id ? { ...c, w: p.w, h: p.h } : c)) }),
    'dashboard.remove': (p) => put({ cards: now().cards.filter((c) => c.id !== p.id) }),
    'dashboard.createBoard': (p) => { const board = make(p.name); return { board, dashboard: now() }; },
    'dashboard.renameBoard': (p) => put({ boards: now().boards!.map((b) => (b.id === p.id ? { ...b, name: p.name } : b)) }),
    'dashboard.deleteBoard': (p) => {
      if (!mockBoard(p.id)) throw new GatewayError('not_found', 'Dashboard not found');
      dropLink(p.id);
      const first = now().boards![0]!.id;
      return put({ boards: now().boards!.filter((b) => b.id !== p.id), cards: now().cards.filter((c) => (c.boardId ?? first) !== p.id) });
    },
    'agent.dashboard.list': () => ({ text: 'No cards yet.' }),
    'agent.dashboard.set': () => ({ id: 'card_1', text: 'Saved card.' }),
    'agent.dashboard.remove': () => ({ text: 'Removed card.' }),
    'agent.dashboard.createBoard': (p) => { const b = make(p.name); return { id: b.id, text: `Created the dashboard “${b.name}”.` }; },
  };
}
