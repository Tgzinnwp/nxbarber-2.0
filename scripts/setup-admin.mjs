import { randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { hashAdminPassword, newAuthenticatorKey } from '../server/admin-credentials.mjs';

const username = process.argv[2]?.trim();
if (username === '--hash-senha') {
  if (!process.stdin.isTTY) {
    console.error('Abra um terminal interativo para digitar sua senha.');
    process.exit(1);
  }
  const muted = new Writable({ write(chunk, encoding, done) { done(); } });
  const input = createInterface({ input:process.stdin, output:muted, terminal:true, historySize:0 });
  let password;
  try {
    process.stdout.write('Digite sua senha administrativa (oculta): ');
    password = await input.question('');
  } finally {
    input.close();
    process.stdout.write('\n');
  }
  if (!password.length || password.length > 128) {
    console.error('Use uma senha de 1 a 128 caracteres.');
    process.exit(1);
  }
  console.log('Valor de NXBARBER_ADMIN_PASSWORD_HASH para o hPanel:');
  console.log(await hashAdminPassword(password));
} else {
  await generateCredentials(username);
}

async function generateCredentials(username) {
  if (!username || username.length > 254 || /[\r\n]/.test(username)) {
    console.error('Uso: node scripts/setup-admin.mjs SEU_USUARIO ou node scripts/setup-admin.mjs --hash-senha');
    process.exit(1);
  }
  const password = randomBytes(24).toString('base64url');
  const secret = newAuthenticatorKey();
  console.log('Guarde a senha de login em seu gerenciador de senhas:', password);
  console.log('Copie cada variável para o hPanel:');
  console.log('NXBARBER_ADMIN_USERNAME=' + username);
  console.log('NXBARBER_ADMIN_PASSWORD_HASH=' + await hashAdminPassword(password));
  console.log('NXBARBER_ADMIN_TOTP_SECRET=' + secret);
  console.log('No Google Authenticator, adicione uma chave de configuração baseada em tempo. Use o nome NxBarber e o valor de NXBARBER_ADMIN_TOTP_SECRET.');
}
