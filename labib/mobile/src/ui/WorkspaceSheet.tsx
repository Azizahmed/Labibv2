/**
 * The workspace switcher's sheet (2D): the computer's workspaces, each with its mark, a ✓ on the one on screen and a
 * badge on a team's; Join a workspace (a code or a link); New workspace (Just me: a team's is paid for, so it is made on
 * the computer, which one line says); and Mute for the one on screen. Picking one moves the whole computer
 * (`workspaces.switch`); a bot mid-turn makes that a question, named, with Switch anyway. A team's workspace opens on its
 * team's computer when this phone is paired with it, else one line says how to reach it.
 */
import { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, View } from 'react-native';
import type { Workspace } from '@appubot/protocol';
import { MARK_COLOURS, MARK_PATTERNS, freeMark, markTaken, type Mark } from '@labib/workspaces/marks';
import type { MessageKey } from '../core/i18n';
import { iso, joinInput, knownRefusal, nameList, newProblem, switcherItems, teamComputer, workspaceName } from '../core/workspaces';
import { createWorkspace, joinWorkspace, pickWorkspace, setWorkspaceMuted, type PickResult } from '../platform/app';
import { haptics } from '../platform/haptics';
import { useApp, useWords } from './hooks';
import { Icon, type IconName } from './Icon';
import { AppText, Button, Chip, Field, Pill, Switch } from './kit';
import { MarkTile } from './MarkTile';
import { Sheet } from './Sheet';
import { markLabel, useShown } from './workspaceHooks';
import { makeStyles, radius, space, useTheme } from './theme';

type Stage = 'list' | 'join' | 'new';

/** a line the sheet shows under the list: the busy question, a team not paired, a refusal */
type Notice = { kind: 'busy'; target: Workspace; names: string[] } | { kind: 'unpaired'; name: string } | { kind: 'error'; text: string } | null;

