import { AsyncLocalStorage } from 'node:async_hooks';
import { readFile } from 'node:fs/promises';
import { getCACertificates } from 'node:tls';
import pg from 'pg';

const schemaFile = new URL('../drizzle/postgres/001_initial.sql', import.meta.url);
const requiredVersions = [1,2,3];

async function schemaIsCurrent(pool) {
  try {
    const {rows} = await pool.query('SELECT version FROM nxbarber.schema_migrations');
    return requiredVersions.every(version => rows.some(row => row.version === version));
  } catch (error) {
    // A fresh database has no migration table yet.
    if (error.code === '42P01' || error.code === '3F000') return false;
    throw error;
  }
}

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

export function tenantDatabase(withTransaction,shop) {
  const scoped = operation => withTransaction(async client => {
    await client.query('SET LOCAL ROLE nxbarber_tenant');
    await client.query("SELECT set_config('nxbarber.shop', $1, true)",[shop]);
    return operation(client);
  });
  return createDatabase({query:(sql,params) => scoped(client => client.query(sql,params))},scoped);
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
  if (!(await client.query('SELECT 1 FROM schema_migrations WHERE version=3')).rows.length) {
    await client.query(await readFile(new URL('../drizzle/postgres/003_account_security.sql', import.meta.url), 'utf8'));
    await client.query('INSERT INTO schema_migrations VALUES (3)');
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
    if (!await schemaIsCurrent(pool)) {
      if (env.NXBARBER_RUN_MIGRATIONS === '0') throw new Error('Aplique as migrações do NxBarber antes de iniciar.');
      await withTransaction(migrate);
    }
    const db = createDatabase(pool,withTransaction);
    if (env.NXBARBER_TENANT_RLS === '1') {
      const {rows} = await pool.query(`SELECT current_user AS role, pg_has_role(current_user,'nxbarber_tenant','MEMBER') AS member`);
      if (rows[0].role !== 'nxbarber_backend' || !rows[0].member) throw new Error('Confira a credencial restrita e as permissões RLS.');
      await withTransaction(async client => {
        await client.query('SET LOCAL ROLE nxbarber_tenant');
        const guarded = await client.query(`SELECT bool_and(row_security_active(c.oid)) AS active
          FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
          WHERE n.nspname='nxbarber' AND c.relname IN ('bookings','shops','shop_responsibles','ledger','team','services','photos','shop_primary_barbers')`);
        if (!guarded.rows[0].active) throw new Error('Ative as políticas RLS do NxBarber antes de iniciar.');
      });
      db.forShop = shop => tenantDatabase(withTransaction,shop);
    }
    return { ...db, close:() => pool.end() };
  } catch (error) {
    await pool.end();
    throw error;
  }
}
