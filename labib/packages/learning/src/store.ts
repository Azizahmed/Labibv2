/**
 * What learning keeps on this computer, in `<dataDir>/learning.json`: the global switch, each bot's own, the items
 * learned (kept and undone: an undone lesson is never learned again) and the reflection budget. Written whole, through
 * a temporary file and a rename; a file that can't be read starts afresh (nothing in it is the user's data: the
 * lessons themselves are in the bots' memories).
 */
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { emptyBudget, type BudgetState } from './limits';
import type { SignalKind } from './signals';

export const LEARNING_FILE = 'learning.json';
/** items kept: the oldest undone ones go first, then the oldest */
export const ITEMS_KEPT = 400;

/** a skill's text */
export interface SkillText { description: string; body: string }

export interface LearnedItem {
  id: string;
  botId: string;
  threadId?: string;
  kind: 'memory' | 'skill';
  /** what was learned, as the chat's line and the list say it */
  text: string;
  /** memory: the entry as written into MEMORY.md (`- [date] text`), to take that line out again; '': it was there already */
  entry?: string;
  /** skill: its folder name */
  skill?: string;
  signals: SignalKind[];
  createdAt: number;
  /**
   * `waiting`: nothing is written until the person keeps it. `discarded`: they said no (`undoneAt` is set too, so a
   * version that doesn't know this reads it as undone). None: it is kept, or was undone.
   */
  status?: 'waiting' | 'discarded';
  /** the person's own words a lesson was worked out from */
  quote?: string;
  /** a waiting skill: what would be written */
  proposal?: SkillText;
  /** a kept change to a skill: the text it replaced, which Undo puts back */
  before?: SkillText;
  undoneAt?: number;
  /** the chat's line about it (to mark it undone) */
  line?: { threadId: string; messageId: string; partIndex: number };
}

export interface LearningData {
  version: 1;
  /** the global switch (Settings › Instructions) */
  enabled: boolean;
  /** each bot's own switch, where the person set one (absent: the default, `defaultLearn`) */
  bots: Record<string, { learn: boolean }>;
  items: LearnedItem[];
  budget: BudgetState;
}

export const emptyData = (): LearningData => ({ version: 1, enabled: true, bots: {}, items: [], budget: emptyBudget() });

export class LearningStore {
  readonly file: string;
  data: LearningData;

  constructor(dataDir: string) {
    this.file = join(dataDir, LEARNING_FILE);
    this.data = this.load();
  }

  private load(): LearningData {
    try {
      const raw = JSON.parse(readFileSync(this.file, 'utf8')) as Partial<LearningData>;
      const base = emptyData();
      return {
        version: 1,
        enabled: typeof raw.enabled === 'boolean' ? raw.enabled : base.enabled,
        bots: raw.bots && typeof raw.bots === 'object' ? raw.bots : {},
        items: Array.isArray(raw.items) ? raw.items.filter((i) => i && typeof i.id === 'string' && typeof i.botId === 'string' && typeof i.text === 'string') : [],
        budget: raw.budget && typeof raw.budget === 'object' && raw.budget.threads && raw.budget.day ? raw.budget : base.budget,
      };
    } catch {
      return emptyData();
    }
  }

  save(): void {
    if (this.data.items.length > ITEMS_KEPT) {
      const undone = this.data.items.filter((i) => i.undoneAt).length;
      let over = this.data.items.length - ITEMS_KEPT;
      // the oldest undone first (their text still guards against learning them again while kept)
      this.data.items = this.data.items.filter((i) => !(over > 0 && undone > 0 && i.undoneAt && over-- > 0));
      if (this.data.items.length > ITEMS_KEPT) this.data.items = this.data.items.slice(-ITEMS_KEPT);
    }
    mkdirSync(dirname(this.file), { recursive: true });
    const tmp = `${this.file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify(this.data, null, 1), { mode: 0o600 });
    renameSync(tmp, this.file);
  }
}