export function WorkspaceSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, lang } = useWords();
  const { c } = useTheme();
  const s = useStyles();
  const shown = useShown();
  const computers = useApp((m) => m.computers);
  const [stage, setStage] = useState<Stage>('list');
  const [notice, setNotice] = useState<Notice>(null);
  const [picking, setPicking] = useState<string | null>(null);

  useEffect(() => { if (open) { setStage('list'); setNotice(null); setPicking(null); } }, [open]);

  const personal = t('ws.personal');
  const nameOf = (w: Pick<Workspace, 'id' | 'name'>) => workspaceName(w, personal);
  const refusal = (code: string, message: string, name = ''): string =>
    knownRefusal(code) ? t(`ws.error.${code}` as MessageKey, { name: iso(name) }) : t('ws.error.other', { message });

  if (shown.kind === 'none') return <Sheet open={open} onClose={onClose} title={t('ws.title')}>{null}</Sheet>;
  const homeName = computers.computers.find((x) => x.id === shown.home)?.name ?? '';
  const items = switcherItems(shown.items);
  const current = shown.current;
  const canAdd = shown.kind === 'local';

  /** what a pick came to: closed on success, else the sheet says why */
  const settle = (r: PickResult, target: Workspace) => {
    if (r.kind === 'done') { haptics.success(); onClose(); return; }
    if (r.kind === 'busy') setNotice({ kind: 'busy', target, names: r.names });
    else if (r.kind === 'unpaired') setNotice({ kind: 'unpaired', name: nameOf(target) });
    else setNotice({ kind: 'error', text: refusal(r.code, r.message, nameOf(target)) });
  };

  const pick = async (w: Workspace, force = false) => {
    if (picking) return;
    haptics.tick();
    setNotice(null);
    setPicking(w.id);
    try { settle(await pickWorkspace(w, force), w); } finally { setPicking(null); }
  };

  const title = stage === 'join' ? t('ws.join') : stage === 'new' ? t('ws.new') : t('ws.title');
  return (
    <Sheet open={open} onClose={() => { if (!picking) onClose(); }} title={title}>
      {stage === 'list' ? (
        <View style={{ gap: space.md }}>
          <AppText size="small" tone="muted" auto>{t('ws.on', { computer: homeName })}</AppText>
          <View style={{ gap: space.xs }}>
            {items.map((w) => {
              const on = w.id === current.id;
              return (
                <Pressable
                  key={w.id}
                  accessibilityRole="button"
                  accessibilityState={{ selected: on, busy: picking === w.id }}
                  accessibilityLabel={`${nameOf(w)}${w.kind === 'team' ? `, ${t('ws.teamBadge')}` : ''}`}
                  disabled={!!picking}
                  onPress={() => { void pick(w); }}
                  style={({ pressed }) => [s.item, on && { borderColor: c.accent, backgroundColor: c.accentSoft }, pressed && { opacity: 0.8 }]}
                >
                  <MarkTile mark={w.mark} size={32} />
                  <AppText weight="semibold" auto numberOfLines={1} style={{ flexShrink: 1 }}>{nameOf(w)}</AppText>
                  {w.kind === 'team' ? <Pill label={t('ws.teamBadge')} tone="muted" /> : null}
                  <View style={{ flex: 1 }} />
                  {w.muted ? <Icon name="bell" size={14} color={c.faint} /> : null}
                  {picking === w.id ? <ActivityIndicator size="small" color={c.muted} /> : on ? <Icon name="check" size={18} color={c.accentStrong} strokeWidth={2.4} /> : null}
                </Pressable>
              );
            })}
          </View>

          {notice?.kind === 'busy' ? (
            <View style={s.notice}>
              <AppText size="small">{t('ws.busy', { names: nameList(notice.names, lang) })}</AppText>
              <View style={{ flexDirection: 'row', gap: space.sm, flexWrap: 'wrap' }}>
                <Button size="sm" variant="danger" label={t('ws.busy.force')} busy={picking === notice.target.id} onPress={() => { void pick(notice.target, true); }} />
                <Button size="sm" variant="secondary" label={t('ws.busy.wait')} onPress={() => setNotice(null)} />
              </View>
            </View>
          ) : null}
          {notice?.kind === 'unpaired' ? <AppText size="small" tone="muted" style={s.notice}>{t('ws.unpaired', { name: iso(notice.name) })}</AppText> : null}
          {notice?.kind === 'error' ? <AppText size="small" tone="danger">{notice.text}</AppText> : null}

          {canAdd ? (
            <View style={{ gap: space.xs }}>
              <Action icon="link" label={t('ws.join')} onPress={() => { setNotice(null); setStage('join'); }} />
              <Action icon="plus" label={t('ws.new')} onPress={() => { setNotice(null); setStage('new'); }} />
              <MuteRow workspace={current} />
            </View>
          ) : null}
        </View>
      ) : null}

      {stage === 'join' ? <JoinStage current={nameOf(current)} onBack={() => setStage('list')} onClose={onClose} refusal={refusal} /> : null}
      {stage === 'new' ? (
        <NewStage
          items={shown.items} computer={homeName} onBack={() => setStage('list')} refusal={refusal}
          // made: switched to (the sheet closes), or the list says why not (the busy question with Switch anyway)
          onResult={(r, made) => { if (!made) return; if (r.kind !== 'done') setStage('list'); settle(r, made); }}
        />
      ) : null}
    </Sheet>
  );
}

function Action({ icon, label, onPress }: { icon: IconName; label: string; onPress: () => void }) {
  const { c } = useTheme();
  const s = useStyles();
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={() => { haptics.tick(); onPress(); }} style={({ pressed }) => [s.action, pressed && { backgroundColor: c.surface2 }]}>
      <Icon name={icon} size={20} color={c.fg2} />
      <AppText weight="medium" style={{ flex: 1 }}>{label}</AppText>
    </Pressable>
  );
}

/** Mute for the workspace on screen: no phone or system notifications from it (`inRow`: as a Settings row) */
export function MuteRow({ workspace, inRow }: { workspace: Workspace; inRow?: boolean }) {
  const { t } = useWords();
  const s = useStyles();
  const [muted, setMuted] = useState(workspace.muted);
  const [busy, setBusy] = useState(false);
  useEffect(() => setMuted(workspace.muted), [workspace.muted]);
  return (
    <View style={[s.toggle, inRow && { paddingHorizontal: space.lg, paddingVertical: space.md }]}>
      <View style={{ flex: 1, gap: 2 }}>
        <AppText weight="medium">{t('ws.mute')}</AppText>
        <AppText size="note" tone="muted">{t('ws.muteHint')}</AppText>
      </View>
      <Switch
        value={muted} disabled={busy} label={t('ws.mute')}
        onValueChange={(v) => {
          setMuted(v);
          setBusy(true);
          void setWorkspaceMuted(workspace, v).then((ok) => { if (!ok) setMuted(!v); }).finally(() => setBusy(false));
        }}
      />
    </View>
  );
}

