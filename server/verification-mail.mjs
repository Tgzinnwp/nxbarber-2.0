import { randomUUID } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const supportAddress = 'suporte@nxbarber.com';

function smtpConfig(smtpUrl) {
  const url = URL.parse(smtpUrl ?? '');
  if (!url?.hostname || !['smtp:', 'smtps:'].includes(url.protocol) || url.search || url.hash ||
    !['', '/'].includes(url.pathname)) throw new Error('Confira NXBARBER_SMTP_URL.');
  const secure = url.protocol === 'smtps:';
  return {
    host:url.hostname, port:Number(url.port) || (secure ? 465 : 587), secure, requireTLS:!secure,
    auth:url.username ? { user:decodeURIComponent(url.username), pass:decodeURIComponent(url.password) } : undefined
  };
}

export async function createVerificationMailer({ local, directory, smtpUrl, smtpPassword, from }) {
  if (local) {
    const outbox = join(directory, 'email-outbox');
    await mkdir(outbox, {recursive:true,mode:0o700});
    return ({email,link,purpose}) => writeFile(join(outbox,`${randomUUID()}.txt`),
      [email,link || purpose].join('\n')+'\n',{flag:'wx',mode:0o600});
  }
  if (!smtpPassword && !smtpUrl && !from) return null;
  const sender = smtpPassword ? supportAddress : from ?? supportAddress;
  if (!sender.trim() || /[\r\n]/.test(sender)) throw new Error('Confira NXBARBER_MAIL_FROM.');
  const connection = smtpPassword
    ? { host:'smtp.hostinger.com', port:465, secure:true, auth:{ user:supportAddress, pass:smtpPassword } }
    : smtpConfig(smtpUrl);
  const { default:nodemailer } = await import('nodemailer');
  const transport = nodemailer.createTransport({
    ...connection,
    connectionTimeout:10_000, greetingTimeout:10_000, socketTimeout:15_000,
    disableFileAccess:true, disableUrlAccess:true
  });
  return ({ email, link, purpose }) => transport.sendMail({
    from:sender, to:{ address:email, name:'' }, subject:purpose === 'email-notice' ? 'Solicitação de troca de e-mail no NxBarber' : purpose === 'email-change' ? 'Confirme o novo e-mail do NxBarber' : purpose === 'reset' ? 'Redefina sua senha do NxBarber' : 'Confirme seu e-mail no NxBarber',
    signal:AbortSignal.timeout(30_000),
    text:purpose === 'email-notice' ? 'A administração solicitou uma troca do seu e-mail de acesso. Se não reconhece a alteração, contate suporte@nxbarber.com.'
      : purpose === 'email-change' ? `Confirme o novo e-mail da sua conta em até 30 minutos: ${link}`
      : purpose === 'reset' ? `Abra este link para definir uma nova senha: ${link}\nO link expira em 30 minutos. Se você não solicitou a troca, ignore este e-mail.` : `Abra este link para confirmar seu e-mail e definir a senha da sua conta:\n\n${link}\n\nO link expira em até 30 minutos. Se você não solicitou um cadastro, pode ignorar este e-mail.`
  });
}
