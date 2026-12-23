/**
 * The thin repository layer: one `Table<Row>` per table, the same calls over Postgres (`pg.ts`) and in memory
 * (`memory.ts`). Equality, comparison and `in` filters, ordering and a limit are all the services need; anything
 * cleverer (claiming a job, counting a notice) is a named method of `Repo`.
 */
export type Cond<V> = V | null | { lt?: number; lte?: number; gt?: number; gte?: number; ne?: V | null; in?: V[] };
export type Where<T> = { [K in keyof T]?: Cond<T[K]> };
export interface FindOpts<T> { orderBy?: [keyof T & string, 'asc' | 'desc']; limit?: number }

export class UniqueViolation extends Error {
  constructor(public table: string, public columns: string) {
    super(`unique violation on ${table}(${columns})`);
    this.name = 'UniqueViolation';
  }
}

export interface Table<T extends { id: string }> {
  /** throws `UniqueViolation` */
  insert(row: T): Promise<T>;
  get(id: string): Promise<T | undefined>;
  find(where?: Where<T>, opts?: FindOpts<T>): Promise<T[]>;
  one(where: Where<T>): Promise<T | undefined>;
  /** returns the row after the change, undefined when there is none */
  update(id: string, patch: Partial<T>): Promise<T | undefined>;
  delete(id: string): Promise<boolean>;
  deleteWhere(where: Where<T>): Promise<number>;
  count(where?: Where<T>): Promise<number>;
}

export const isOperator = (c: unknown): c is Record<string, unknown> => typeof c === 'object' && c !== null && !Array.isArray(c);

/** one row matches a filter (the in-memory repository's test, and the one the pg repository's SQL mirrors) */
export function matches<T>(row: T, where: Where<T> | undefined): boolean {
  if (!where) return true;
  for (const key of Object.keys(where) as (keyof T)[]) {
    const cond = where[key] as Cond<unknown>;
    const v = row[key] as unknown;
    if (cond === null) { if (v !== null && v !== undefined) return false; continue; }
    if (isOperator(cond)) {
      const num = v as number;
      // nothing is before or after NULL, as in SQL (in JavaScript null is less than any time)
      if ((v === null || v === undefined) && ('lt' in cond || 'lte' in cond || 'gt' in cond || 'gte' in cond)) return false;
      if ('lt' in cond && !(num < (cond.lt as number))) return false;
      if ('lte' in cond && !(num <= (cond.lte as number))) return false;
      if ('gt' in cond && !(num > (cond.gt as number))) return false;
      if ('gte' in cond && !(num >= (cond.gte as number))) return false;
      if ('ne' in cond && (cond.ne === null ? v === null || v === undefined : v === cond.ne)) return false;
      if ('in' in cond && !(cond.in as unknown[]).includes(v)) return false;
      continue;
    }
    if (v !== cond) return false;
  }
  return true;
}
