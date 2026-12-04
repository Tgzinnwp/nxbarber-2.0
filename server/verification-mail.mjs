import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

export async function createVerificationMailer({ local, directory, smtpUrl, from }) {
  if (local) {
    const outbox = join(directory, 'email-outbox');
    await mkdir(outbox, { recursive:true, mode:0o700 });
    return ({ email, link }) => writeFile(join(outbox, `${randomUUID()}.txt`), `${email}\n${link}\n`, { flag:'wx', mode:0o600 });
  }
  if (!smtpUrl && !from) return null;
  const url = URL.parse(smtpUrl ?? '');
  if (!url?.hostname || !['smtp:', 'smtps:'].includes(url.protocol) || url.search || url.hash ||
    !['', '/'].includes(url.pathname) || !from?.trim() || /[\r\n]/.test(from)) {
    throw new Error('Confira NXBARBER_SMTP_URL e NXBARBER_MAIL_FROM.');
  }
  const secure = url.protocol === 'smtps:';
  const { default:nodemailer } = await import('nodemailer');
  const transport = nodemailer.createTransport({
    host:url.hostname, port:Number(url.port) || (secure ? 465 : 587), secure, requireTLS:!secure,
    auth:url.username ? { user:decodeURIComponent(url.username), pass:decodeURIComponent(url.password) } : undefined,
    connectionTimeout:10_000, greetingTimeout:10_000, socketTimeout:15_000,
    disableFileAccess:true, disableUrlAccess:true
  });
  return ({ email, link }) => transport.sendMail({
    from, to:{ address:email, name:'' }, subject:'Confirme seu e-mail no NxBarber',
    signal:AbortSignal.timeout(30_000),
    text:`Abra este link para confirmar seu e-mail e definir a senha da sua conta:\n\n${link}\n\nO link expira em até 30 minutos. Se você não solicitou um cadastro, pode ignorar este e-mail.`
  });
}
