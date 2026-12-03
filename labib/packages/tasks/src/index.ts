/**
 * My tasks («مهامي»): the person's tasks, on the computer in each workspace's data folder, never on the backend.
 * `.`: the pure parts (the rules, the book, the days); `./host`: the core's side (the file, the callers);
 * `./bridge`: the bots' task tools on AppuBot's MCP bridge.
 */
export { TaskBook, type TaskInput, type TaskBookOptions, type CaptureFrom } from './book';
export { canSee, checkChange, checkRemove, assignedToBot, capturedBy, TaskError, PERSON_VIAS, type TaskViewer } from './rules';
export { dayKey, fromDayKey, addDays, isDueNow, dueNowCount, parseTime, minutesOf, timeOf, lengthBetween, timeWords, durationWords, TIME_RE } from './dates';
export { TASK_TOOLS, TASK_TOOL_NAMES, TASKS_DEFAULT, TASKS_INSTRUCTION, type TaskToolName } from './spec';
export { createCalendarSync, wantsEvent, eventSig, eventOf, eventEnd, DEFAULT_EVENT_MINUTES, type CalendarEvent, type TaskCalendar, type CalendarSync } from './sync';