function JoinStage({ current, onBack, onClose, refusal }: { current: string; onBack: () => void; onClose: () => void; refusal: (code: string, message: string, name?: string) => string }) {
  const { t } = useWords();
  const s = useStyles();
  const computers = useApp((m) => m.computers);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [bad, setBad] = useState(false);
  const [failed, setFailed] = useState('');
  const [done, setDone] = useState<{ status: 'pending' } | { status: 'joined'; workspace?: Workspace; name: string } | null>(null);
  const [opening, setOpening] = useState(false);

  const ask = async () => {
    const code = joinInput(text);
    setFailed('');
    if (!code) { setBad(true); return; }
    setBad(false);
    setBusy(true);
    try {
      const r = await joinWorkspace(code);
      if ('error' in r) { setFailed(refusal(r.error, r.message)); return; }
      haptics.success();
      setDone(r.status === 'pending' ? { status: 'pending' } : { status: 'joined', ...(r.workspace ? { workspace: r.workspace } : {}), name: r.workspace?.name ?? r.name ?? '' });
    } finally {
      setBusy(false);
    }
  };

  if (done) {
    const team = done.status === 'joined' ? done.workspace : undefined;
    const joinedName = done.status === 'joined' ? done.name : '';
    const reachable = team ? !!teamComputer(team, computers.computers) : false;
    return (
      <View style={{ gap: space.md }}>
        <AppText>{done.status === 'pending' ? t('ws.join.pending') : t('ws.join.joined', { name: iso(joinedName) })}</AppText>
        {team && reachable ? (
          <Button
            label={t('ws.open', { name: iso(joinedName) })} busy={opening}
            onPress={() => { setOpening(true); void pickWorkspace(team).finally(() => { setOpening(false); onClose(); }); }}
          />
        ) : null}
        {team && !reachable ? <AppText size="small" tone="muted" style={s.notice}>{t('ws.unpaired', { name: iso(joinedName) })}</AppText> : null}
        <Button variant={team && reachable ? 'secondary' : 'primary'} label={t('common.done')} onPress={onClose} />
      </View>
    );
  }

  return (
    <View style={{ gap: space.md }}>
      <View style={{ gap: space.xs }}>
        <AppText size="small" weight="semibold" tone="muted">{t('ws.join.field')}</AppText>
        <Field
          value={text} onChangeText={(v) => { setText(v); setBad(false); }} placeholder={t('ws.join.placeholder')} near={t('ws.join.field')}
          autoCapitalize="characters" autoCorrect={false} autoComplete="off" invalid={bad} editable={!busy} onSubmitEditing={() => { void ask(); }}
        />
        {bad ? <AppText size="note" tone="danger">{t('ws.join.bad')}</AppText> : null}
      </View>
      <AppText size="small" tone="muted">{t('ws.join.beside', { current: iso(current) })}</AppText>
      {failed ? <AppText size="small" tone="danger">{failed}</AppText> : null}
      <Button label={t('ws.join.ask')} busy={busy} disabled={!text.trim()} onPress={() => { void ask(); }} />
      <Button variant="ghost" label={t('common.back')} onPress={onBack} disabled={busy} />
    </View>
  );
}

