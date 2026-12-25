/**
 * Computers switcher sheet (AppuBot screen-07 pattern): highlighted Labib Cloud card when on a local computer,
 * paired computers with checkmark on the active one, active workspace row, and Pair / Manage actions.
 */
import { useRouter } from 'expo-router';
import { Linking, Pressable, View } from 'react-native';
import { PAIRED_COMPUTERS_MAX } from '@appubot/protocol';
import { PLAN_MONTHLY_HALALAS, sarPrice } from '@labib/brand';
import { pricingPage } from '../core/about';
import { activeComputer } from '../core/computers';
import { connLabel, routeLabel } from '../core/conn';
import { entriesOf, hasCloud, runsLine } from '../core/oneLabib';
import { PERSONAL_ID, workspaceName } from '../core/workspaces';
import { switchComputer } from '../platform/app';
import { haptics } from '../platform/haptics';
import { useApp, useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Dot, Pill } from './kit';
import { Sheet } from './Sheet';
import { useShown } from './workspaceHooks';
import { makeStyles, radius, space, useTheme } from './theme';

export function ComputersSheet({ open, onClose, onOpenWorkspaces }: {
  open: boolean;
  onClose: () => void;
  onOpenWorkspaces?: () => void;
}) {
  const router = useRouter();
  const { t, rtl, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const file = useApp((m) => m.computers);
  const conn = useApp((m) => m.conn);
  const runs = runsLine(useApp((m) => m.runs));
  const shown = useShown();
  const current = activeComputer(file);
  const withCloud = hasCloud(current);
  const full = file.computers.length >= PAIRED_COMPUTERS_MAX;
  const starterPrice = sarPrice(PLAN_MONTHLY_HALALAS.starter, 'month').display;
  const tone = conn.phase === 'connected' ? 'success' : conn.phase === 'offline' || conn.phase === 'unauthorized' || conn.phase === 'incompatible' ? 'danger' : 'attention';

  return (
    <Sheet open={open} onClose={onClose} title={t('computers.title')}>
      {!withCloud ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('cloud.card.title')}
          onPress={() => {
            haptics.tick();
            onClose();
            void Linking.openURL(pricingPage(lang));
          }}
          style={({ pressed }) => [s.cloudCard, pressed && { opacity: 0.85 }]}
        >
          <View style={s.cloudIcon}>
            <Icon name="cloud" size={20} color={c.accentStrong} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <AppText weight="semibold" tone="accentStrong">{t('cloud.card.title')}</AppText>
            <AppText size="small" tone="muted">{t('cloud.card.body')}</AppText>
          </View>
          <Pill tone="accent" label={t('cloud.card.from', { price: starterPrice })} />
        </Pressable>
      ) : null}

      <View style={s.list}>
        {entriesOf(file).map((entry) => {
          // copies of one Labib are one row, which opens whichever of them answers
          const active = entry.computers.some((x) => x.id === file.activeId);
          const name = entry.one ? t('one.name') : entry.computers[0]!.name;
          return (
            <Pressable
              key={entry.id}
              accessibilityRole="button"
              accessibilityState={{ selected: active }}
              accessibilityLabel={name}
              onPress={() => {
                haptics.tick();
                onClose();
                if (!active) void switchComputer(entry.computers[0]!.id);
              }}
              style={({ pressed }) => [s.row, active && { backgroundColor: c.surface2 }, pressed && { opacity: 0.8 }]}
            >
              <Icon name="laptop" size={20} color={active ? c.accentStrong : c.fg2} />
              <View style={{ flex: 1, gap: 1 }}>
                <AppText weight="semibold" numberOfLines={1} auto>{name}</AppText>
                {active ? (
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                    <Dot tone={tone} size={7} />
                    <AppText size="small" tone="muted" numberOfLines={1}>
                      {`${t(connLabel(conn))}${'route' in conn && conn.route ? ` · ${t(routeLabel(conn.route))}` : ''}`}
                    </AppText>
                  </View>
                ) : null}
                {active && runs ? <AppText size="small" tone="muted" numberOfLines={1}>{t(runs.key, runs.params)}</AppText> : null}
              </View>
              {active ? <Icon name="check" size={18} color={c.accentStrong} strokeWidth={2.4} /> : null}
            </Pressable>
          );
        })}

        {shown.kind !== 'none' && onOpenWorkspaces ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('ws.title')}
            onPress={() => {
              haptics.tick();
              onClose();
              onOpenWorkspaces();
            }}
            style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
          >
            <Icon name="grid" size={20} color={c.fg2} />
            <View style={{ flex: 1, gap: 1 }}>
              <AppText weight="medium">{t('ws.title')}</AppText>
              <AppText size="small" tone="muted" numberOfLines={1} auto>
                {workspaceName(shown.current, t('ws.personal'))}
                {shown.current.id !== PERSONAL_ID && shown.current.kind === 'team' ? ` · ${t('ws.kind.team')}` : ''}
              </AppText>
            </View>
            <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />
          </Pressable>
        ) : null}

        {!full ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t('computers.add')}
            onPress={() => {
              haptics.tick();
              onClose();
              router.push('/pair');
            }}
            style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
          >
            <Icon name="laptop" size={20} color={c.fg2} />
            <AppText weight="medium" style={{ flex: 1 }}>{t('computers.add')}</AppText>
            <Icon name="plus" size={18} color={c.muted} />
          </Pressable>
        ) : null}

        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('computers.manage')}
          onPress={() => {
            haptics.tick();
            onClose();
            router.push('/computers');
          }}
          style={({ pressed }) => [s.row, pressed && { backgroundColor: c.surface2 }]}
        >
          <Icon name="settings" size={20} color={c.fg2} />
          <AppText weight="medium" style={{ flex: 1 }}>{t('computers.manage')}</AppText>
          <Icon name={rtl ? 'chevron-left' : 'chevron-right'} size={18} color={c.faint} />
        </Pressable>
      </View>
    </Sheet>
  );
}

const useStyles = makeStyles((t) => ({
  cloudCard: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md,
    borderRadius: 18, backgroundColor: t.c.accentSoft, borderWidth: 1, borderColor: t.c.accent,
  },
  cloudIcon: {
    width: 38, height: 38, borderRadius: 19, backgroundColor: t.c.raised,
    alignItems: 'center', justifyContent: 'center',
  },
  list: { gap: 2 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md,
    minHeight: 54, borderRadius: radius.controlLg,
  },
}));
