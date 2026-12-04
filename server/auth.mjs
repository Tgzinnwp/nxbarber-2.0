import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ApiError, send } from './responses.mjs';
import { createRateLimit, tooManyRequests } from './rate-limit.mjs';
import { createEmailVerification, invalidConfirmation } from './email-verification.mjs';

const derive = promisify(scrypt);
const cost = { N:32768, r:8, p:1, maxmem:64 * 1024 * 1024 };
const sessionSeconds = 7 * 24 * 60 * 60;
const minute = 60 * 1000;
const loginMessage = 'Muitas tentativas de login. Aguarde alguns minutos.';
const fallbackSalt = randomBytes(16).toString('hex');
const digest = (token) => createHash('sha256').update(token).digest('hex');

export function createAuth(db, { production, localOwner, publicUrl, mail }) {
  const verification = createEmailVerification(db, { publicUrl, mail });
  const cookieName = production ? '__Host-nxbarber_session' : 'nxbarber_session';
  const cookie = (token, seconds) => `${cookieName}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${seconds}${production ? '; Secure' : ''}`;
  const tokenFrom = (request) => (request.headers.get('cookie') || '').split(';').map(part => part.trim())
    .find(part => part.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
  const sessionFrom = (request) => {
    const token = tokenFrom(request);
    return token && /^[a-f\d]{64}$/.test(token) ? digest(token) : null;
  };

  const registrations = createRateLimit(6, 60 * minute, 'Muitas tentativas de cadastro. Tente novamente mais tarde.');
  const confirmations = createRateLimit(15, 15 * minute, 'Muitas tentativas de confirmação. Aguarde alguns minutos.');
  const logins = createRateLimit(30, 15 * minute, loginMessage);
  const loginsByAccount = createRateLimit(8, 15 * minute, loginMessage);
  const activeSources = new Map();
  let active = 0;

  async function hashPassword(password, salt, source, accountSource) {
    const pending = activeSources.get(source) ?? 0;
    if (active >= 4 || pending >= 2) throw tooManyRequests('Muitas tentativas. Aguarde alguns instantes.', 1);
    if (accountSource) {
      logins.take(source);
      loginsByAccount.take(accountSource);
    }
    active++;
    activeSources.set(source, pending + 1);
    try {
      return await derive(password,salt,64,cost);
    } finally {
      active--;
      const remaining = activeSources.get(source) - 1;
      if (remaining) activeSources.set(source, remaining);
      else activeSources.delete(source);
    }
  }

  function transact(operation) {
    db.exec('BEGIN');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  function startSession(request, accountId, now) {
    const token = randomBytes(32).toString('hex');
    const previous = sessionFrom(request);
    db.prepare('DELETE FROM sessions WHERE expires<=?').run(now);
    if (previous) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(previous);
    db.prepare('INSERT INTO sessions (token_hash,account,expires) VALUES (?,?,?)').run(digest(token),accountId,now + sessionSeconds * 1000);
    return { 'set-cookie':cookie(token,sessionSeconds) };
  }

  async function confirmEmail(request, body, source) {
    confirmations.take(source);
    const { token, password } = body ?? {};
    if (!verification.valid(token)) throw invalidConfirmation();
    if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
      throw new ApiError('Use uma senha de 12 a 128 caracteres.');
    }
    const salt = randomBytes(16).toString('hex');
    const passwordHash = await hashPassword(password, salt, source);
    const result = transact(() => {
      const now = Date.now();
      const pending = verification.consume(token, now);
      if (!pending) return null;
      const id = randomUUID();
      const insert = db.prepare(`INSERT INTO accounts (id,email,salt,password_hash) VALUES (?,?,?,?)
        ON CONFLICT(email) DO NOTHING`).run(id, pending.email, salt, passwordHash.toString('hex'));
      if (!insert.changes) return null;
      return { headers:startSession(request,id,now), plan:pending.plan, cycle:pending.cycle };
    });
    if (!result) throw invalidConfirmation();
    return send({ok:true,plan:result.plan,cycle:result.cycle},201,result.headers);
  }

  return {
    deliverVerificationEmails:verification.deliver,
    owner(request) {
      if (localOwner) return 'nxbarber-local-owner';
      const session = sessionFrom(request);
      if (!session) return null;
      return db.prepare('SELECT account FROM sessions WHERE token_hash=? AND expires>?').get(session,Date.now())?.account;
    },

    async handle(request, action, source = 'unknown') {
      if (action === 'logout') {
        const session = sessionFrom(request);
        if (session) db.prepare('DELETE FROM sessions WHERE token_hash=?').run(session);
        return send({ok:true},200,{'set-cookie':cookie('',0)});
      }
      if (!['register','login','confirm-email'].includes(action)) throw new ApiError('Rota não encontrada.', 404);
      const body = await request.json();
      if (action === 'confirm-email') return confirmEmail(request,body,source);
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Informe um e-mail válido.');
      if (action === 'register') {
        registrations.take(source);
        verification.request(email,body);
        return send({ok:true,message:'Se for possível cadastrar esse endereço, você receberá um link para confirmar o e-mail.'},202);
      }
      const password = body?.password;
      if (typeof password !== 'string' || !password.length || password.length > 128) throw new ApiError('Informe sua senha.');
      const accountSource = `${source}|${email}`;
      const account = db.prepare('SELECT id,salt,password_hash FROM accounts WHERE email=?').get(email);
      const passwordHash = await hashPassword(password,account?.salt ?? fallbackSalt,source,accountSource);
      if (!account || !timingSafeEqual(Buffer.from(account.password_hash,'hex'),passwordHash)) {
        throw new ApiError('E-mail ou senha inválidos.', 401);
      }
      const headers = transact(() => startSession(request,account.id,Date.now()));
      loginsByAccount.reset(accountSource);
      return send({ok:true},200,headers);
    }
  };
}
