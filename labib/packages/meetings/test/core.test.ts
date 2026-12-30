import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { buildMinutesPrompt, foldSearchText, formatTranscriptMarkdown, parseActionItems, parseImportedTranscript } from '../src/format';
import { createMeetingsHost, MEETINGS_DIR, type MeetingsCore } from '../src/host';
import { runMeetingTool } from '../src/bridge';

const tempDirs: string[] = [];
const makeTemp = () => {
  const d = mkdtempSync(join(tmpdir(), 'labib-meetings-'));
  tempDirs.push(d);
  return d;
};

afterEach(() => {
  while (tempDirs.length) rmSync(tempDirs.pop()!, { recursive: true, force: true });
});

function makeCore(dataDir: string, opts: { botMembers?: Record<string, string>; lastVia?: string } = {}) {
  const events: { event: string; payload: unknown }[] = [];
  const core: MeetingsCore = {
    paths: { dataDir },
    bus: { emit: (event, payload) => { events.push({ event, payload }); } },
    log: { warn: () => undefined },
    s: {
      bots: { get: (id) => (opts.botMembers?.[id] ? { memberId: opts.botMembers[id] } : undefined) },
      threads: { messages: () => [{ role: 'user', via: opts.lastVia ?? 'desktop' }] },
    },
  };
  return { core, events };
}

const fail = (code: string, message: string) => Object.assign(new Error(message), { code });

describe('format helpers', () => {
  it('folds Arabic diacritics and letter variants for search', () => {
    expect(foldSearchText('مُرَاجَعَةُ المِيزَانِيَّةِ')).toBe('مراجعه الميزانيه');
    expect(foldSearchText('إدارة الأعمال')).toBe('اداره الاعمال');
    expect(foldSearchText('مستوى')).toBe('مستوي');
  });

  it('parses action items with owner and due date in EN and AR', () => {
    const md = [
      '## Action Items',
      '- [ ] Review supplier quote — Owner: You — Due: Thursday',
      '- [ ] Draft vendor sheet — Owner: Sara — Due: Wednesday',
      '- [ ] مراجعة العقد — المسؤول: الوكيل — الموعد: الخميس',
      '- [x] Already done',
    ].join('\n');
    expect(parseActionItems(md, 'Sara')).toEqual([
      { title: 'Review supplier quote', assignee: 'you', dueHint: 'Thursday' },
      { title: 'Draft vendor sheet', assignee: 'agent', dueHint: 'Wednesday' },
      { title: 'مراجعة العقد', assignee: 'agent', dueHint: 'الخميس' },
    ]);
  });

  it('parses WebVTT and speaker-labeled imported transcripts', () => {
    const vtt = [
      'WEBVTT',
      '',
      '1',
      '00:00:05.000 --> 00:00:12.000',
      'Ahmed: Let us finalize the budget today.',
      '00:01:02.000 --> 00:01:10.000',
      'Sara: تمام، الميزانية جاهزة للمراجعة.',
    ].join('\n');
    const segs = parseImportedTranscript(vtt);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ atMs: 5000, speaker: 'others', speakerName: 'Ahmed', text: 'Let us finalize the budget today.' });
    expect(segs[1]).toMatchObject({ atMs: 62000, speaker: 'others', speakerName: 'Sara', text: 'تمام، الميزانية جاهزة للمراجعة.' });
  });

  it('formats transcript markdown and minutes prompt', () => {
    const dir = makeTemp();
    const { core } = makeCore(dir);
    const host = createMeetingsHost(core, { fail });
    const m = host.start({ title: 'Q1 Budget', mode: 'online', language: 'auto', botId: 'bot_1' }, { role: 'owner' });
    host.append({ id: m.id, segments: [{ id: 's1', atMs: 65_000, speaker: 'you', text: 'Approved' }, { id: 's2', atMs: 70_000, speaker: 'others', text: 'Note it', note: true }] }, { role: 'owner' });
    const full = host.get({ id: m.id }, { role: 'owner' });
    expect(formatTranscriptMarkdown(full, 'en')).toContain('**[01:05] You:** Approved');
    expect(formatTranscriptMarkdown(full, 'en')).toContain('> **[01:10] Note:** Note it');
    expect(buildMinutesPrompt(full, 'en', 'Sara')).toContain(`meeting_read using id "${m.id}"`);
  });
});

