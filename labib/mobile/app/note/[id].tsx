/**
 * One note on the phone: read as Markdown, Edit to change its title and words, Save. The save carries the time the note
 * was read at, so when another screen (the computer's window, another phone, a bot) saved first, the computer refuses,
 * the newer note shows, and the person's own words stay below to copy instead of being lost or writing over it.
 * While it is read, each checklist line not sent yet has Send to Tasks: a task of the person's, once, and the line keeps
 * an In Tasks mark (core/notes.ts `sendLine`). One way only: ticking either side later changes only that side.
 */
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, View } from 'react-native';
import type { Note } from '@appubot/protocol';
import { isConnected } from '../../src/core/conn';
import { noteTitle, sendLine } from '../../src/core/notes';
import { shownRoster } from '../../src/core/rosterKept';
import { addPhoneTask, cachedPhoneNote, openPhoneNote, removePhoneNote, savePhoneNote } from '../../src/platform/app';
import { haptics } from '../../src/platform/haptics';
import { BotFace } from '../../src/ui/BotFace';
import { useApp, useWords } from '../../src/ui/hooks';
import { AppText, Button, Card, Empty, Field, Header, IconButton, KeyboardFrame, Screen } from '../../src/ui/kit';
import { Markdown } from '../../src/ui/Markdown';
import { makeStyles, space, useTheme } from '../../src/ui/theme';

