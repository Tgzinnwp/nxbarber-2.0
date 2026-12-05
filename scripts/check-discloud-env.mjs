import { adminCredentials } from '../server/admin-credentials.mjs';
import { appendFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

function fail(message) {
  console.error(message);
  process.exit(1);
}

const { DISCLOUD_APP_ID, DISCLOUD_TOKEN, NXBARBER_ENV_FILE, GITHUB_OUTPUT } = process.env;
if (!DISCLOUD_APP_ID?.trim()) fail('Configure a variável DISCLOUD_APP_ID no GitHub.');
if (!DISCLOUD_TOKEN?.trim()) fail('Configure o secret DISCLOUD_TOKEN no GitHub.');
if (!NXBARBER_ENV_FILE?.trim()) fail('Configure o secret NXBARBER_ENV_FILE no GitHub.');

const env = parseEnv(NXBARBER_ENV_FILE);
const database = URL.parse(env.DATABASE_URL || env.SUPABASE_DB_URL || env.POSTGRES_URL || '');
if (!database || !['postgres:', 'postgresql:'].includes(database.protocol)) {
  fail('Configure DATABASE_URL com a conexão PostgreSQL no NXBARBER_ENV_FILE.');
}
const origin = URL.parse(env.NXBARBER_PUBLIC_URL ?? '');
if (origin?.protocol !== 'https:' || ![origin.origin, origin.origin + '/'].includes(env.NXBARBER_PUBLIC_URL)) {
  fail('NXBARBER_PUBLIC_URL precisa ser a origem HTTPS do NxBarber.');
}
if (!/^(?:sk|rk)_live_[A-Za-z0-9]+$/.test(env.STRIPE_API_KEY ?? '')) {
  fail('STRIPE_API_KEY precisa ser uma chave Stripe de produção.');
}
if (!/^whsec_[A-Za-z0-9]+$/.test(env.STRIPE_WEBHOOK_SECRET ?? '')) {
  fail('STRIPE_WEBHOOK_SECRET precisa ser o segredo do webhook de produção.');
}
const admin = { username:env.NXBARBER_ADMIN_USERNAME, passwordHash:env.NXBARBER_ADMIN_PASSWORD_HASH, totpSecret:env.NXBARBER_ADMIN_TOTP_SECRET };
if (Object.values(admin).some(Boolean) && adminCredentials(admin).invalid.length) {
  fail('Confira as três variáveis administrativas geradas com scripts/setup-admin.mjs.');
}
const port = env.NXBARBER_PORT || env.PORT;
if (port && port !== '8080') {
  fail('Use a porta 8080 na Discloud.');
}

if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `public_url=${origin.origin}\n`);
console.log('Configuração de publicação validada.');
