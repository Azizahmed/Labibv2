import { clone } from '../util';
import type { TableDef } from './tables';
import { matches, UniqueViolation, type FindOpts, type Table, type Where } from './table';

/** The repository in memory: what the fake-repo tests and `MEMORY_DB=1` use. Same unique rules as the SQL. */
export class MemoryTable<T extends { id: string }> implements Table<T> {
  private rows = new Map<string, T>();
  constructor(private def: TableDef<T>) {}

  private checkUnique(row: T, ignoreId?: string): void {
    for (const cols of this.def.unique ?? []) {
      const vals = cols.map((c) => (row as Record<string, unknown>)[c]);
      if (vals.some((v) => v === null || v === undefined)) continue; // NULLs are distinct, as in SQL
      for (const other of this.rows.values()) {
        if (other.id === ignoreId) continue;
        if (cols.every((c, i) => (other as Record<string, unknown>)[c] === vals[i])) throw new UniqueViolation(this.def.name, cols.join(','));
      }
    }
  }

  async insert(row: T): Promise<T> {
    if (this.rows.has(row.id)) throw new UniqueViolation(this.def.name, 'id');
    this.checkUnique(row);
    this.rows.set(row.id, clone(row));
    return clone(row);
  }
  async get(id: string): Promise<T | undefined> { return clone(this.rows.get(id)); }
  /** a row, and those a filter matches, read at once (an atomic step reads and writes with no await in between) */
  now(id: string): T | undefined { return clone(this.rows.get(id)); }
  allNow(where: Where<T>): T[] { return [...this.rows.values()].filter((r) => matches(r, where)).map((r) => clone(r)); }
  async find(where?: Where<T>, opts: FindOpts<T> = {}): Promise<T[]> {
    let out = [...this.rows.values()].filter((r) => matches(r, where));
    if (opts.orderBy) {
      const [k, dir] = opts.orderBy;
      out.sort((a, b) => {
        const x = a[k] as number | string, y = b[k] as number | string;
        return (x < y ? -1 : x > y ? 1 : 0) * (dir === 'desc' ? -1 : 1);
      });
    }
    if (opts.limit !== undefined) out = out.slice(0, opts.limit);
    return out.map((r) => clone(r));
  }
  async one(where: Where<T>): Promise<T | undefined> { return (await this.find(where, { limit: 1 }))[0]; }
  async update(id: string, patch: Partial<T>): Promise<T | undefined> {
    const cur = this.rows.get(id);
    if (!cur) return undefined;
    const next = { ...cur, ...clone(patch), id } as T;
    this.checkUnique(next, id);
    this.rows.set(id, next);
    return clone(next);
  }
  /** change one row by what it holds now, with no await in between (the memory repository's atomic update); `null`: no change */
  async mutate(id: string, f: (row: T) => Partial<T> | null): Promise<T | undefined> {
    const cur = this.rows.get(id);
    const patch = cur ? f(clone(cur)) : null;
    if (!cur || !patch) return undefined;
    const next = { ...cur, ...clone(patch), id } as T;
    this.checkUnique(next, id);
    this.rows.set(id, next);
    return clone(next);
  }
  async delete(id: string): Promise<boolean> { return this.rows.delete(id); }
  async deleteWhere(where: Where<T>): Promise<number> {
    let n = 0;
    for (const [id, r] of this.rows) if (matches(r, where)) { this.rows.delete(id); n += 1; }
    return n;
  }
  async count(where?: Where<T>): Promise<number> { return [...this.rows.values()].filter((r) => matches(r, where)).length; }
}