export default function NoteScreen() {
  const { id, edit } = useLocalSearchParams<{ id: string; edit?: string }>();
  const { t } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const router = useRouter();
  const bots = useApp((m) => shownRoster(m).bots);
  const connected = useApp((m) => isConnected(m.conn));
  const initial = id ? cachedPhoneNote(id) : undefined;
  const [note, setNote] = useState<Note | null | undefined>(initial);
  const [editing, setEditing] = useState(edit === '1');
  const [title, setTitle] = useState(initial?.title ?? '');
  const [body, setBody] = useState(initial?.body ?? '');
  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [mine, setMine] = useState<string | null>(null);
  const [sending, setSending] = useState<number[]>([]);
  const [sendSays, setSendSays] = useState<'sent' | 'failed' | null>(null);

  useEffect(() => {
    if (!id) return;
    let live = true;
    // when still waking/connecting and not cached yet, wait for `connected` instead of showing "This note was deleted"
    if (!connected && !cachedPhoneNote(id)) return;
    void openPhoneNote(id).then((n) => {
      if (!live) return;
      if (n) {
        setNote(n);
        setTitle((cur) => (editing ? cur : n.title));
        setBody((cur) => (editing ? cur : n.body));
      } else if (connected) {
        setNote(null);
      }
    });
    return () => { live = false; };
  }, [id, connected]);

  const save = async () => {
    if (!note) return;
    setSaving(true);
    setFailed(false);
    const r = await savePhoneNote(note.id, { title: title.trim(), body }, note.updatedAt);
    setSaving(false);
    if (r.ok) { haptics.tick(); setNote(r.note); setEditing(false); setMine(null); return; }
    if (r.conflict) {
      // another screen saved first: its note now, the person's words kept to copy
      setMine([title.trim(), body].filter(Boolean).join('\n\n'));
      setNote(r.conflict); setTitle(r.conflict.title); setBody(r.conflict.body); setEditing(false);
      return;
    }
    setFailed(true);
  };
  // Send to Tasks: one checklist line made into a task, then the note saved with the line's In Tasks mark
  const send = async (line: number) => {
    if (!note || sending.includes(line)) return;
    setSending((x) => [...x, line]);
    setSendSays(null);
    const r = await sendLine(note, line, {
      add: (title, done) => addPhoneTask(title, done ? 'done' : 'todo', note.id),
      save: (b, base) => savePhoneNote(note.id, { title: note.title, body: b }, base),
    });
    setSending((x) => x.filter((n) => n !== line));
    if (r.note) { setNote(r.note); setTitle(r.note.title); setBody(r.note.body); }
    if (r.ok) { haptics.tick(); setSendSays('sent'); } else if (r.reason !== 'sent') setSendSays('failed');
  };
  const remove = () => {
    if (!note) return;
    Alert.alert(t('notes.delete'), t('notes.deleteBody'), [
      { text: t('common.cancel'), style: 'cancel' },
      { text: t('notes.delete'), style: 'destructive', onPress: () => { void removePhoneNote(note.id).then((ok) => { if (ok) router.back(); else setFailed(true); }); } },
    ]);
  };

  if (note === undefined) return <Screen><Header back title={t('notes.title')} /><ActivityIndicator style={{ marginTop: space.xl }} color={c.accent} /></Screen>;
  if (note === null) return <Screen><Header back title={t('notes.title')} /><Empty icon="file" title={t('notes.gone')} /></Screen>;

  const bot = note.source.kind === 'bot' ? bots.find((b) => b.id === note.source.id) : undefined;
  return (
    <Screen>
      <Header
        back
        title={editing ? t('notes.edit') : note.title ? t('notes.title') : noteTitle({ title: note.title, preview: note.body }, t('notes.untitled'))}
        trailing={editing
          ? <Button size="sm" label={saving ? t('notes.saving') : t('notes.save')} busy={saving} onPress={() => void save()} />
          : (
            <View style={s.actions}>
              <IconButton icon="trash" label={t('notes.delete')} onPress={remove} />
              <Button size="sm" variant="secondary" label={t('notes.edit')} onPress={() => setEditing(true)} />
            </View>
          )}
      />
      <KeyboardFrame>
        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          {mine ? (
            <Card style={{ gap: space.sm, borderColor: c.attention, borderWidth: 1 }}>
              <AppText size="small">{t('notes.conflict')}</AppText>
              <AppText size="note" weight="semibold" tone="muted">{t('notes.yours')}</AppText>
              <AppText auto own selectable size="small">{mine}</AppText>
            </Card>
          ) : null}
          {failed ? <AppText size="small" style={{ color: c.danger }}>{t('notes.failed')}</AppText> : null}
          {sendSays ? (
            <AppText size="small" accessibilityLiveRegion="polite" style={{ color: sendSays === 'failed' ? c.danger : c.muted }}>
              {sendSays === 'failed' ? t('notes.sendFailed') : t('notes.sentToTasks')}
            </AppText>
          ) : null}
          {note.source.kind === 'bot' ? (
            <View style={s.by}>
              {bot ? <BotFace bot={bot} size={18} /> : null}
              <AppText size="small" tone="muted">{t('notes.byBot', { bot: bot?.name ?? t('notes.aBot') })}</AppText>
            </View>
          ) : null}
          {editing ? (
            <>
              <Field value={title} onChangeText={setTitle} placeholder={t('notes.titlePlaceholder')} accessibilityLabel={t('notes.titlePlaceholder')} />
              <Field value={body} onChangeText={setBody} multiline placeholder={t('notes.bodyPlaceholder')} accessibilityLabel={t('notes.bodyPlaceholder')} style={{ minHeight: 320 }} />
            </>
          ) : (
            <>
              {note.title ? <AppText auto own size="title" weight="bold">{note.title}</AppText> : null}
              {note.body ? (
                <Markdown
                  text={note.body}
                  checks={{ send: (line) => void send(line), sending, sendLabel: (title) => t('notes.sendToTasksLine', { title }), inTasks: t('notes.inTasks') }}
                />
              ) : <AppText tone="muted">{t('notes.bodyPlaceholder')}</AppText>}
            </>
          )}
        </ScrollView>
      </KeyboardFrame>
    </Screen>
  );
}

const useStyles = makeStyles(() => ({
  actions: { flexDirection: 'row', alignItems: 'center', gap: space.xs },
  body: { padding: space.lg, gap: space.md, paddingBottom: space.xl * 2 },
  by: { flexDirection: 'row', alignItems: 'center', gap: 6 },
}));
