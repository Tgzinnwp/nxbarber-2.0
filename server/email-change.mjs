import { createHash, randomBytes } from 'node:crypto';
import { ApiError, send } from './responses.mjs';

const digest = token => createHash('sha256').update(token).digest('hex');

export async function stageEmailChange(db,account,email,{mail,publicUrl}) {
  const current = await db.prepare('SELECT email FROM nxbarber.accounts WHERE id=? FOR UPDATE').get(account);
  if (!current) throw new ApiError('Conta indisponível.',404);
  if (current.email === email) {
    await db.prepare('DELETE FROM nxbarber.pending_email_changes WHERE account=?').run(account);
    return;
  }
  if (!mail) throw new ApiError('Configure o envio de e-mails para alterar o endereço da conta.',503);
  if (await db.prepare('SELECT id FROM nxbarber.accounts WHERE email=?').get(email)) throw new ApiError('E-mail indisponível.',409);
  await db.prepare('DELETE FROM nxbarber.pending_email_changes WHERE expires<=?').run(Date.now());
  const token = randomBytes(32).toString('hex');
  await db.prepare(`INSERT INTO nxbarber.pending_email_changes(account,previous_email,new_email,token_hash,expires) VALUES (?,?,?,?,?)
    ON CONFLICT(account) DO UPDATE SET previous_email=excluded.previous_email,new_email=excluded.new_email,
    token_hash=excluded.token_hash,expires=excluded.expires`).run(account,current.email,email,digest(token),Date.now()+1800000);
  const link = new URL('/confirmar-alteracao',publicUrl);
  link.hash = token;
  return async () => {
    await mail({email:current.email,purpose:'email-notice'});
    await mail({email,link:link.href,purpose:'email-change'});
  };
}

export async function confirmEmailChange(db,token) {
  if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token)) throw new ApiError('Link inválido.');
  try {
    await db.transaction(async () => {
      const pending = await db.prepare('SELECT account FROM nxbarber.pending_email_changes WHERE token_hash=?').get(digest(token));
      if (!pending) throw new ApiError('Link expirado ou utilizado.');
      await db.prepare('SELECT id FROM nxbarber.accounts WHERE id=? FOR UPDATE').get(pending.account);
      const change = await db.prepare('DELETE FROM nxbarber.pending_email_changes WHERE token_hash=? AND expires>? RETURNING *').get(digest(token),Date.now());
      if (!change) throw new ApiError('Link expirado ou utilizado.');
      const updated = await db.prepare('UPDATE nxbarber.accounts SET email=? WHERE id=? AND email=?').run(change.new_email,change.account,change.previous_email);
      if (!updated.changes) throw new ApiError('Solicite outra alteração.');
      await db.prepare('DELETE FROM nxbarber.sessions WHERE account=?').run(change.account);
      await db.prepare('DELETE FROM nxbarber.password_resets WHERE account=?').run(change.account);
      await db.prepare("INSERT INTO nxbarber.admin_audit(shop,action,detail,created) SELECT id,'email_confirmed','',? FROM nxbarber.shops WHERE owner=?").run(Date.now(),change.account);
    });
  } catch (error) {
    if (error.code === '23505') throw new ApiError('E-mail indisponível.',409);
    throw error;
  }
  return send({ok:true});
}
