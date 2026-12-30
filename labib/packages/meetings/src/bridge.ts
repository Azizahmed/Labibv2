/**
 * Registers Labib's meeting tools on AppuBot's MCP bridge (`packages/mcp-bridge/src/bridge.ts`).
 * Authorization is enforced in the core by `rules.ts`.
 */
import type { Meeting, MeetingSummary } from '@appubot/protocol';
import type { z } from 'zod';
import { foldSearchText, formatClock, formatTranscriptMarkdown, parseImportedTranscript, searchTerms } from './format';
import { MEETING_TOOLS, MEETING_TOOL_NAMES, type MeetingToolName } from './spec';

export type MeetingsCall = (
  method: 'meetings.list' | 'meetings.get' | 'meetings.start' | 'meetings.update',
  params: Record<string, unknown>,
) => Promise<unknown>;

type ToolResult = { content: { type: 'text'; text: string }[]; isError?: boolean };

const READ_MAX_CHARS = 100_000;

const when = (ms: number): string => new Date(ms).toISOString().slice(0, 16).replace('T', ' ');

const summaryLine = (m: MeetingSummary): string => {
  const mins = Math.max(0, Math.round(m.durationMs / 60_000));
  const bits = [m.mode, m.status, `${mins} min`, `${m.segmentCount} turns`, when(m.startedAt)];
  return `- ${m.id}: ${m.title || '(untitled)'} (${bits.join('; ')})${m.preview ? `\n  ${m.preview}` : ''}`;
};

export async function runMeetingTool(name: MeetingToolName, args: Record<string, unknown>, call: MeetingsCall): Promise<string> {
  switch (name) {
    case 'meeting_list': {
      const a = args as z.output<typeof MEETING_TOOLS.meeting_list.input>;
      const { items } = await call('meetings.list', {
        ...(a.query ? { query: a.query } : {}),
        ...(a.bot_id ? { botId: a.bot_id } : {}),
      }) as { items: MeetingSummary[] };
      if (!items.length) return a.query ? 'No meeting matches.' : 'No meetings yet.';
      return items.slice(0, 100).map(summaryLine).join('\n');
    }
    case 'meeting_read': {
      const a = args as z.output<typeof MEETING_TOOLS.meeting_read.input>;
      const m = await call('meetings.get', { id: a.id }) as Meeting;
      const limit = a.max_chars ?? READ_MAX_CHARS;
      const transcript = formatTranscriptMarkdown(m, m.language === 'ar' ? 'ar' : 'en');
      const clipped = transcript.length > limit
        ? `${transcript.slice(0, limit)}\n\n[…transcript continues for ${transcript.length - limit} more characters]`
        : transcript;
      const mins = Math.max(0, Math.round(m.durationMs / 60_000));
      return [
        `# ${m.title || '(untitled)'}`,
        `id: ${m.id}`,
        `mode: ${m.mode} | status: ${m.status} | duration: ${mins} min | started: ${when(m.startedAt)}`,
        ...(m.summary ? ['', '## Saved minutes', m.summary] : []),
        '',
        '## Transcript',
        clipped,
      ].join('\n');
    }
    case 'meeting_search': {
      const a = args as z.output<typeof MEETING_TOOLS.meeting_search.input>;
      const { items } = await call('meetings.list', { query: a.query }) as { items: MeetingSummary[] };
      if (!items.length) return 'No meeting matches that search.';
      const terms = searchTerms(a.query);
      const blocks: string[] = [];
      for (const s of items.slice(0, 10)) {
        const m = await call('meetings.get', { id: s.id }) as Meeting;
        const hits = m.segments.filter((seg) => {
          const h = foldSearchText(`${seg.speakerName ?? ''} ${seg.text}`);
          return terms.every((t) => h.includes(t));
        }).slice(0, 5);
        const lines = hits.map((h) => `  [${formatClock(h.atMs)}] ${h.speakerName || h.speaker}: ${h.text}`);
        blocks.push(`- ${m.id}: ${m.title || '(untitled)'} (${when(m.startedAt)})\n${lines.length ? lines.join('\n') : `  ${s.preview}`}`);
      }
      return blocks.join('\n\n');
    }
    case 'meeting_import': {
      const a = args as z.output<typeof MEETING_TOOLS.meeting_import.input>;
      const segments = parseImportedTranscript(a.transcript);
      if (!segments.length) throw new Error('Transcript had no readable lines.');
      const title = a.source_app ? `${a.title} (${a.source_app})` : a.title;
      const m = await call('meetings.start', {
        title: title.slice(0, 300),
        mode: 'composio',
        ended: true,
        ...(a.duration_minutes ? { durationMs: a.duration_minutes * 60_000 } : {}),
        segments,
      }) as Meeting;
      return `Imported meeting "${m.title}" (${m.id}) with ${m.segments.length} turns. Mention it in your reply; you can now read it with meeting_read and save minutes with meeting_save_summary.`;
    }
    case 'meeting_save_summary': {
      const a = args as z.output<typeof MEETING_TOOLS.meeting_save_summary.input>;
      const m = await call('meetings.update', { id: a.id, patch: { summary: a.summary } }) as Meeting;
      return `Saved minutes for meeting "${m.title || '(untitled)'}" (${m.id}).`;
    }
  }
}

export function registerMeetingTools(
  register: (name: MeetingToolName, def: { description: string; inputSchema: z.ZodRawShape }, run: (args: Record<string, unknown>) => Promise<ToolResult>) => void,
  call: MeetingsCall,
): void {
  for (const name of MEETING_TOOL_NAMES) {
    const spec = MEETING_TOOLS[name];
    register(name, { description: spec.description, inputSchema: spec.input.shape }, async (args) => {
      try {
        return { content: [{ type: 'text', text: await runMeetingTool(name, spec.input.parse(args) as Record<string, unknown>, call) }] };
      } catch (e) {
        return { content: [{ type: 'text', text: `Error: ${e instanceof Error ? e.message : String(e)}` }], isError: true };
      }
    });
  }
}
