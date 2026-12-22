import pg from 'pg';
import type { Col, TableDef } from './tables';
import { ALL_TABLES } from './tables';
import { isOperator, UniqueViolation, type FindOpts, type Table, type Where } from './table';

const snake = (k: string): string => k.replace(/[A-Z]/g, (m) => `_${m.toLowerCase()}`);
const sqlType: Record<Col['type'], string> = { text: 'text', int: 'integer', bigint: 'bigint', bool: 'boolean', json: 'jsonb' };

/** the CREATE statements, from the same definitions the in-memory repository uses */
export function ddl(): string[] {
  const out: string[] = [];
  for (const def of ALL_TABLES as readonly TableDef<never>[]) {
    const cols = Object.entries(def.cols as Record<string, Col>).map(([k, c]) => `${snake(k)} ${sqlType[c.type]}${k === 'id' ? ' PRIMARY KEY' : c.nullable ? '' : ' NOT NULL'}`);
    for (const u of def.unique ?? []) cols.push(`UNIQUE (${u.map(snake).join(', ')})`);
    out.push(`CREATE TABLE IF NOT EXISTS ${def.name} (${cols.join(', ')})`);
    for (const ix of def.index ?? []) out.push(`CREATE INDEX IF NOT EXISTS ${def.name}_${ix.map(snake).join('_')}_idx ON ${def.name} (${ix.map(snake).join(', ')})`);
  }
  return out;
}

/** the columns a table made by an older version lacks. Only one that may be null can be added: its rows have none. */
async function newColumns(pool: pg.Pool): Promise<string[]> {
  const r = await pool.query('SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = current_schema()');
  const has = new Map<string, Set<string>>();
  for (const x of r.rows as { table_name: string; column_name: string }[]) (has.get(x.table_name) ?? has.set(x.table_name, new Set()).get(x.table_name)!).add(x.column_name);
  const out: string[] = [];
  for (const def of ALL_TABLES as readonly TableDef<never>[]) {
    const cols = has.get(def.name);
    if (!cols) continue;
    for (const [k, c] of Object.entries(def.cols as Record<string, Col>)) {
      if (cols.has(snake(k))) continue;
      if (!c.nullable) throw new Error(`${def.name}.${snake(k)} is new and may not be null: rows already there have no value for it`);
      out.push(`ALTER TABLE ${def.name} ADD COLUMN IF NOT EXISTS ${snake(k)} ${sqlType[c.type]}`);
    }
  }
  return out;
}

export async function migrate(pool: pg.Pool): Promise<void> {
  await pool.query('SELECT pg_advisory_lock(7_700_001)');
  try {
    // columns first: an index below may be on a new one
    for (const stmt of await newColumns(pool)) await pool.query(stmt);
    for (const stmt of ddl()) await pool.query(stmt);
  } finally {
    await pool.query('SELECT pg_advisory_unlock(7_700_001)');
  }
}

export class PgTable<T extends { id: string }> implements Table<T> {
  private keys: string[];
  constructor(private pool: pg.Pool | pg.PoolClient, private def: TableDef<T>) {
    this.keys = Object.keys(def.cols);
  }

  private col(k: string): Col {
    const c = (this.def.cols as Record<string, Col>)[k];
    if (!c) throw new Error(`${this.def.name} has no column ${k}`);
    return c;
  }
  private enc(k: string, v: unknown): unknown {
    if (v === undefined) return null;
    return this.col(k).type === 'json' && v !== null ? JSON.stringify(v) : v;
  }
  private dec(r: Record<string, unknown>): T {
    const out: Record<string, unknown> = {};
    for (const k of this.keys) {
      const v = r[snake(k)];
      const c = this.col(k);
      out[k] = v === null || v === undefined ? null : c.type === 'bigint' ? Number(v) : v;
    }
    return out as T;
  }

