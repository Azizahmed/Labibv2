import { describe, expect, test } from 'vitest';
import type { Workspace } from '@appubot/protocol';
import { PHONE_COPY_DEFAULTS, copyParams, copyTargets, markPaint, workspaceLabel } from './copyBot';
import { MARK_COLOURS } from '@labib/workspaces/marks';
import { translate } from './i18n';

const ws = (over: Partial<Workspace>): Workspace => ({ id: 'wstudio123', name: 'Studio', kind: 'local', mark: { colour: 4, pattern: 7 }, state: 'active', current: false, createdAt: 1, muted: false, ...over });

describe('Copy to… on the phone', () => {
  test('offers the computer’s other local workspaces open for use: not this one, an archived one or a team', () => {
    const items = [
      ws({ id: 'personal', name: 'Personal', current: true }), ws({}),
      ws({ id: 'wold000000', state: 'archived' }), ws({ id: 'wteam00000', kind: 'team' }),
    ];
    expect(copyTargets(items).map((w) => w.id)).toEqual(['wstudio123']);
    expect(copyTargets(null)).toEqual([]);
    expect(workspaceLabel({ id: 'personal', name: 'Personal' }, 'مساحة العمل الشخصية')).toBe('مساحة العمل الشخصية');
    expect(workspaceLabel({ id: 'wstudio123', name: 'Studio' }, 'x')).toBe('Studio');
  });

  test('calls the core’s own method: setup, face, memory, skills and files always; "(copy)" in the phone’s language', () => {
    const name = translate('ar', 'copy.nameIfTaken', { name: 'راسخ' });
    expect(name).toBe('راسخ (نسخة)');
    expect(copyParams(PHONE_COPY_DEFAULTS, 'bot_1', 'wstudio123', name)).toEqual({
      botId: 'bot_1', workspaceId: 'wstudio123', include: { memory: true, skills: true, files: true, routines: false, chats: false }, removeAfter: false, nameIfTaken: 'راسخ (نسخة)',
    });
    expect(copyParams({ routines: true, chats: false, removeAfter: true }, 'bot_1', 'personal', 'x')).toMatchObject({ removeAfter: true, include: { routines: true } });
  });

  test('says in one line, in both languages, that a cloud computer is copied to from the computer', () => {
    expect(translate('en', 'copy.cloudLine')).toMatch(/computer’s window/);
    expect(translate('ar', 'copy.cloudLine')).toMatch(/نافذة الكمبيوتر/);
  });

  test('draws the marks as the computer’s window does', () => {
    expect(markPaint({ colour: 4, pattern: 0 })).toMatchObject({ fill: MARK_COLOURS[4]!.fill, ink: MARK_COLOURS[4]!.ink });
    expect(markPaint({ colour: 0, pattern: 0 }).dots.filter(Boolean)).toHaveLength(4);
  });
});