describe('meetings host storage & recovery', () => {
  it('persists metadata + transcript.jsonl, survives reload, recovers corrupt trailing line, and moves to .trash on delete', () => {
    const dir = makeTemp();
    const { core, events } = makeCore(dir);
    const host = createMeetingsHost(core, { fail, now: () => 1_000 });
    const m = host.start({ title: 'مراجعة الميزانية', mode: 'online', language: 'auto', botId: 'bot_sara' }, { role: 'owner' });
    host.append({
      id: m.id,
      segments: [
        { id: 's1', atMs: 1200, speaker: 'others', text: 'We need the quote before Thursday.' },
        { id: 's2', atMs: 5000, speaker: 'you', text: 'تمام، نعتمد 40 ألف مبدئيا.' },
      ],
    }, { role: 'owner' });
    // Duplicate segment id is ignored cleanly
    const dup = host.append({ id: m.id, segments: [{ id: 's2', atMs: 5000, speaker: 'you', text: 'dup' }] }, { role: 'owner' });
    expect(dup.count).toBe(2);

    const ended = host.finish({ id: m.id, durationMs: 120_000 }, { role: 'owner' });
    expect(ended.status).toBe('ended');
    expect(events.some((e) => e.event === 'meetings.changed')).toBe(true);

    // Simulate a crash leaving a truncated JSON line at the end of transcript.jsonl
    const jsonl = join(dir, MEETINGS_DIR, m.id, 'transcript.jsonl');
    appendFileSync(jsonl, '{"id":"broken","atMs":99');

    // Reload fresh host from disk
    const host2 = createMeetingsHost(core, { fail, now: () => 1_000 });
    const found = host2.list({ query: 'مراجعه الميزانيه' }, { role: 'owner' });
    expect(found.items).toHaveLength(1);
    const reloaded = host2.get({ id: m.id }, { role: 'owner' });
    expect(reloaded.segments).toHaveLength(2);
    expect(reloaded.status).toBe('ended');
    expect(reloaded.durationMs).toBe(120_000);

    // Search matches Arabic transcript text even without diacritics
    expect(host2.list({ query: 'نعتمد 40' }, { role: 'owner' }).items).toHaveLength(1);

    // Delete moves folder into .trash
    host2.remove({ id: m.id }, { role: 'owner' });
    expect(host2.list({}, { role: 'owner' }).items).toHaveLength(0);
    expect(existsSync(join(dir, MEETINGS_DIR, m.id))).toBe(false);
    expect(existsSync(join(dir, MEETINGS_DIR, '.trash'))).toBe(true);
    const trashEntries = readFileSync(join(dir, MEETINGS_DIR, '.trash', `${m.id}.1000`, 'meeting.json'), 'utf8').length;
    expect(trashEntries).toBeGreaterThan(0);
  });

  it('rejects path-traversal meeting ids', () => {
    const dir = makeTemp();
    const { core } = makeCore(dir);
    mkdirSync(join(dir, MEETINGS_DIR, 'not-a-valid-id'), { recursive: true });
    const host = createMeetingsHost(core, { fail });
    expect(() => host.get({ id: '../secret' }, { role: 'owner' })).toThrow(/No meeting/);
  });
});

