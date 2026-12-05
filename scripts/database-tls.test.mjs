import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import { test } from 'node:test';
import { databaseTLS } from '../server/database.mjs';

test('o pooler e o host direto confiam na CA pública do Supabase com validação TLS', async () => {
  for (const host of ['aws-0-us-east-1.pooler.supabase.com', 'db.example.supabase.co']) {
    const tls = await databaseTLS(new URL('postgresql://' + host));
    assert.equal(tls.rejectUnauthorized, true);
    const root = new X509Certificate(tls.ca.at(-1));
    assert.equal(root.ca, true);
    assert.equal(root.fingerprint256, '80:70:25:AD:50:D4:ED:21:9D:2C:9C:7D:29:9C:00:4F:82:4E:B0:0C:F7:F6:5A:FE:F6:07:D0:7B:72:E6:CA:FA');
  }
});

test('a configuração explícita da CA tem prioridade e outros provedores usam a confiança do Node', async () => {
  assert.deepEqual(await databaseTLS(new URL('postgresql://aws-0-us-east-1.pooler.supabase.com'), 'a\\nb'), {rejectUnauthorized:true, ca:'a\nb'});
  assert.deepEqual(await databaseTLS(new URL('postgresql://pooler.supabase.com.example.org')), {rejectUnauthorized:true});
  assert.equal(await databaseTLS(new URL('postgresql://localhost')), false);
  assert.deepEqual(await databaseTLS(new URL('postgresql://localhost?sslmode=verify-full')), {rejectUnauthorized:true});
});
