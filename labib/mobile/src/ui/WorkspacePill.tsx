/**
 * The workspace switcher at the top of the main screens (2D): a pill under the tab's title with the workspace's mark,
 * its name and a chevron, beside the computer's pill on Threads. A tap opens the sheet (WorkspaceSheet.tsx). While the
 * computer moves to another workspace it says "Switching to {name}…" until the computer comes back on its new run.
 * A computer with no workspaces to show (an older one, a phone that can only look) shows nothing here.
 */
import { useState, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import { workspaceName } from '../core/workspaces';
import { haptics } from '../platform/haptics';
import { useApp, useWords } from './hooks';
import { Icon } from './Icon';
import { AppText } from './kit';
import { MarkTile } from './MarkTile';
import { useShown } from './workspaceHooks';
import { WorkspaceSheet } from './WorkspaceSheet';
import { makeStyles, radius, space, useTheme } from './theme';

export function WorkspacePill() {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const shown = useShown();
  const switching = useApp((m) => m.workspaces.switching);
  const [open, setOpen] = useState(false);
  if (shown.kind === 'none' && !switching) return null;
  const name = shown.kind === 'none' ? '' : workspaceName(shown.current, t('ws.personal'));
  const label = switching ? t('ws.switching', { name: switching.name }) : name;
  return (
    <>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={switching ? label : t('ws.pill', { name })}
        accessibilityState={{ busy: !!switching, disabled: !!switching }}
        onPress={switching ? undefined : () => { haptics.tick(); setOpen(true); }}
        hitSlop={8}
        style={({ pressed }) => [s.pill, pressed && { opacity: 0.7 }]}
      >
        {switching ? <ActivityIndicator size="small" color={c.muted} /> : shown.kind !== 'none' ? <MarkTile mark={shown.current.mark} size={18} /> : null}
        <AppText size="small" weight="medium" tone="fg2" numberOfLines={1} auto style={{ flexShrink: 1 }}>{label}</AppText>
        {switching ? null : <Icon name="chevron-down" size={14} color={c.muted} />}
      </Pressable>
      <WorkspaceSheet open={open} onClose={() => setOpen(false)} />
    </>
  );
}

/**
 * The row under a tab's title: the workspace's pill, after the computer's own pill when `leading` is given (Threads),
 * and while switching, one line on what is happening. Nothing at all when there is nothing to show.
 */
export function WorkspaceBar({ leading }: { leading?: ReactNode }) {
  const { t } = useWords();
  const s = useStyles();
  const shown = useShown();
  const switching = useApp((m) => m.workspaces.switching);
  if (!leading && shown.kind === 'none' && !switching) return null;
  return (
    <View style={s.bar}>
      <View style={s.pills}>
        {leading ? <View style={{ flexShrink: 1 }}>{leading}</View> : null}
        <View style={{ flexShrink: 1 }}><WorkspacePill /></View>
      </View>
      {switching ? <AppText size="note" tone="muted">{t('ws.switchingHint')}</AppText> : null}
    </View>
  );
}

const useStyles = makeStyles((t) => ({
  pill: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: space.md, minHeight: 32, borderRadius: radius.pill, backgroundColor: t.c.surface2, maxWidth: '100%' },
  bar: { paddingHorizontal: space.lg, marginTop: -space.sm, marginBottom: space.sm, gap: space.xs },
  pills: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
}));
