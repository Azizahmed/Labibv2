/**
 * The account menu (the sidebar foot's AccountButton) as it opens: no plan-and-usage row (the owner, 2026-11-28: "rm";
 * Settings › Usage shows it), Upgrade plan where there is one, and Get AppuBot for mobile opening a code to scan with
 * the App Store's and Google Play's badges.
 */
import { createElement, type ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it, vi } from 'vitest';

const cloudState: { view: unknown; supported: boolean; loading: boolean; busy: Record<string, true> } = { view: null, supported: true, loading: false, busy: {} };
vi.mock('../../features/cloud/cloudAccount', async (orig) => {
  const real = await orig<typeof import('../../features/cloud/cloudAccount')>();
  const useCloud = Object.assign(<T,>(sel: (s: typeof cloudState) => T): T => sel(cloudState), {
    getState: () => cloudState, setState: (p: Partial<typeof cloudState>) => Object.assign(cloudState, p), subscribe: () => () => {},
  });
  return { ...real, useCloud };
});

type Row = { label: string; onSelect: () => void } | 'separator';
/** every menu's rows as drawn last, by the label of its trigger */
const menus = new Map<string, Row[]>();
vi.mock('../ui', async (orig) => {
  const real = await orig<typeof import('../ui')>();
  const { createElement: h } = await import('react');
  return {
    ...real,
    // drawn open, its rows as list items, so the test reads them as the menu would show them
    Menu: ({ items, trigger }: { items: Row[]; trigger: (p: Record<string, unknown>) => ReactNode }) => {
      const t = renderToStaticMarkup(h('div', null, trigger({ onClick() {}, 'aria-haspopup': 'menu' })));
      menus.set(/aria-label="([^"]*)"/.exec(t)?.[1] ?? '', items);
      return h('ul', null, items.map((i, n) => (i === 'separator' ? h('hr', { key: n }) : h('li', { key: n }, i.label))));
    },
    Dialog: ({ open, title, description, children }: { open: boolean; title?: ReactNode; description?: ReactNode; children?: ReactNode }) =>
      (open ? h('div', { role: 'dialog' }, h('h2', null, title), h('p', null, description), children) : null),
  };
});

describe('the account menu', async () => {
  beforeAll(() => { (globalThis as { window?: unknown }).window ??= { addEventListener() {}, removeEventListener() {}, open() {} }; });
  const { mockCloudView } = await import('../../dev/mockCloud');
  const { Sidebar } = await import('./Sidebar');
  const { getState, setState } = await import('../../lib/store');
  const { PhoneAppDialog } = await import('../../features/settings/PhoneApps');
  // LABIB: Settings sits under the rail's account icon, Usage on the rail itself (the owner's call)
  const { PHONE_IN_STORES, phoneDownloadUrl } = await import('../../lib/links');
  const account = (state: Parameters<typeof mockCloudView>[0]) => {
    const view = mockCloudView(state);
    Object.assign(cloudState, { view, supported: true });
    renderToStaticMarkup(createElement(Sidebar));
    const who = view.account?.name ?? view.account?.email;
    const rows = menus.get(`${who}, Settings`) ?? menus.get('Settings');
    expect(rows).toBeTruthy();
    return rows!;
  };
  const labels = (rows: Row[]) => rows.map((r) => (r === 'separator' ? '—' : r.label));

  it('has no row for the plan and how much of it is used', () => {
    const rows = labels(account('running'));
    expect(rows).not.toContain('Pro');
    expect(rows.join(' ')).not.toMatch(/% used|Starter|Free\b/);
    expect(rows[0]).toBe('Manage plan'); // LABIB: its name since 2026-12-14 (`labib.accountMenu.upgrade`)
    expect(rows).toContain('Get Labib for mobile');
  });

  it('opens on the phone app where there is nothing to upgrade, with no line above it', () => {
    const rows = labels(account('team-member'));
    expect(rows[0]).toBe('Get Labib for mobile');
  });

  // LABIB: the rail's last icon, the avatar, has Settings and no Usage row (the owner, item 4, 2026-12-07): Usage is the
  // rail's own icon under the Marketplace, and the search finds it there
  it('has no Usage row, and Settings opens its page', () => {
    const rows = account('running');
    expect(labels(rows)).not.toContain('Usage');
    const settings = rows.find((r): r is Exclude<Row, 'separator'> => r !== 'separator' && r.label === 'Settings');
    expect(settings).toBeTruthy();
    settings!.onSelect();
    expect(getState().settingsSection).toBe('general');
    setState({ settingsSection: null });
  });

  it('opens a code to scan from Get Labib for mobile', () => {
    const row = account('running').find((r): r is Exclude<Row, 'separator'> => r !== 'separator' && r.label === 'Get Labib for mobile')!;
    setState({ modal: null });
    row.onSelect();
    expect(getState().modal).toEqual({ kind: 'phone-app' });

    const html = renderToStaticMarkup(createElement(PhoneAppDialog, { open: true, onClose() {} }));
    expect(html).toContain('Scan with your phone’s camera');
    // LABIB: Labib's phone app is in neither store yet: the code (Labib's site) and no store badges
    expect(PHONE_IN_STORES).toBe(false);
    expect(html).not.toContain('aria-label="Download on the App Store"');
    expect(html).not.toContain('aria-label="Get it on Google Play"');
    expect(phoneDownloadUrl()).toBe('https://labib.bot/en/'); // in the interface's language (English here)
  });
});
