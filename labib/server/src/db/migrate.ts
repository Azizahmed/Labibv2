import pg from 'pg';
import { migrate } from './pg';

/** `pnpm --filter @labib/server migrate`: create the tables (idempotent: `CREATE ... IF NOT EXISTS`). The server also does it at start. */
const url = process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL is required'); process.exit(1); }
const pool = new pg.Pool({ connectionString: url });
migrate(pool).then(() => pool.end()).then(() => console.log('migrated')).catch((e) => { console.error(e); process.exit(1); });
