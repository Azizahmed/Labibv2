/**
 * My tasks («مهامي») on the phone: the desktop's list in its three groups (To do, In progress, Done), which fold and show
 * their counts, subtasks under their task; add a task, tick one off, set it To do, In progress or Done from its status
 * action (the ⋯ on its row, or a long press: a sheet of the three), and Keep or Dismiss one a bot captured. The
 * Schedule stays on the computer for now. Pull down to read the list again. The list last seen on this computer (kept
 * after the app is closed: src/core/tasksKept.ts) shows at once with a quiet "Updating…" while the computer answers;
 * before any list, "Loading your tasks…". A switch at the top turns to Notes
 * («الملاحظات», src/ui/NotesList.tsx), read from the computer only once the person turns to them.
 */
import { useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, SectionList, View } from 'react-native';
import type { Task, TaskStatus } from '@appubot/protocol';
import { shownRoster } from '../../src/core/rosterKept';
import { dayKey, dueLabel, dueNowCount, statusChange, statusChoices, taskSections, tasksWaiting, type TaskLine } from '../../src/core/tasks';
import { addPhoneTask, changePhoneTask, loadTasks } from '../../src/platform/app';
import { haptics } from '../../src/platform/haptics';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { Icon } from '../../src/ui/Icon';
import { AppText, Button, Empty, Field, Header, Screen } from '../../src/ui/kit';
import { LocalFilesList } from '../../src/ui/LocalFilesList';
import { MeetingsList } from '../../src/ui/MeetingsList';
import { Segmented } from '../../src/ui/Segmented';
import { StatusStrip } from '../../src/ui/StatusStrip';
import { WorkspaceBar } from '../../src/ui/WorkspacePill';
import { NotesList } from '../../src/ui/NotesList';
import { Sheet } from '../../src/ui/Sheet';
import { makeStyles, space, useTheme } from '../../src/ui/theme';

const PRIORITY_INK = { urgent: '#e5484d', high: '#f5a524', normal: '#3e63dd', low: '#8b8d98' } as const;
const STATUS_INK = { todo: '#7c7f88', in_progress: '#1e88f5', done: '#24a36a' } as const;