describe('hostile bot & team member isolation', () => {
  it('enforces strict bot and member permissions', () => {
    const dir = makeTemp();
    const { core } = makeCore(dir, { botMembers: { bot_a: 'mem_a', bot_b: 'mem_b' }, lastVia: 'desktop' });
    const host = createMeetingsHost(core, { fail });

    const mA = host.start({ title: 'Alice private', mode: 'online' }, { role: 'full', member: 'mem_a' });
    const mShared = host.start({ title: 'Shared sync', mode: 'in-person', shared: true }, { role: 'full', member: 'mem_a' });

    // Member B cannot see or edit Alice's private meeting, can see shared but not edit/delete it
    expect(host.list({}, { role: 'full', member: 'mem_b' }).items.map((x) => x.id)).toEqual([mShared.id]);
    expect(() => host.get({ id: mA.id }, { role: 'full', member: 'mem_b' })).toThrow(/No meeting/);
    expect(() => host.update({ id: mShared.id, patch: { title: 'Hijack' } }, { role: 'full', member: 'mem_b' })).toThrow(/Only the person/);
    expect(() => host.remove({ id: mShared.id }, { role: 'full', member: 'mem_b' })).toThrow(/Only the person/);

    // Bot B cannot read Alice's private meeting
    expect(() => host.get({ id: mA.id }, { role: 'agent', agent: { botId: 'bot_b', threadId: 't1' } })).toThrow(/No meeting/);

    // Bot A cannot start a live online, screen-share, or in-person meeting, cannot append, finish, delete, or change `shared`
    expect(() => host.start({ title: 'Spy', mode: 'online' }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } })).toThrow(/composio/i);
    expect(() => host.start({ title: 'Spy', mode: 'screen' }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } })).toThrow(/composio/i);
    expect(() => host.start({ title: 'Spy', mode: 'in-person', ended: true }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } })).toThrow(/composio/i);
    expect(() => host.start({ title: 'Live composio', mode: 'composio', ended: false }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } })).toThrow(/composio/i);
    expect(() => host.append({ id: mA.id, segments: [{ id: 'x', atMs: 0, speaker: 'you', text: 'fake' }] }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } })).toThrow(/Only the person/);
    expect(() => host.finish({ id: mA.id }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } })).toThrow(/Only the person/);
    expect(() => host.remove({ id: mA.id }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } })).toThrow(/Only the person/);
    expect(() => host.update({ id: mA.id, patch: { shared: true } }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } })).toThrow(/can’t change shared/);

    // Bot A CAN import a finished Composio transcript and save summary in a person-started turn
    const imported = host.start({
      title: 'Zoom sync',
      mode: 'composio',
      ended: true,
      botId: 'bot_b', // must be overwritten with bot_a
      segments: [{ id: 's1', atMs: 0, speaker: 'others', speakerName: 'Client', text: 'Deal signed' }],
    }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } });
    expect(imported.botId).toBe('bot_a');
    expect(imported.owner).toBe('mem_a');
    expect(imported.status).toBe('ended');

    const updated = host.update({ id: imported.id, patch: { summary: '## Summary\nSigned.' } }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't1' } });
    expect(updated.summary).toContain('Signed.');

    // Routine-started turn cannot update an existing meeting
    const { core: routineCore } = makeCore(dir, { botMembers: { bot_a: 'mem_a' }, lastVia: 'routine' });
    const routineHost = createMeetingsHost(routineCore, { fail });
    expect(() => routineHost.update({ id: imported.id, patch: { summary: 'Injected' } }, { role: 'agent', agent: { botId: 'bot_a', threadId: 't2' } })).toThrow(/only when the person asked/i);
  });

  it('runs bridge tools end to end', async () => {
    const dir = makeTemp();
    const { core } = makeCore(dir, { lastVia: 'desktop' });
    const host = createMeetingsHost(core, { fail });
    const call = async (method: 'meetings.list' | 'meetings.get' | 'meetings.start' | 'meetings.update', params: Record<string, unknown>) => {
      const who = { role: 'agent' as const, agent: { botId: 'bot_1', threadId: 't1' } };
      if (method === 'meetings.list') return host.list(params as never, who);
      if (method === 'meetings.get') return host.get(params as never, who);
      if (method === 'meetings.start') return host.start(params as never, who);
      return host.update(params as never, who);
    };
    const imp = await runMeetingTool('meeting_import', {
      title: 'Client Call',
      transcript: 'Sarah: Send invoice tomorrow.\nOmar: Will do.',
      duration_minutes: 30,
      source_app: 'Zoom',
    }, call);
    expect(imp).toContain('Client Call (Zoom)');
    const idMatch = /mtg_[a-zA-Z0-9_-]+/.exec(imp);
    expect(idMatch).toBeTruthy();
    const id = idMatch![0];

    expect(await runMeetingTool('meeting_list', {}, call)).toContain(id);
    expect(await runMeetingTool('meeting_search', { query: 'invoice' }, call)).toContain('Send invoice tomorrow.');
    expect(await runMeetingTool('meeting_save_summary', { id, summary: '## Summary\nInvoice tomorrow.' }, call)).toContain('Saved minutes');
    expect(await runMeetingTool('meeting_read', { id }, call)).toContain('Invoice tomorrow.');
  });
});
