import { PGlite } from '@electric-sql/pglite';
import { createDatabase, migrate, tenantDatabase } from '../server/database.mjs';

export async function testDatabase() {
  const engine = new PGlite();
  try {
    await engine.transaction(client => migrate({
      query:async sql => (await client.exec(sql)).at(-1)
    }));
    return {
      ...createDatabase(engine, operation => engine.transaction(operation)),
      tenant:shop => tenantDatabase(fn => engine.transaction(fn),shop),
      exec:sql => engine.exec(sql),
      close:() => engine.close()
    };
  } catch (error) {
    await engine.close();
    throw error;
  }
}
