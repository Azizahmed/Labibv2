/** LABIB: who opens the cloud computer's screen: its owner, and on a company's computer its admins only */
import { describe, expect, it } from 'vitest';
import type { CloudAccountView } from '@appubot/protocol';
import { mayOpenScreen } from './screenAccess';

const view = (canManage: boolean) => ({ teams: [{ team: { id: 'team_1', canManage } }] }) as unknown as Pick<CloudAccountView, 'teams'>;

describe('the cloud computer’s screen', () => {
  it('is the person’s own on their own computer, known or not yet', () => {
    expect(mayOpenScreen(view(false), undefined)).toBe(true);
    expect(mayOpenScreen(null, undefined)).toBe(true);
  });
  it('is the admins’ on a company’s computer, and shut until the app knows who this is', () => {
    expect(mayOpenScreen(view(true), 'team_1')).toBe(true);
    expect(mayOpenScreen(view(false), 'team_1')).toBe(false);
    expect(mayOpenScreen(view(true), 'team_2')).toBe(false);
    expect(mayOpenScreen(null, 'team_1')).toBe(false);
  });
});