export default function Tasks() {
  const { t, tn, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const tasks = useApp((m) => m.tasks);
  const bots = useApp((m) => shownRoster(m).bots);
  const [folded, setFolded] = useState<TaskStatus[]>([]);
  const [draft, setDraft] = useState('');
  const [failed, setFailed] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [side, setSide] = useState<'tasks' | 'notes' | 'meetings' | 'files'>('tasks');
  /** the task whose status sheet is open */
  const [stating, setStating] = useState<Task | null>(null);
  const today = dayKey(new Date());
  const due = dueNowCount(tasks.items, today);
  const sections = useMemo(() => (tasks.items.length ? taskSections(tasks.items) : []).map((x) => ({ ...x, data: folded.includes(x.status) ? [] : x.lines, count: x.lines.length })), [tasks.items, folded]);
  const words = { today: t('tasks.today'), tomorrow: t('tasks.tomorrow'), yesterday: t('tasks.yesterday') };
  const waiting = tasksWaiting(tasks);

  const add = async () => {
    const title = draft.trim();
    if (!title) return;
    setDraft('');
    const ok = await addPhoneTask(title);
    if (!ok) { setDraft(title); setFailed(true); }
  };
  const change = async (id: string, patch: Parameters<typeof changePhoneTask>[1]) => {
    haptics.tick();
    setFailed(!(await changePhoneTask(id, patch)));
  };

  const row = ({ item }: { item: TaskLine }) => {
    const task: Task = item.task;
    const done = task.status === 'done';
    const label = dueLabel(task, today, lang, words);
    const mine = task.assignee.kind === 'bot' ? bots.find((b) => b.id === task.assignee.id) : undefined;
    const captor = task.source.kind === 'bot' ? bots.find((b) => b.id === task.source.id) : undefined;
    return (
      <View style={[s.row, { paddingStart: space.md + item.depth * 26 }]}>
        <Pressable
          accessibilityRole="checkbox" accessibilityState={{ checked: done }} hitSlop={10}
          accessibilityLabel={done ? t('tasks.markOpen', { title: task.title }) : t('tasks.markDone', { title: task.title })}
          onPress={() => void change(task.id, { status: done ? 'todo' : 'done' })}
          style={[s.check, done ? { backgroundColor: STATUS_INK.done, borderColor: STATUS_INK.done } : { borderColor: task.review === 'pending' ? c.attention : task.status === 'in_progress' ? STATUS_INK.in_progress : c.faint, borderStyle: task.status === 'todo' ? 'dashed' : 'solid' }]}
        >
          {done ? <Icon name="check" size={13} color="#fff" strokeWidth={3} /> : null}
        </Pressable>
        <Pressable style={{ flex: 1, gap: 3 }} onLongPress={() => { haptics.tick(); setStating(task); }} delayLongPress={350} accessible={false}>
          <AppText auto weight="medium" numberOfLines={2} style={done ? { color: c.muted, textDecorationLine: 'line-through' } : undefined}>{task.title}</AppText>
          <View style={s.meta}>
            <Icon name="flag" size={12} color={PRIORITY_INK[task.priority]} filled />
            <AppText size="note" tone="muted">{t(`tasks.priority.${task.priority}`)}</AppText>
            {label ? <AppText size="note" weight={label.overdue ? 'semibold' : 'regular'} style={{ color: label.overdue ? c.danger : c.muted }}>· {label.text}</AppText> : null}
            {item.subtasks ? <AppText size="note" tone="muted">· {tn('tasks.subtasks', item.subtasks)}</AppText> : null}
            {item.blocked ? <AppText size="note" style={{ color: c.danger }}>· {tn('tasks.blocked', item.blocked)}</AppText> : null}
            {mine ? <AppText size="note" tone="muted" numberOfLines={1}>· {t('tasks.byBot', { bot: mine.name })}</AppText> : null}
          </View>
          {task.status === 'in_progress' ? (
            <View style={s.meta}>
              <Icon name="clock" size={12} color={STATUS_INK.in_progress} />
              <AppText size="note" weight="medium" style={{ color: STATUS_INK.in_progress }}>{t('tasks.status.in_progress')}</AppText>
            </View>
          ) : null}
          {task.source.kind === 'bot' ? (
            <View style={s.captured}>
              {captor ? <BotFace bot={captor} size={16} /> : null}
              <AppText size="note" tone="muted" numberOfLines={1} style={{ flexShrink: 1 }}>{t('tasks.capturedBy', { bot: captor?.name ?? t('tasks.aBot') })}</AppText>
              {task.review === 'pending' ? (
                <View style={s.review}>
                  <Button size="sm" label={t('tasks.keep')} onPress={() => void change(task.id, { review: 'kept' })} />
                  <Button size="sm" variant="secondary" label={t('tasks.dismiss')} onPress={() => void change(task.id, { review: 'dismissed' })} />
                </View>
              ) : null}
            </View>
          ) : null}
        </Pressable>
        {mine ? <BotFace bot={mine} size={26} /> : null}
        <Pressable
          accessibilityRole="button" hitSlop={10} onPress={() => { haptics.tick(); setStating(task); }} style={s.more}
          accessibilityLabel={t('tasks.setStatus', { title: task.title, status: t(`tasks.status.${task.status}`) })}
        >
          <Icon name="more" size={18} color={c.muted} strokeWidth={2.4} />
        </Pressable>
      </View>
    );
  };

  return (
    <Screen>
      <Header back title={side === 'notes' ? t('notes.title') : side === 'meetings' ? t('meetings.title') : side === 'files' ? t('files.title') : t('tasks.title')} subtitle={side === 'tasks' && due ? tn('tasks.due', due) : undefined} />
      <WorkspaceBar />
      <StatusStrip />
      {/* Tasks | Notes | Meetings | Files in the app's one bar (ui/Segmented, wave 4): Files opens cached local files instantly offline */}
      <View style={s.switch}>
        <Segmented kind="tabs" label={t('notes.switch')} value={side} onChange={setSide}
          items={[{ id: 'tasks', label: t('tasks.title') }, { id: 'notes', label: t('notes.tab') }, { id: 'meetings', label: t('meetings.tab') }, { id: 'files', label: t('files.tab') }]} />
      </View>
      {side === 'files' ? <LocalFilesList /> : side === 'notes' ? <NotesList /> : side === 'meetings' ? <MeetingsList /> : tasks.unavailable ? <Empty icon="tasks" title={t('tasks.title')} body={t('tasks.unavailable')} /> : (
        <SectionList showsVerticalScrollIndicator={false}
          sections={sections}
          keyExtractor={(x) => x.task.id}
          stickySectionHeadersEnabled={false}
          contentContainerStyle={{ paddingBottom: space.xl, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => { setPulling(true); void loadTasks().finally(() => setPulling(false)); }} colors={[c.accent]} tintColor={c.accent} progressBackgroundColor={c.raised} />}
          ListHeaderComponent={(
            <View>
              <View style={s.add}>
                <Field value={draft} onChangeText={(v) => { setDraft(v); setFailed(false); }} placeholder={t('tasks.addPlaceholder')} onSubmitEditing={() => void add()} returnKeyType="done" style={{ flex: 1 }} accessibilityLabel={t('tasks.add')} />
                <Button label={t('tasks.add')} icon="plus" size="sm" onPress={() => void add()} disabled={!draft.trim()} />
              </View>
              {waiting ? (
                <View style={s.waiting} accessibilityRole="text" accessibilityLiveRegion="polite">
                  <ActivityIndicator size="small" color={c.muted} />
                  <AppText size="note" tone="muted">{t(waiting === 'updating' ? 'tasks.updating' : 'tasks.loading')}</AppText>
                </View>
              ) : null}
            </View>
          )}
          ListFooterComponent={failed ? <AppText size="small" style={{ color: c.danger, paddingHorizontal: space.lg }}>{t('tasks.failed')}</AppText> : undefined}
          ListEmptyComponent={tasks.loaded ? <Empty icon="tasks" title={t('tasks.empty.title')} body={t('tasks.empty.body')} /> : undefined}
          renderSectionHeader={({ section }) => (
            <Pressable
              accessibilityRole="button" accessibilityState={{ expanded: !folded.includes(section.status) }}
              accessibilityLabel={t(folded.includes(section.status) ? 'tasks.unfold' : 'tasks.fold', { group: t(`tasks.status.${section.status}`) })}
              onPress={() => setFolded((f) => (f.includes(section.status) ? f.filter((x) => x !== section.status) : [...f, section.status]))}
              style={s.group}
            >
              <Icon name={folded.includes(section.status) ? 'chevron-right' : 'chevron-down'} size={16} color={c.muted} />
              <View style={[s.pill, { backgroundColor: STATUS_INK[section.status] }]}>
                <AppText size="note" weight="bold" style={{ color: '#fff' }}>{t(`tasks.status.${section.status}`)}</AppText>
              </View>
              <AppText tone="muted">{section.count}</AppText>
            </Pressable>
          )}
          renderItem={row}
        />
      )}
      <Sheet open={!!stating} onClose={() => setStating(null)} title={stating?.title ?? ''}>
        {stating ? (
          <View style={{ gap: space.xs }} accessibilityRole="radiogroup">
            {statusChoices(stating).map(({ status, current }) => (
              <Pressable
                key={status} accessibilityRole="radio" accessibilityState={{ checked: current }} accessibilityLabel={t(`tasks.status.${status}`)}
                onPress={() => {
                  const next = statusChange(stating, status);
                  setStating(null);
                  if (next) void change(stating.id, next);
                }}
                style={({ pressed }) => [s.state, pressed && { backgroundColor: c.surface2 }]}
              >
                <View style={[s.dot, { backgroundColor: STATUS_INK[status] }]} />
                <AppText weight={current ? 'semibold' : 'medium'} style={{ flex: 1 }}>{t(`tasks.status.${status}`)}</AppText>
                {current ? <Icon name="check" size={18} color={c.accent} strokeWidth={2.4} /> : null}
              </Pressable>
            ))}
          </View>
        ) : null}
      </Sheet>
    </Screen>
  );
}

const useStyles = makeStyles((th) => ({
  switch: { flexDirection: 'row', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  add: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  waiting: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  group: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingTop: space.lg, paddingBottom: space.sm },
  pill: { borderRadius: 6, paddingHorizontal: 9, paddingVertical: 3 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: space.md, paddingEnd: space.lg, paddingVertical: 10, borderBottomWidth: 0.5, borderBottomColor: th.c.hairline },
  check: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.6, alignItems: 'center', justifyContent: 'center', marginTop: 1 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 4 },
  captured: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6, marginTop: 2 },
  review: { flexDirection: 'row', gap: space.sm, marginStart: 'auto' },
  more: { width: 28, height: 28, alignItems: 'center', justifyContent: 'center', marginTop: -3 },
  state: { flexDirection: 'row', alignItems: 'center', gap: space.md, minHeight: 48, paddingHorizontal: space.md, borderRadius: 12 },
  dot: { width: 12, height: 12, borderRadius: 6 },
}));
