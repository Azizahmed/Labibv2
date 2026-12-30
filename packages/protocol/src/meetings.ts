/**
 * LABIB: Meetings (`labib/packages/meetings`): plain-text meeting transcripts and minutes kept on the computer
 * (`labib-meetings/<id>/{meeting.json,transcript.jsonl}`), never on the backend. Audio capture and TinyASR transcription
 * happen in the user's browser or desktop window; only text segments are sent to the computer so any agent can attend
 * or summarize into Notes, Tasks, or Word/PDF. Methods and events only: `wire.ts` spreads them in.
 */
import { z } from 'zod';
import { Id, Timestamp } from './entities';

export const MeetingModeSchema = z.enum(['online', 'screen', 'in-person', 'composio']);
export type MeetingMode = z.infer<typeof MeetingModeSchema>;
export const MeetingStatusSchema = z.enum(['live', 'ended']);
export type MeetingStatus = z.infer<typeof MeetingStatusSchema>;
export const MeetingLanguageSchema = z.enum(['auto', 'ar', 'en']);
export type MeetingLanguage = z.infer<typeof MeetingLanguageSchema>;
export const MeetingSpeakerSchema = z.enum(['you', 'others', 'room']);
export type MeetingSpeaker = z.infer<typeof MeetingSpeakerSchema>;

export const MeetingSegmentSchema = z.object({
  id: Id,
  atMs: z.number().int().min(0),
  speaker: MeetingSpeakerSchema,
  speakerName: z.string().trim().max(120).optional(),
  text: z.string().trim().min(1).max(8_000),
  lang: z.string().max(16).optional(),
  note: z.boolean().optional(),
});
export type MeetingSegment = z.infer<typeof MeetingSegmentSchema>;

export const MeetingSchema = z.object({
  id: Id,
  title: z.string().max(300),
  mode: MeetingModeSchema,
  status: MeetingStatusSchema,
  language: MeetingLanguageSchema.default('auto'),
  botId: Id.optional(),
  threadId: Id.optional(),
  noteId: Id.optional(),
  taskIds: z.array(Id).max(200).default([]),
  summary: z.string().max(200_000).optional(),
  owner: z.string().optional(),
  shared: z.boolean().default(false),
  startedAt: Timestamp,
  endedAt: Timestamp.optional(),
  durationMs: z.number().int().min(0).default(0),
  segments: z.array(MeetingSegmentSchema).max(20_000).default([]),
  createdAt: Timestamp,
  updatedAt: Timestamp,
});
export type Meeting = z.infer<typeof MeetingSchema>;

export const MeetingSummarySchema = MeetingSchema.omit({ segments: true }).extend({
  segmentCount: z.number().int().min(0),
  preview: z.string().max(400),
});
export type MeetingSummary = z.infer<typeof MeetingSummarySchema>;

export const MeetingStartInputSchema = z.object({
  title: z.string().trim().max(300).optional(),
  mode: MeetingModeSchema.optional(),
  language: MeetingLanguageSchema.optional(),
  botId: Id.optional(),
  threadId: Id.optional(),
  shared: z.boolean().optional(),
  ended: z.boolean().optional(),
  durationMs: z.number().int().min(0).optional(),
  summary: z.string().max(200_000).optional(),
  segments: z.array(MeetingSegmentSchema).max(20_000).optional(),
});
export type MeetingStartInput = z.infer<typeof MeetingStartInputSchema>;

export const MeetingAppendInputSchema = z.object({
  id: Id,
  segments: z.array(MeetingSegmentSchema).min(1).max(200),
});

export const MeetingUpdatePatchSchema = z.object({
  title: z.string().trim().max(300).optional(),
  botId: Id.nullable().optional(),
  threadId: Id.nullable().optional(),
  noteId: Id.nullable().optional(),
  taskIds: z.array(Id).max(200).optional(),
  summary: z.string().max(200_000).optional(),
  shared: z.boolean().optional(),
});
export type MeetingUpdatePatch = z.infer<typeof MeetingUpdatePatchSchema>;

export const MeetingMethods = {
  'meetings.list': { params: z.object({ query: z.string().max(200).optional(), botId: Id.optional() }).default({}), result: z.object({ items: z.array(MeetingSummarySchema) }) },
  'meetings.get': { params: z.object({ id: Id }), result: MeetingSchema },
  'meetings.start': { params: MeetingStartInputSchema.default({}), result: MeetingSchema },
  'meetings.append': { params: MeetingAppendInputSchema, result: z.object({ count: z.number().int().min(0), updatedAt: Timestamp }) },
  'meetings.finish': { params: z.object({ id: Id, durationMs: z.number().int().min(0).optional(), summary: z.string().max(200_000).optional() }), result: MeetingSchema },
  'meetings.update': { params: z.object({ id: Id, patch: MeetingUpdatePatchSchema }), result: MeetingSchema },
  'meetings.remove': { params: z.object({ id: Id }), result: z.object({ ok: z.literal(true) }) },
} as const;

export const MeetingEvents = {
  'meetings.changed': z.object({ at: Timestamp, id: Id.optional() }),
} as const;
