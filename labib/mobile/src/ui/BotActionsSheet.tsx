/**
 * A long press on a bot (Threads, the Team grid): its actions in a sheet, Bot settings and Copy to… (6B). Copy to… lists
 * the computer's other workspaces, each with its mark, and copies the bot with the core's own `bots.copyToWorkspace`, the
 * same call the computer's window makes: it waits in that workspace and arrives when it next opens. Copying to a cloud
 * computer stays on the computer's window, which alone carries a bot between computers: one line says so.
 */
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import Svg, { Circle, Rect } from 'react-native-svg';
import type { Bot, Workspace } from '@appubot/protocol';
import { activeComputer } from '../core/computers';
import { PHONE_COPY_DEFAULTS, copyParams, copyTargets, markPaint, workspaceLabel, type PhoneCopyChoices } from '../core/copyBot';
import { callComputer } from '../platform/app';
import { haptics } from '../platform/haptics';
import { canChange } from '../platform/team';
import { BotFace } from './BotFace';
import { useApp, useWords } from './hooks';
import { Icon } from './Icon';
import { AppText, Button, Switch } from './kit';
import { Sheet } from './Sheet';
import { makeStyles, radius, space, useTheme } from './theme';

/** a workspace's mark: its colour, its pattern's dots (a picture: the same in both directions) */
export function MarkTile({ mark, size = 28 }: { mark: { colour: number; pattern: number }; size?: number }) {
  const { fill, dots } = markPaint(mark);
  const cell = size / 3;
  return (
    <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
      <Rect width={size} height={size} rx={size * 0.28} fill={fill} />
      {dots.map((on, i) => (on ? <Circle key={i} cx={cell * (i % 3) + cell / 2} cy={cell * Math.floor(i / 3) + cell / 2} r={cell * 0.22} fill="#ffffff" fillOpacity={0.92} /> : null))}
    </Svg>
  );
}

type Stage = 'actions' | 'copy' | 'done';

