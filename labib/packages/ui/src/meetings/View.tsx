/**
 * Meetings («الاجتماعات»), the 4th tab inside My Tasks: master-detail list of recorded/imported meetings, minutes
 * viewer, transcript viewer, Save to Notes, Add to Tasks (from parsed `- [ ]` action items), Ask an agent, Export
 * Word/PDF, Pull from Zoom / Teams (Composio), and Start meeting.
 */
import { t, tn } from '@appubot/chat-core';
import type { Meeting, MeetingSummary } from '@appubot/protocol';
import { buildMinutesPrompt, formatClock, parseActionItems } from '@labib/meetings';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { BotAvatar } from '../BotAvatar';
import { useLang } from '../lang';
import type { TasksKit } from '../tasks/host';
import { dateLocale } from '../tasks/model';
import {
  reloadMeetings, selectMeeting, setMeetingsQuery, setMeetingsUi, useMeetingsUi, type MeetingsBridge,
} from './host';
import { StartMeetingPopover } from './StartPopover';
import './meetings.css';

function renderMinutes(md: string): ReactNode {
  const lines = md.split(/\r?\n/);
  const nodes: ReactNode[] = [];
  let bullets: string[] = [];
  const flushBullets = (key: string) => {
    if (!bullets.length) return;
    nodes.push(<ul key={key}>{bullets.map((b, i) => <li key={i} dir="auto">{b}</li>)}</ul>);
    bullets = [];
  };
  lines.forEach((raw, idx) => {
    const line = raw.trim();
    if (!line) { flushBullets(`u-${idx}`); return; }
    if (line.startsWith('## ')) { flushBullets(`u-${idx}`); nodes.push(<h2 key={idx} dir="auto">{line.slice(3)}</h2>); return; }
    if (line.startsWith('### ')) { flushBullets(`u-${idx}`); nodes.push(<h3 key={idx} dir="auto">{line.slice(4)}</h3>); return; }
    if (line.startsWith('# ')) { flushBullets(`u-${idx}`); nodes.push(<h2 key={idx} dir="auto">{line.slice(2)}</h2>); return; }
    if (/^[-*]\s+/.test(line)) {
      bullets.push(line.replace(/^[-*]\s+/, '').replace(/^\[[ xX]\]\s+/, (m) => (m.includes('x') || m.includes('X') ? '✓ ' : '☐ ')));
      return;
    }
    flushBullets(`u-${idx}`);
    nodes.push(<p key={idx} dir="auto">{line}</p>);
  });
  flushBullets('u-end');
  return nodes;
}