  private where(where: Where<T> | undefined, params: unknown[]): string {
    const parts: string[] = [];
    for (const [k, cond] of Object.entries(where ?? {})) {
      const c = snake(k);
      this.col(k);
      if (cond === null) { parts.push(`${c} IS NULL`); continue; }
      if (isOperator(cond)) {
        for (const [op, v] of Object.entries(cond)) {
          if (op === 'in') { params.push(v); parts.push(`${c} = ANY($${params.length})`); continue; }
          if (op === 'ne') { if (v === null) parts.push(`${c} IS NOT NULL`); else { params.push(v); parts.push(`${c} IS DISTINCT FROM $${params.length}`); } continue; }
          const sym = ({ lt: '<', lte: '<=', gt: '>', gte: '>=' } as Record<string, string>)[op];
          if (!sym) throw new Error(`unknown operator ${op}`);
          params.push(v);
          parts.push(`${c} ${sym} $${params.length}`);
        }
        continue;
      }
      params.push(this.enc(k, cond));
      parts.push(`${c} = $${params.length}`);
    }
    return parts.length ? ` WHERE ${parts.join(' AND ')}` : '';
  }

  private uniq(e: unknown): never | void {
    const err = e as { code?: string; constraint?: string; detail?: string };
    if (err?.code === '23505') throw new UniqueViolation(this.def.name, err.constraint ?? err.detail ?? '');
  }

  async insert(row: T): Promise<T> {
    const cols = this.keys.map(snake);
    const vals = this.keys.map((k) => this.enc(k, (row as Record<string, unknown>)[k]));
    try {
      await this.pool.query(`INSERT INTO ${this.def.name} (${cols.join(', ')}) VALUES (${cols.map((_, i) => `$${i + 1}`).join(', ')})`, vals);
    } catch (e) { this.uniq(e); throw e; }
    return row;
  }
  async get(id: string): Promise<T | undefined> {
    const r = await this.pool.query(`SELECT * FROM ${this.def.name} WHERE id = $1`, [id]);
    return r.rows[0] ? this.dec(r.rows[0]) : undefined;
  }
  async find(where?: Where<T>, opts: FindOpts<T> = {}): Promise<T[]> {
    const params: unknown[] = [];
    let sql = `SELECT * FROM ${this.def.name}${this.where(where, params)}`;
    if (opts.orderBy) { this.col(opts.orderBy[0]); sql += ` ORDER BY ${snake(opts.orderBy[0])} ${opts.orderBy[1] === 'desc' ? 'DESC' : 'ASC'}`; }
    if (opts.limit !== undefined) { params.push(opts.limit); sql += ` LIMIT $${params.length}`; }
    const r = await this.pool.query(sql, params);
    return r.rows.map((x) => this.dec(x));
  }
  async one(where: Where<T>): Promise<T | undefined> { return (await this.find(where, { limit: 1 }))[0]; }
  async update(id: string, patch: Partial<T>): Promise<T | undefined> {
    const entries = Object.entries(patch).filter(([k, v]) => k !== 'id' && v !== undefined);
    if (!entries.length) return this.get(id);
    const params: unknown[] = entries.map(([k, v]) => this.enc(k, v));
    const sets = entries.map(([k], i) => `${snake(k)} = $${i + 1}`);
    params.push(id);
    try {
      const r = await this.pool.query(`UPDATE ${this.def.name} SET ${sets.join(', ')} WHERE id = $${params.length} RETURNING *`, params);
      return r.rows[0] ? this.dec(r.rows[0]) : undefined;
    } catch (e) { this.uniq(e); throw e; }
  }
  async delete(id: string): Promise<boolean> {
    const r = await this.pool.query(`DELETE FROM ${this.def.name} WHERE id = $1`, [id]);
    return (r.rowCount ?? 0) > 0;
  }
  async deleteWhere(where: Where<T>): Promise<number> {
    const params: unknown[] = [];
    const r = await this.pool.query(`DELETE FROM ${this.def.name}${this.where(where, params)}`, params);
    return r.rowCount ?? 0;
  }
  async count(where?: Where<T>): Promise<number> {
    const params: unknown[] = [];
    const r = await this.pool.query(`SELECT count(*)::int AS n FROM ${this.def.name}${this.where(where, params)}`, params);
    return r.rows[0].n as number;
  }
}
