import pg from 'pg';

/**
 * Before any test: on GitHub there must be a database. Without DATABASE_URL the Postgres tests are skipped, and some
 * others (home.test.ts) run on memory instead without saying so, so a run there would pass having proved nothing about
 * Postgres. Elsewhere it is up to whoever runs them. After the tests it says how much was run on it.
 */
export default async function setup(): Promise<(() => Promise<void>) | void> {
  const url = process.env.DATABASE_URL;
  if (!url) {
    if (process.env.GITHUB_ACTIONS) throw new Error('DATABASE_URL is not set: on GitHub the Postgres tests must run (the postgres service in .github/workflows/labib-ci.yml)');
    return;
  }
  const ask = async (sql: string): Promise<string> => {
    const db = new pg.Client({ connectionString: url });
    await db.connect();
    try { return String(Object.values((await db.query(sql)).rows[0] as Record<string, unknown>)[0]); } finally { await db.end(); }
  };
  // each test, or each file, makes a schema of its own (helpers.ts, pgSchemaUrl)
  const schemas = async () => Number(await ask("SELECT count(*) FROM pg_namespace WHERE nspname LIKE 't\\_%'"));
  const version = await ask('SHOW server_version'), before = await schemas();
  console.log(`The database tests run on PostgreSQL ${version}`);
  return async () => console.log(`The database tests made ${await schemas() - before} schemas on PostgreSQL ${version}`);
}