function NewStage({ items, computer, onBack, refusal, onResult }: {
  items: Workspace[]; computer: string; onBack: () => void;
  refusal: (code: string, message: string, name?: string) => string;
  onResult: (r: PickResult, made?: Workspace) => void;
}) {
  const { t } = useWords();
  const s = useStyles();
  const first = useMemo(() => freeMark(items) ?? { colour: 0, pattern: 0 }, [items]);
  const [name, setName] = useState('');
  const [mark, setMark] = useState<Mark>(first);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState('');
  const problem = newProblem(name, mark, items);

  const create = async () => {
    if (problem) return;
    setBusy(true);
    setFailed('');
    try {
      const r = await createWorkspace(name, mark);
      if (r.kind === 'refused' && !r.made) setFailed(refusal(r.code, r.message, name.trim()));
      else onResult(r, r.made);
    } finally {
      setBusy(false);
    }
  };

  const shuffle = () => { const m = freeMark(items); if (m) { haptics.tick(); setMark(m); } };

  return (
    <View style={{ gap: space.md }}>
      <AppText size="small" tone="muted">{t('ws.new.lead', { computer: iso(computer) })}</AppText>
      <View style={{ gap: space.xs }}>
        <AppText size="small" weight="semibold" tone="muted">{t('ws.name')}</AppText>
        <Field value={name} onChangeText={setName} placeholder={t('ws.namePlaceholder')} near={t('ws.name')} maxLength={60} editable={!busy} />
      </View>
      <View style={{ gap: space.xs }}>
        <AppText size="small" weight="semibold" tone="muted">{t('ws.who')}</AppText>
        <View style={{ flexDirection: 'row' }}><Chip label={t('ws.who.me')} on onPress={() => undefined} /></View>
        <AppText size="note" tone="muted">{t('ws.who.teamLine')}</AppText>
      </View>
      <View style={{ gap: space.sm }}>
        <AppText size="small" weight="semibold" tone="muted">{t('ws.mark')}</AppText>
        <View style={s.preview} accessible accessibilityLabel={`${name.trim() || t('ws.namePlaceholder')}. ${markLabel(t, mark)}`}>
          <MarkTile mark={mark} size={44} />
          <View style={{ flex: 1, gap: 2 }}>
            <AppText weight="semibold" auto numberOfLines={1}>{name.trim() || t('ws.new')}</AppText>
            <AppText size="note" tone="muted" numberOfLines={1}>{markLabel(t, mark)}</AppText>
          </View>
          <Button size="sm" variant="secondary" icon="refresh" label={t('ws.shuffle')} onPress={shuffle} />
        </View>
        <AppText size="note" tone="muted">{t('ws.mark.colour')}</AppText>
        <View style={s.swatches}>
          {MARK_COLOURS.map((col, i) => {
            const m = { colour: i, pattern: mark.pattern };
            return <Swatch key={col.id} mark={m} on={mark.colour === i} taken={markTaken(items, m)} label={t(`ws.colour.${col.id}` as MessageKey)} onPress={() => setMark({ ...mark, colour: i })} />;
          })}
        </View>
        <AppText size="note" tone="muted">{t('ws.mark.pattern')}</AppText>
        <View style={s.swatches}>
          {MARK_PATTERNS.map((p, i) => {
            const m = { colour: mark.colour, pattern: i };
            return <Swatch key={p.id} mark={m} on={mark.pattern === i} taken={markTaken(items, m)} label={t(`ws.pattern.${p.id}` as MessageKey)} onPress={() => setMark({ ...mark, pattern: i })} />;
          })}
        </View>
        {problem === 'mark' ? <AppText size="note" tone="danger">{t('ws.mark.taken')}</AppText> : null}
      </View>
      {failed ? <AppText size="small" tone="danger">{failed}</AppText> : null}
      <Button label={t('ws.create')} busy={busy} disabled={!!problem} onPress={() => { void create(); }} />
      <Button variant="ghost" label={t('common.back')} onPress={onBack} disabled={busy} />
    </View>
  );
}

/** one colour or pattern to pick: the mark it would make, ringed when picked, faded when another workspace wears it */
function Swatch({ mark, on, taken, label, onPress }: { mark: Pick<Mark, 'colour' | 'pattern'>; on: boolean; taken: boolean; label: string; onPress: () => void }) {
  const { c } = useTheme();
  const s = useStyles();
  return (
    <Pressable
      accessibilityRole="radio" accessibilityLabel={label} accessibilityState={{ checked: on, disabled: taken && !on }}
      onPress={() => { haptics.tick(); onPress(); }}
      hitSlop={4}
      style={({ pressed }) => [s.swatch, on && { borderColor: c.accent }, { opacity: taken && !on ? 0.3 : pressed ? 0.7 : 1 }]}
    >
      <MarkTile mark={mark} size={30} />
    </Pressable>
  );
}

const useStyles = makeStyles((t) => ({
  item: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.md, minHeight: 56, borderRadius: radius.card, borderWidth: 1, borderColor: t.c.hairline },
  action: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, minHeight: 52, borderRadius: radius.card },
  toggle: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingHorizontal: space.sm, minHeight: 56 },
  notice: { gap: space.sm, padding: space.md, borderRadius: radius.controlLg, backgroundColor: t.c.surface2 },
  preview: { flexDirection: 'row', alignItems: 'center', gap: space.md, padding: space.md, borderRadius: radius.card, backgroundColor: t.c.surface2 },
  swatches: { flexDirection: 'row', flexWrap: 'wrap', gap: space.sm },
  swatch: { padding: 3, borderRadius: radius.control + 2, borderWidth: 2, borderColor: 'transparent' },
}));