export function BotActionsSheet({ bot, onClose, onSettings }: { bot: Bot | null; onClose: () => void; onSettings: (id: string) => void }) {
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const computer = useApp((m) => activeComputer(m.computers)?.name ?? '');
  const allowed = useApp(canChange);
  const [stage, setStage] = useState<Stage>('actions');
  const [targets, setTargets] = useState<Workspace[] | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const [choices, setChoices] = useState<PhoneCopyChoices>({ ...PHONE_COPY_DEFAULTS });
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const [done, setDone] = useState<{ workspace: Workspace; removed: boolean } | null>(null);

  useEffect(() => {
    setStage('actions'); setTargets(null); setPicked(null); setChoices({ ...PHONE_COPY_DEFAULTS }); setBusy(false); setFailed(''); setDone(null);
  }, [bot?.id]);

  const openCopy = () => {
    setStage('copy');
    // a computer without workspaces (a cloud computer, an older one) answers `unavailable`: no other workspace to offer
    void callComputer('workspaces.list', {}, { timeoutMs: 15_000 }).then((r) => {
      const list = copyTargets(r.items);
      setTargets(list);
      setPicked(list[0]?.id ?? null);
    }, () => setTargets([]));
  };

  const copy = async () => {
    if (!bot || !picked) return;
    setBusy(true);
    setFailed('');
    try {
      const r = await callComputer('bots.copyToWorkspace', copyParams(choices, bot.id, picked, t('copy.nameIfTaken', { name: bot.name })), { timeoutMs: 10 * 60_000 });
      haptics.success();
      setDone(r);
      setStage('done');
    } catch (e) {
      setFailed(t('copy.failed', { reason: e instanceof Error ? e.message : String(e) }));
    } finally {
      setBusy(false);
    }
  };

  const personal = t('copy.personal');
  const title = !bot ? '' : stage === 'actions' ? bot.name : stage === 'done' ? bot.name : t(choices.removeAfter ? 'copy.moveTitle' : 'copy.title', { name: bot.name });
  return (
    <Sheet open={!!bot} onClose={() => { if (!busy) onClose(); }} title={title}>
      {bot && stage === 'actions' ? (
        <View style={{ gap: space.xs }}>
          <Pressable accessibilityRole="button" accessibilityLabel={t('copy.settings')} onPress={() => { haptics.tick(); onClose(); onSettings(bot.id); }} style={({ pressed }) => [s.action, pressed && { backgroundColor: c.surface2 }]}>
            <Icon name="gear" size={20} color={c.fg2} />
            <AppText weight="medium" style={{ flex: 1 }}>{t('copy.settings')}</AppText>
          </Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel={t('copy.menu')} onPress={() => { haptics.tick(); openCopy(); }} style={({ pressed }) => [s.action, pressed && { backgroundColor: c.surface2 }]}>
            <Icon name="file" size={20} color={c.fg2} />
            <AppText weight="medium" style={{ flex: 1 }}>{t('copy.menu')}</AppText>
          </Pressable>
        </View>
      ) : null}

      {bot && stage === 'copy' ? (
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <BotFace bot={bot} size={40} />
            <AppText size="small" tone="muted" style={{ flex: 1 }}>{t('copy.to', { computer })}</AppText>
          </View>
          {!allowed ? <AppText size="small" tone="muted">{t('copy.viewOnly')}</AppText> : targets === null ? <ActivityIndicator color={c.muted} /> : targets.length === 0 ? (
            <AppText size="small" tone="muted">{t('copy.none', { computer })}</AppText>
          ) : (
            <View style={{ gap: space.xs }}>
              {targets.map((w) => {
                const on = picked === w.id;
                return (
                  <Pressable key={w.id} accessibilityRole="radio" accessibilityState={{ checked: on }} accessibilityLabel={workspaceLabel(w, personal)} disabled={busy} onPress={() => { haptics.tick(); setPicked(w.id); }} style={({ pressed }) => [s.pick, on && { borderColor: c.accent, backgroundColor: c.accentSoft }, pressed && { opacity: 0.8 }]}>
                    <MarkTile mark={w.mark} />
                    <AppText weight="semibold" auto numberOfLines={1} style={{ flex: 1 }}>{workspaceLabel(w, personal)}</AppText>
                    {on ? <Icon name="check" size={18} color={c.accentStrong} strokeWidth={2.4} /> : null}
                  </Pressable>
                );
              })}
            </View>
          )}
          {allowed && targets?.length ? (
            <View style={{ gap: space.sm }}>
              <AppText size="note" tone="muted">{t('copy.goes')}</AppText>
              {(['routines', 'chats', 'removeAfter'] as const).map((k) => (
                <View key={k} style={s.toggle}>
                  <AppText style={{ flex: 1 }}>{t(`copy.${k}`)}</AppText>
                  <Switch value={choices[k]} disabled={busy} label={t(`copy.${k}`)} onValueChange={(v) => setChoices((x) => ({ ...x, [k]: v }))} />
                </View>
              ))}
              <Button label={t(choices.removeAfter ? 'copy.move' : 'copy.copy')} onPress={() => { void copy(); }} busy={busy} disabled={busy || !picked} />
            </View>
          ) : null}
          {failed ? <AppText size="small" tone="danger">{failed}</AppText> : null}
          <AppText size="note" tone="faint">{t('copy.cloudLine')}</AppText>
        </View>
      ) : null}

      {bot && stage === 'done' && done ? (
        <View style={{ gap: space.md }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: space.md }}>
            <MarkTile mark={done.workspace.mark} />
            <AppText style={{ flex: 1 }}>{t(done.removed ? 'copy.doneMove' : 'copy.done', { workspace: workspaceLabel(done.workspace, personal) })}</AppText>
          </View>
          <Button label={t('common.done')} onPress={onClose} />
        </View>
      ) : null}
    </Sheet>
  );
}

const useStyles = makeStyles((t) => ({
  action: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, minHeight: 52, borderRadius: radius.card },
  pick: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, minHeight: 52, borderRadius: radius.card, borderWidth: 1, borderColor: t.c.hairline },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 40 },
}));
