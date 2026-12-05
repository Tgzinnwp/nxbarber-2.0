import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile } from 'node:fs/promises';
import { getCACertificates } from 'node:tls';
import pg from 'pg';

const schemaFile = new URL('../drizzle/postgres/001_initial.sql', import.meta.url);

export function createDatabase(connection, withTransaction) {
  const context = new AsyncLocalStorage();
  const current = () => context.getStore() ?? connection;
  const db = {
    prepare(sql) {
      let index = 0;
      const text = sql.replace(/\?/g, () => '$' + ++index);
      const query = params => current().query(text, params);
      return {
        async get(...params) { return (await query(params)).rows[0]; },
        async all(...params) { return (await query(params)).rows; },
        async run(...params) {
          const result = await query(params);
          return { changes:result.rowCount ?? result.affectedRows };
        }
      };
    },
    transaction(operation) {
      if (context.getStore()) return operation();
      return withTransaction(client => context.run(client, operation));
    },
    withShopLock(shop, operation) {
      return db.transaction(async () => {
        await db.prepare('SELECT id FROM nxbarber.shops WHERE id=? FOR UPDATE').get(shop);
        return operation();
      });
    }
  };
  return db;
}

export async function migrate(client) {
  await client.query('SELECT pg_advisory_xact_lock(1876150942, 1)');
  await client.query('CREATE SCHEMA IF NOT EXISTS nxbarber');
  await client.query('SET LOCAL search_path TO nxbarber, pg_catalog');
  await client.query('CREATE TABLE IF NOT EXISTS schema_migrations (version integer PRIMARY KEY)');
  const applied = await client.query('SELECT 1 FROM schema_migrations WHERE version=1');
  if (!applied.rows.length) {
    const schema = await readFile(schemaFile, 'utf8');
    await client.query(schema);
    await client.query('INSERT INTO schema_migrations VALUES (1)');
  }
  const adminMigration = await client.query('SELECT 1 FROM schema_migrations WHERE version=2');
  if (!adminMigration.rows.length) {
    await client.query(await readFile(new URL('../drizzle/postgres/002_admin_mfa.sql', import.meta.url), 'utf8'));
    await client.query('INSERT INTO schema_migrations VALUES (2)');
  }
}

export async function databaseTLS(url, configuredCA) {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
  if (local && !['require', 'verify-ca', 'verify-full'].includes(url.searchParams.get('sslmode'))) return false;
  const ca = configuredCA?.trim().replace(/\\n/g, '\n');
  if (ca) return { rejectUnauthorized:true, ca };
  const host = url.hostname.toLowerCase();
  if (host.endsWith('.pooler.supabase.com') || /^db\.[a-z0-9]+\.supabase\.co$/.test(host)) {
    const supabaseCA = await readFile(new URL('./supabase-root-2021.pem', import.meta.url), 'utf8');
    return { rejectUnauthorized:true, ca:[...getCACertificates('default'), supabaseCA] };
  }
  return { rejectUnauthorized:true };
}

export async function openDatabase(env = process.env) {
  const url = URL.parse(env.DATABASE_URL || env.SUPABASE_DB_URL || env.POSTGRES_URL || '');
  if (!url || !['postgres:', 'postgresql:'].includes(url.protocol)) {
    throw new Error('Configure DATABASE_URL com a conexão PostgreSQL do NxBarber.');
  }
  const ssl = await databaseTLS(url, env.DATABASE_SSL_CA);
  for (const key of ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat']) url.searchParams.delete(key);
  const pool = new pg.Pool({
    connectionString:url.href, max:5, connectionTimeoutMillis:10000,
    ssl,
    types:{ getTypeParser:(oid, format) => oid === 20 && format !== 'binary' ? Number : pg.types.getTypeParser(oid, format) }
  });
  pool.on('error', error => console.error('Falha em conexão ociosa com PostgreSQL:', error.code));
  async function withTransaction(operation) {
    const client = await pool.connect();
    let discard = false;
    try {
      await client.query('BEGIN');
      const result = await operation(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      try { await client.query('ROLLBACK'); } catch { discard = true; }
      throw error;
    } finally {
      client.release(discard);
    }
  }
  try {
    await withTransaction(migrate);
    return { ...createDatabase(pool, withTransaction), close:() => pool.end() };
  } catch (error) {
    await pool.end();
    throw error;
  }
}
