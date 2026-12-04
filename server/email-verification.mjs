import { createHash, randomBytes } from 'node:crypto';
import { ApiError } from './responses.mjs';

const lifetime = 30 * 60 * 1000;
const retryDelay = 60 * 1000;
const tokenHash = token => createHash('sha256').update(token).digest('hex');
const plans = new Set(['starter', 'profissional', 'business']);
const mailbox = /^[a-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[a-z0-9!#$%&'*+/=?^_`{|}~-]+)*@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
export const invalidConfirmation = () => new ApiError('Este link expirou ou já foi usado. Solicite outro link de confirmação.');

export function createEmailVerification(db, { publicUrl, mail }) {
  let sending = false;

  return {
    request(email, { plan, cycle }) {
      if (!mailbox.test(email) || email.indexOf('@') > 64) throw new ApiError('Informe um e-mail válido.');
      if (!mail) throw new ApiError('O cadastro está temporariamente indisponível. Tente novamente mais tarde.', 503);
      const now = Date.now();
      // The public request does the same work for every valid address. Delivery runs separately.
      db.prepare(`INSERT INTO email_verifications (email,plan,cycle,expires,next_attempt) VALUES (?,?,?,?,?)
        ON CONFLICT(email) DO UPDATE SET plan=excluded.plan,cycle=excluded.cycle,
          expires=excluded.expires,next_attempt=excluded.next_attempt,token_hash=NULL
        WHERE email_verifications.expires<=excluded.next_attempt`)
        .run(email, plans.has(plan) ? plan : 'profissional', cycle === 'annual' ? cycle : 'monthly', now + lifetime, now);
    },

    valid(token) {
      return typeof token === 'string' && /^[a-f0-9]{64}$/.test(token) &&
        Boolean(db.prepare('SELECT 1 FROM email_verifications WHERE token_hash=? AND expires>?').get(tokenHash(token), Date.now()));
    },

    consume(token, now) {
      return db.prepare('DELETE FROM email_verifications WHERE token_hash=? AND expires>? RETURNING email,plan,cycle')
        .get(tokenHash(token), now);
    },

    async deliver() {
      if (!mail || sending) return;
      sending = true;
      try {
        const now = Date.now();
        db.prepare('DELETE FROM email_verifications WHERE expires<=?').run(now);
        const pending = db.prepare('SELECT email FROM email_verifications WHERE next_attempt<=? ORDER BY next_attempt LIMIT 10').all(now);
        const claim = db.prepare(`UPDATE email_verifications SET token_hash=?, next_attempt=?
          WHERE email=? AND expires>? AND next_attempt<=?`);
        const finish = db.prepare('UPDATE email_verifications SET next_attempt=NULL WHERE email=? AND token_hash IS ?');
        const account = db.prepare('SELECT 1 FROM accounts WHERE email=?');
        for (const { email } of pending) {
          const alreadyActive = Boolean(account.get(email));
          const token = alreadyActive ? null : randomBytes(32).toString('hex');
          const hash = token && tokenHash(token);
          const started = Date.now();
          if (!claim.run(hash, started + retryDelay, email, started, now).changes) continue;
          try {
            if (token) {
              const link = new URL('/confirmar-email', publicUrl);
              link.hash = token;
              await mail({ email, link:link.href });
            }
            finish.run(email, hash);
          } catch {
            console.error('Falha no envio de confirmação do NxBarber. O envio será tentado novamente.');
          }
        }
      } finally {
        sending = false;
      }
    }
  };
}
