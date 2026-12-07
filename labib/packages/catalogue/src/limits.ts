/** The format's limits (Labib (Rust) `labib-store/src/catalogue/format.rs` and the `labib-core` limits it checks). */
export const ENTRY_HEADER = 'labib-catalogue-entry 1';
export const INDEX_HEADER = 'labib-catalogue-index 1';
export const INDEX_MAX = 64 * 1024;
export const ENTRY_MAX = 640 * 1024;
export const ENTRIES_MAX = 200;
export const ID_MAX = 40;
export const TITLE_MAX = 60;
export const DESCRIPTION_MAX = 300;
export const TAGS_MAX = 8;
export const TAG_MAX = 24;
export const VERSION_MAX = 1_000_000;
export const AGENT_SKILLS_MAX = 8;
export const PATH_MAX = 200;

/** a room's name */
export const ROOM_NAME_MAX = 60;
/** the most agents of a team (Labib (Rust) has 6; the Creator studio hires its eight creators in one room) */
export const MAX_MEMBERS = 8;
export const AGENT_NAME_MAX = 40;
export const ROLE_MAX = 120;
/** a role line (`role line:`, wave 2 item 3): the few words under an agent's name in the agents list (the protocol's `ROLE_LIMITS`) */
export const ROLE_LINE_MAX = 40;
export const ROLE_LINE_WORDS = 5;
/** an agent's soul (or a starter's work) */
export const AGENT_INSTRUCTIONS_MAX = 4_000;
/** names no agent of the catalogue has, in any case: Labib's own */
export const RESERVED_NAMES: readonly string[] = ['Labib', 'لبيب'];
/** the room's hops */
export const MAX_HOPS = 10;
export const DEFAULT_HOPS = 3;

/** a starter's first words, and the first question's limits */
export const GREETING_MAX = 800;
export const QUESTION_MAX = 160;
export const QUESTION_NOTE_MAX = 240;
export const CHOICE_MAX = 80;
export const CHOICES_MIN = 2;
export const CHOICES_MAX = 5;

/** a skill's limits */
export const SKILL_NAME_MAX = 64;
export const SKILL_DESCRIPTION_MAX = 200;
export const SKILL_INSTRUCTIONS_MAX = 16_000;
export const SKILL_FILES_MAX = 20;
export const SKILL_FILE_MAX_BYTES = 64 * 1024;
export const SKILL_FILES_MAX_BYTES = 256 * 1024;
export const SKILL_FILE_DEPTH_MAX = 3;

/** a ready agent's other parts (beside its skills): what it starts knowing, its suggested routines, the apps it needs */
export const KNOWLEDGE_LINES_MAX = 20;
export const KNOWLEDGE_LINE_MAX = 300;
export const ROUTINES_MAX = 6;
export const ROUTINE_NAME_MAX = 60;
export const ROUTINE_WHAT_MAX = 1_000;
export const APPS_MAX = 8;
/** an app's slug (`gmail`) or a site's domain (`site:x.com`) */
export const APP_MAX = 80;
/** `every <n>h` */
export const EVERY_HOURS_MAX = 12;
