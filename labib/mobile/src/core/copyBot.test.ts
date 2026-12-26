import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { Workspace } from '@appubot/protocol';
import * as copyBot from './copyBot';
import { PHONE_COPY_DEFAULTS, copyParams, copyTargets, workspaceLabel } from './copyBot';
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
    expect(translate('ar', 'copy.cloudLine')).toMatch(/لبيب على الكمبيوتر/);
  });

  test('shows a workspace by its name alone, with no mark, wherever one appears (finding #75)', () => {
    const root = join(__dirname, '..', '..');
    expect(existsSync(join(root, 'src/ui/MarkTile.tsx'))).toBe(false);
    expect(copyBot).not.toHaveProperty('markPaint');
    for (const f of ['src/ui/WorkspacePill.tsx', 'src/ui/WorkspaceSheet.tsx', 'src/ui/BotActionsSheet.tsx', 'app/(tabs)/settings.tsx']) {
      const text = readFileSync(join(root, f), 'utf8');
      expect(text, f).not.toMatch(/MarkTile|markPaint|markLabel|ws\.colour\.|ws\.shuffle/);
    }
    // the colour names, Shuffle and the "Mark" row are gone in both languages; a full computer still says why
    expect(translate('en', 'ws.mark.full')).toMatch(/as many workspaces/);
    expect(translate('ar', 'ws.mark.full')).toMatch(/مساحات العمل/);
    expect(translate('en', 'ws.error.mark_taken')).not.toMatch(/Shuffle|mark/);
    expect(translate('ar', 'ws.error.mark_taken')).not.toMatch(/عشوائي|الشارة/);
  });
});
