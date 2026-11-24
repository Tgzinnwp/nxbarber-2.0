import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ApiError, send } from './responses.mjs';

const derive = promisify(scrypt);
const cost = { N:32768, r:8, p:1, maxmem:64 * 1024 * 1024 };
const sessionSeconds = 7 * 24 * 60 * 60;
const attemptWindow = 15 * 60 * 1000;
const fallbackSalt = randomBytes(16).toString('hex');
const digest = (token) => createHash('sha256').update(token).digest('hex');

export function createAuth(db, { production, localOwner }) {
  const cookieName = production ? '__Host-nxbarber_session' : 'nxbarber_session';
  const cookie = (token, seconds) => `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${production ? '; Secure' : ''}`;
  const tokenFrom = (request) => (request.headers.get('cookie') || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const sessionFrom = (request) => {
    const token = tokenFrom(request);
    return token && /^[a-f\d]{64}$/.test(token) ? digest(token) : null;
  };

  const attempts = new Map();
  let nextPrune = 0;
  let active = 0;
  function limitAttempts(email, now) {
    if (now >= nextPrune) {
      for (const [key, value] of attempts) {
        if (value.expires <= now) attempts.delete(key);
      }
      nextPrune = now + attemptWindow;
    }
    const entry = attempts.get(email);
    if (entry && entry.expires > now) {
      if (entry.count >= 8) throw new ApiError('Muitas tentativas. Aguarde alguns minutos.', 429);
      entry.count++;
    } else {
      if (attempts.size >= 5000) throw new ApiError('Muitas tentativas. Aguarde alguns minutos.', 429);
      attempts.set(email, {count:1, expires:now + attemptWindow});
    }
  }

  return {
    owner(request) {
      if (localOwner) return 'nxbarber-local-owner';
      const session = sessionFrom(request);
      if (!session) return null;
      return db.prepare('SELECT account FROM sessions WHERE token_hash=? AND expires>?').get(session,Date.now())?.account;
    },

    async handle(request, action) {
      if (action === 'logout') {
        const session = sessionFrom(request);
        if (session) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(session);
        return send({ok:true},200,{'set-cookie':cookie('',0)});
      }
      if (action !== 'register' && action !== 'login') throw new ApiError('Rota não encontrada.', 404);
      const body = await request.json();
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      const password = body?.password;
      const register = action === 'register';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Informe um e-mail válido.');
      if (typeof password !== 'string' || password.length < (register ? 12 : 1) || password.length > 128) {
        throw new ApiError(register ? 'Use uma senha de 12 a 128 caracteres.' : 'Informe sua senha.');
      }
      if (active >= 4) throw new ApiError('Muitas tentativas. Aguarde alguns instantes.', 429);
      const now = Date.now();
      limitAttempts(email,now);
      const account = db.prepare('SELECT id,salt,password_hash FROM accounts WHERE email=?').get(email);
      const salt = register ? randomBytes(16).toString('hex') : account?.salt ?? fallbackSalt;
      let passwordHash;
      active++;
      try {
        passwordHash = await derive(password,salt,64,cost);
      } finally {
        active--;
      }
      if (register && account) throw new ApiError('Esse e-mail já tem uma conta. Entre no painel.', 409);
      if (!register && (!account || !timingSafeEqual(Buffer.from(account.password_hash,'hex'),passwordHash))) {
        throw new ApiError('E-mail ou senha inválidos.', 401);
      }
      const accountId = account?.id ?? randomUUID();
      const token = randomBytes(32).toString('hex');
      const previous = sessionFrom(request);
      db.exec('BEGIN');
      try {
        if (register) db.prepare('INSERT INTO accounts (id,email,salt,password_hash) VALUES (?,?,?,?)').run(accountId,email,salt,passwordHash.toString('hex'));
        db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
        if (previous) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(previous);
        db.prepare('INSERT INTO sessions (token_hash,account,expires) VALUES (?,?,?)').run(digest(token),accountId,now + sessionSeconds * 1000);
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        if (register && /UNIQUE constraint failed: accounts.email/.test(error.message)) {
          throw new ApiError('Esse e-mail já tem uma conta. Entre no painel.', 409);
        }
        throw error;
      }
      attempts.delete(email);
      return send({ok:true},register ? 201 : 200,{'set-cookie':cookie(token,sessionSeconds)});
    }
  };
}