export default function MeetingsView({ bridge, kit }: { bridge: MeetingsBridge; kit: TasksKit }) {
  const loaded = useMeetingsUi((s) => s.loaded);
  const unavailable = useMeetingsUi((s) => s.unavailable);
  const items = useMeetingsUi((s) => s.items);
  const query = useMeetingsUi((s) => s.query);
  const selected = useMeetingsUi((s) => s.selected);
  const open = useMeetingsUi((s) => s.open);
  const bots = bridge.useBots();
  const lang = useLang();
  const [startOpen, setStartOpen] = useState(false);
  const startRef = useRef<HTMLButtonElement>(null);

  useEffect(() => { void reloadMeetings(bridge); }, [bridge]);

  useEffect(() => {
    if (loaded && !selected && items[0]) void selectMeeting(bridge, items[0].id);
  }, [loaded, selected, items, bridge]);

  if (unavailable) return <p className="lb-tasks-empty">{t('labib.meetings.unavailable')}</p>;
  if (!loaded) return <p className="lb-tasks-empty" role="status">{t('labib.meetings.loading')}</p>;

  const formatDate = (ms: number) =>
    new Intl.DateTimeFormat(dateLocale(lang), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(ms));

  const composioItems = bots.map((b) => ({
    label: b.name,
    leading: <BotAvatar bot={b} size={18} still />,
    onSelect: () => bridge.pullComposio(b.id),
  }));

  return (
    <div className="lb-mtg">
      <aside className="lb-mtg-side">
        <div className="lb-mtg-sidehead">
          <div className="lb-mtg-sidetools">
            <button
              ref={startRef}
              type="button"
              className="lb-mtg-btn lb-mtg-btn-primary lb-mtg-btn-sm"
              onClick={() => setStartOpen((v) => !v)}
            >
              + {t('labib.meetings.new')}
            </button>
            <kit.Popover
              open={startOpen}
              onClose={() => setStartOpen(false)}
              anchor={startRef}
              side="bottom"
              align={lang === 'ar' ? 'end' : 'start'}
              label={t('labib.meetings.startTitlePick')}
            >
              <StartMeetingPopover bridge={bridge} onClose={() => setStartOpen(false)} />
            </kit.Popover>

            {bots.length ? (
              <kit.Menu
                align={lang === 'ar' ? 'end' : 'start'}
                items={composioItems}
                trigger={(props) => (
                  <button type="button" className="lb-mtg-btn lb-mtg-btn-sm" {...props}>
                    {t('labib.meetings.pullComposio')}
                  </button>
                )}
              />
            ) : null}
          </div>

          <label className="lb-mtg-search">
            <input
              type="search"
              dir="auto"
              value={query}
              placeholder={t('labib.meetings.search')}
              onChange={(e) => setMeetingsQuery(bridge, e.target.value)}
            />
          </label>
        </div>

        <ul className="lb-mtg-items">
          {!items.length ? (
            <li className="lb-mtg-pick">
              <p>{query.trim() ? t('labib.meetings.noMatch', { query: query.trim() }) : t('labib.meetings.empty')}</p>
              {!query.trim() ? <p>{t('labib.meetings.emptyHint')}</p> : null}
            </li>
          ) : items.map((m: MeetingSummary) => {
            const bot = m.botId ? bots.find((b) => b.id === m.botId) : undefined;
            const mins = Math.max(0, Math.round(m.durationMs / 60_000));
            return (
              <li key={m.id}>
                <button
                  type="button"
                  className="lb-mtg-row"
                  data-on={selected === m.id ? '' : undefined}
                  onClick={() => void selectMeeting(bridge, m.id)}
                >
                  <span dir="auto" className="lb-mtg-rowtitle">{m.title || t('labib.meetings.untitled')}</span>
                  <span className="lb-mtg-rowmeta">
                    {m.status === 'live' ? <span className="lb-mtg-badge" data-live="">{t('labib.meetings.liveBadge')}</span> : null}
                    <span className="lb-mtg-badge">{t(`labib.meetings.mode.${m.mode}`)}</span>
                    <span>{formatDate(m.startedAt)}</span>
                    {mins > 0 ? <span>· {t('labib.meetings.durationMin', { min: mins })}</span> : null}
                    {bot ? <span>· {bot.name}</span> : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>

      <section className="lb-mtg-pane">
        {!open ? (
          <p className="lb-mtg-pick">{items.length ? t('labib.meetings.pick') : t('labib.meetings.emptyHint')}</p>
        ) : (
          <MeetingDetail key={open.id} meeting={open} bridge={bridge} kit={kit} lang={lang} />
        )}
      </section>
    </div>
  );
}

function MeetingDetail({
  meeting, bridge, kit, lang,
}: {
  meeting: Meeting;
  bridge: MeetingsBridge;
  kit: TasksKit;
  lang: 'en' | 'ar';
}) {
  const bots = bridge.useBots();
  const attendingBot = meeting.botId ? bots.find((b) => b.id === meeting.botId) : bots[0];
  const [title, setTitle] = useState(meeting.title);
  const [tab, setTab] = useState<'minutes' | 'transcript'>(meeting.summary ? 'minutes' : 'transcript');
  const [tasksOpen, setTasksOpen] = useState(false);
  const parsedItems = useMemo(
    () => parseActionItems(meeting.summary ?? '', attendingBot?.name),
    [meeting.summary, attendingBot?.name],
  );
  const [checked, setChecked] = useState<Set<number>>(() => new Set());
  const [assignees, setAssignees] = useState<Record<number, 'you' | 'agent'>>({});

  useEffect(() => { setTitle(meeting.title); }, [meeting.id, meeting.title]);
  useEffect(() => {
    setChecked(new Set(parsedItems.map((_, i) => i)));
    const init: Record<number, 'you' | 'agent'> = {};
    parsedItems.forEach((it, i) => { init[i] = it.assignee; });
    setAssignees(init);
  }, [parsedItems]);

  const saveTitle = async () => {
    const next = title.trim();
    if (next === meeting.title) return;
    try {
      const updated = await bridge.call('meetings.update', { id: meeting.id, patch: { title: next } });
      setMeetingsUi({ open: updated });
      void reloadMeetings(bridge);
    } catch {
      bridge.toast(t('labib.meetings.error.saveFailed'), 'error');
    }
  };

  const onDelete = () => {
    bridge.confirm({
      title: t('labib.meetings.deleteConfirm', { title: meeting.title || t('labib.meetings.untitled') }),
      body: t('labib.meetings.deleteBody'),
      confirmLabel: t('labib.meetings.delete'),
      danger: true,
      onConfirm: async () => {
        await bridge.call('meetings.remove', { id: meeting.id });
        setMeetingsUi({ selected: null, open: null });
        bridge.toast(t('labib.meetings.deleted'), 'info');
        void reloadMeetings(bridge);
      },
    });
  };

  const onAddSelectedTasks = async () => {
    const picked = [...checked].sort((a, b) => a - b).map((i) => ({ item: parsedItems[i]!, who: assignees[i] ?? 'you' })).filter((x) => !!x.item);
    if (!picked.length) return;
    const ids: string[] = [...meeting.taskIds];
    for (const p of picked) {
      const created = await bridge.addTask({
        title: p.item.title,
        ...(p.item.dueHint ? { notes: `From meeting: ${meeting.title || meeting.id} (${p.item.dueHint})` } : { notes: `From meeting: ${meeting.title || meeting.id}` }),
        ...(p.who === 'agent' && attendingBot ? { assignee: { kind: 'bot', id: attendingBot.id } } : {}),
      });
      ids.push(created.id);
    }
    const updated = await bridge.call('meetings.update', { id: meeting.id, patch: { taskIds: ids } });
    setMeetingsUi({ open: updated });
    setTasksOpen(false);
    bridge.toast(tn('labib.meetings.tasksAdded', picked.length, { count: picked.length }), 'success');
  };

  const askItems = bots.map((b) => ({
    label: b.name,
    leading: <BotAvatar bot={b} size={18} still />,
    onSelect: () => bridge.askBot(b.id, t('labib.meetings.askAgentPrompt', { title: meeting.title || t('labib.meetings.untitled'), id: meeting.id }), false),
  }));

  const speakerText = (speaker: 'you' | 'others' | 'room', isNote?: boolean) =>
    isNote ? t('labib.meetings.speaker.note') : t(`labib.meetings.speaker.${speaker}`);

  return (
    <div className="lb-mtg-detail">
      <div className="lb-mtg-detail-head">
        <input
          type="text"
          dir="auto"
          className="lb-mtg-title-input"
          value={title}
          placeholder={t('labib.meetings.untitled')}
          onChange={(e) => setTitle(e.target.value)}
          onBlur={() => void saveTitle()}
          onKeyDown={(e) => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
        />
        {attendingBot ? (
          <span className="lb-mtg-badge">
            <BotAvatar bot={attendingBot} size={16} still /> {attendingBot.name}
          </span>
        ) : null}
        <button type="button" className="lb-mtg-btn lb-mtg-btn-ghost lb-mtg-btn-sm" onClick={onDelete}>
          {t('labib.meetings.delete')}
        </button>
      </div>

      <div className="lb-mtg-actions">
        {meeting.noteId ? (
          <button type="button" className="lb-mtg-btn lb-mtg-btn-sm" onClick={() => bridge.openNote(meeting.noteId!)}>
            {t('labib.meetings.openNote')}
          </button>
        ) : (
          <button type="button" className="lb-mtg-btn lb-mtg-btn-sm" onClick={() => void bridge.saveNote(meeting)}>
            {t('labib.meetings.saveToNotes')}
          </button>
        )}

        <button
          type="button"
          className="lb-mtg-btn lb-mtg-btn-sm"
          onClick={() => setTasksOpen((v) => !v)}
        >
          {t('labib.meetings.addToTasks')}
        </button>

        {bots.length ? (
          <kit.Menu
            align={lang === 'ar' ? 'end' : 'start'}
            items={askItems}
            trigger={(props) => (
              <button type="button" className="lb-mtg-btn lb-mtg-btn-sm" {...props}>
                {t('labib.meetings.askAgent')}
              </button>
            )}
          />
        ) : null}

        <button type="button" className="lb-mtg-btn lb-mtg-btn-sm" onClick={() => bridge.exportDoc(meeting)}>
          {t('labib.meetings.exportDoc')}
        </button>
      </div>

      {tasksOpen ? (
        <div className="lb-mtg-checklist">
          <strong>{t('labib.meetings.addToTasksTitle')}</strong>
          {!parsedItems.length ? (
            <p className="lb-mtg-seg-meta">{t('labib.meetings.noActionItems')}</p>
          ) : (
            <>
              {parsedItems.map((it, idx) => (
                <label key={idx} className="lb-mtg-checkrow">
                  <input
                    type="checkbox"
                    checked={checked.has(idx)}
                    onChange={(e) => {
                      const next = new Set(checked);
                      if (e.target.checked) next.add(idx); else next.delete(idx);
                      setChecked(next);
                    }}
                  />
                  <span dir="auto">{it.title}{it.dueHint ? ` · ${it.dueHint}` : ''}</span>
                  <select
                    className="lb-mtg-select"
                    style={{ width: 'auto', height: 26, fontSize: 12 }}
                    value={assignees[idx] ?? it.assignee}
                    onChange={(e) => setAssignees((prev) => ({ ...prev, [idx]: e.target.value as 'you' | 'agent' }))}
                  >
                    <option value="you">{t('labib.meetings.assignYou')}</option>
                    {attendingBot ? <option value="agent">{attendingBot.name}</option> : null}
                  </select>
                </label>
              ))}
              <div className="lb-mtg-pop-actions">
                <button type="button" className="lb-mtg-btn lb-mtg-btn-sm" onClick={() => setTasksOpen(false)}>
                  {t('labib.meetings.cancel')}
                </button>
                <button
                  type="button"
                  className="lb-mtg-btn lb-mtg-btn-primary lb-mtg-btn-sm"
                  disabled={checked.size === 0}
                  onClick={() => void onAddSelectedTasks()}
                >
                  {t('labib.meetings.addSelectedTasks', { count: checked.size })}
                </button>
              </div>
            </>
          )}
        </div>
      ) : null}

      <div className="lb-mtg-subtabs" role="tablist">
        <button type="button" role="tab" aria-selected={tab === 'minutes'} className="lb-mtg-subtab" data-on={tab === 'minutes' ? '' : undefined} onClick={() => setTab('minutes')}>
          {t('labib.meetings.tab.minutes')}
        </button>
        <button type="button" role="tab" aria-selected={tab === 'transcript'} className="lb-mtg-subtab" data-on={tab === 'transcript' ? '' : undefined} onClick={() => setTab('transcript')}>
          {t('labib.meetings.tab.transcript')} ({meeting.segments.length})
        </button>
      </div>

      {tab === 'minutes' ? (
        meeting.summary ? (
          <div className="lb-mtg-minutes">{renderMinutes(meeting.summary)}</div>
        ) : (
          <div className="lb-mtg-pick">
            <p>{t('labib.meetings.noMinutes')}</p>
            {attendingBot ? (
              <button
                type="button"
                className="lb-mtg-btn lb-mtg-btn-primary lb-mtg-btn-sm"
                onClick={() => bridge.askBot(attendingBot.id, buildMinutesPrompt(meeting, lang, attendingBot.name), true)}
              >
                {t('labib.meetings.generateMinutes', { name: attendingBot.name })}
              </button>
            ) : null}
          </div>
        )
      ) : (
        <div className="lb-mtg-minutes">
          {!meeting.segments.length ? (
            <p className="lb-mtg-seg-meta">{t('labib.meetings.noSegmentsYet')}</p>
          ) : meeting.segments.map((seg) => (
            <div key={seg.id} className="lb-mtg-seg" data-note={seg.note ? '' : undefined}>
              <div className="lb-mtg-seg-meta">
                <span className="lb-mtg-seg-speaker">{seg.speakerName || speakerText(seg.speaker, seg.note)}</span>
                <span>· {formatClock(seg.atMs)}</span>
              </div>
              <p dir="auto" className="lb-mtg-seg-text">{seg.text}</p>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
