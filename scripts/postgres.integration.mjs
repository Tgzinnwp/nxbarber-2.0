import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { openDatabase } from '../server/database.mjs';

test('conexões PostgreSQL independentes aplicam a migração uma vez e respeitam o bloqueio da barbearia', async t => {
  const url = URL.parse(process.env.NXBARBER_TEST_DATABASE_URL || '');
  assert.ok(url && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname), 'Use um PostgreSQL local de teste.');
  const options = { DATABASE_URL:url.href };
  const [first, second] = await Promise.all([openDatabase(options), openDatabase(options)]);
  t.after(() => Promise.all([first.close(), second.close()]));
  const migration = await first.prepare('SELECT count(*) AS total FROM nxbarber.schema_migrations WHERE version=1').get();
  assert.equal(migration.total, 1);
  const id = randomUUID();
  await first.prepare(`INSERT INTO nxbarber.shops (id,owner,name,slug,plan,cycle,created)
    VALUES (?,?,?,?,'starter','monthly',?)`).run(id, id, 'Teste de integração', id, Date.now());
  try {
    const reserve = db => db.withShopLock(id, async () => {
      const existing = await db.prepare('SELECT id FROM nxbarber.team WHERE shop=?').get(id);
      if (existing) return false;
      await db.prepare('INSERT INTO nxbarber.team (id,shop,name) VALUES (?,?,?)').run(randomUUID(), id, 'Titular');
      return true;
    });
    const results = await Promise.all([reserve(first), reserve(second)]);
    assert.deepEqual(results.sort(), [false, true]);
    await assert.rejects(first.transaction(async () => {
      await first.prepare('DELETE FROM nxbarber.team WHERE shop=?').run(id);
      throw new Error('Reverter teste');
    }), /Reverter teste/);
    assert.ok(await second.prepare('SELECT id FROM nxbarber.team WHERE shop=?').get(id));
  } finally {
    await first.prepare('DELETE FROM nxbarber.team WHERE shop=?').run(id);
    await first.prepare('DELETE FROM nxbarber.shops WHERE id=?').run(id);
  }
});
