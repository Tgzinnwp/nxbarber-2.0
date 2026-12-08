import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import { confirmEmailChange } from './email-change.mjs';
import { sharedLimit } from './auth-limit.mjs';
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
  const recovery = sharedLimit(db,'recovery',6,60 * minute,loginMessage);
  const accountAttempts = sharedLimit(db,'account',24,15 * minute,loginMessage);
  const logins = sharedLimit(db,'login',30, 15 * minute, loginMessage);
  const loginsByAccount = sharedLimit(db,'login-source-account',8, 15 * minute, loginMessage);
  const activeSources = new Map();
  let active = 0;

  async function hashPassword(password, salt, source) {
    const pending = activeSources.get(source) ?? 0;
    if (active >= 4 || pending >= 2) throw tooManyRequests('Muitas tentativas. Aguarde alguns instantes.', 1);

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

  async function startSession(request, accountId, now) {
    const token = randomBytes(32).toString('hex');
    const previous = sessionFrom(request);
    await db.prepare('DELETE FROM nxbarber.sessions WHERE expires<=?').run(now);
    if (previous) await db.prepare('DELETE FROM nxbarber.sessions WHERE token_hash=?').run(previous);
    await db.prepare('INSERT INTO nxbarber.sessions (token_hash,account,expires) VALUES (?,?,?)').run(digest(token),accountId,now + sessionSeconds * 1000);
    return { 'set-cookie':cookie(token,sessionSeconds) };
  }

  async function confirmEmail(request, body, source) {
    confirmations.take(source);
    const { token, password } = body ?? {};
    if (!await verification.valid(token)) throw invalidConfirmation();
    if (typeof password !== 'string' || password.length < 12 || password.length > 128) {
      throw new ApiError('Use uma senha de 12 a 128 caracteres.');
    }
    const salt = randomBytes(16).toString('hex');
    const passwordHash = await hashPassword(password, salt, source);
    const result = await db.transaction(async () => {
      const now = Date.now();
      const pending = await verification.consume(token, now);
      if (!pending) return null;
      const id = randomUUID();
      const insert = await db.prepare(`INSERT INTO nxbarber.accounts (id,email,salt,password_hash) VALUES (?,?,?,?)
        ON CONFLICT(email) DO NOTHING`).run(id, pending.email, salt, passwordHash.toString('hex'));
      if (!insert.changes) return null;
      return { headers:await startSession(request,id,now), plan:pending.plan, cycle:pending.cycle };
    });
    if (!result) throw invalidConfirmation();
    return send({ok:true,plan:result.plan,cycle:result.cycle},201,result.headers);
  }

  async function replacePassword(account, password, source, authorize) {
    if (typeof password !== 'string' || password.length < 12 || password.length > 128)
      throw new ApiError('Use uma senha de 12 a 128 caracteres.');
    const salt = randomBytes(16).toString('hex');
    const hash = await hashPassword(password,salt,source);
    await db.transaction(async () => {
      const locked = await db.prepare('SELECT * FROM nxbarber.accounts WHERE id=? FOR UPDATE').get(account.id);
      if (!locked || !await authorize(locked)) throw invalidConfirmation();
      await db.prepare('UPDATE nxbarber.accounts SET salt=?,password_hash=? WHERE id=?').run(salt,hash.toString('hex'),locked.id);
      await db.prepare('DELETE FROM nxbarber.password_resets WHERE account=?').run(locked.id);
      await db.prepare('DELETE FROM nxbarber.sessions WHERE account=?').run(locked.id);
    });
    return send({ok:true},200,{'set-cookie':cookie('',0)});
  }

  async function requestReset(email, source) {
    await recovery.take(source);
    if (!mail) throw new ApiError('Recuperação por e-mail indisponível.',503);
    const token = randomBytes(32).toString('hex');
    const now = Date.now();
    await db.prepare('DELETE FROM nxbarber.password_resets WHERE expires<=?').run(now);
    const queued = await db.prepare(`INSERT INTO nxbarber.password_resets(account,email,token_hash,expires)
      SELECT id,email,?,? FROM nxbarber.accounts WHERE email=?
      ON CONFLICT(account) DO NOTHING RETURNING account`).get(digest(token),now+30*minute,email);
    if (queued) {
      const link = new URL('/recuperar-senha',publicUrl);
      link.hash = token;
      void Promise.resolve().then(() => mail({email,link:link.href,purpose:'reset'})).catch(async () => {
        await db.prepare('DELETE FROM nxbarber.password_resets WHERE token_hash=?').run(digest(token));
      }).catch(() => console.error('Falha ao processar recuperação de senha.'));
    }
    return send({ok:true,message:'Se houver uma conta, enviaremos as instruções por e-mail.'},202);
  }

  return {
    deliverVerificationEmails:verification.deliver,
    async owner(request) {
      if (localOwner) return 'nxbarber-local-owner';
      const session = sessionFrom(request);
      if (!session) return null;
      return (await db.prepare('SELECT account FROM nxbarber.sessions WHERE token_hash=? AND expires>?').get(session,Date.now()))?.account;
    },

    async handle(request, action, source = 'unknown') {
      if (action === 'confirm-change') return confirmEmailChange(db,(await request.json())?.token);
      if (action === 'logout') {
        const session = sessionFrom(request);
        if (session) await db.prepare('DELETE FROM nxbarber.sessions WHERE token_hash=?').run(session);
        return send({ok:true},200,{'set-cookie':cookie('',0)});
      }
      if (action === 'logout-all' || action === 'change-password') {
        const account = await db.prepare(`SELECT a.* FROM nxbarber.accounts a JOIN nxbarber.sessions s ON a.id=s.account
          WHERE s.token_hash=? AND s.expires>?`).get(sessionFrom(request),Date.now());
        if (!account) throw new ApiError('Entre novamente.',401);
        if (action === 'logout-all') {
          await db.prepare('DELETE FROM nxbarber.sessions WHERE account=?').run(account.id);
          return send({ok:true},200,{'set-cookie':cookie('',0)});
        }
        const body = await request.json();
        await recovery.take(source);
        if (typeof body.current !== 'string' || body.current.length > 128) throw new ApiError('Informe sua senha atual.');
        const hash = await hashPassword(body.current,account.salt,source);
        if (!timingSafeEqual(hash,Buffer.from(account.password_hash,'hex'))) throw new ApiError('Senha atual incorreta.');
        return replacePassword(account,body.password,source,locked => locked.password_hash === account.password_hash);
      }
      if (!['register','login','confirm-email','forgot','reset'].includes(action)) throw new ApiError('Rota não encontrada.', 404);
      const body = await request.json();
      if (action === 'confirm-email') return confirmEmail(request,body,source);
      if (action === 'reset') {
        await confirmations.take(source);
        if (!/^[a-f0-9]{64}$/.test(body?.token ?? '')) throw invalidConfirmation();
        const find = () => db.prepare(`SELECT account AS id,email FROM nxbarber.password_resets
          WHERE token_hash=? AND expires>?`).get(digest(body.token),Date.now());
        const account = await find();
        if (!account) throw invalidConfirmation();
        return replacePassword(account,body.password,source,async locked => (await find())?.email === locked.email);
      }
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Informe um e-mail válido.');
      if (action === 'forgot') return requestReset(email,source);
      if (action === 'register') {
        registrations.take(source);
        await verification.request(email,body);
        return send({ok:true,message:'Se for possível cadastrar esse endereço, você receberá um link para confirmar o e-mail.'},202);
      }
      const password = body?.password;
      if (typeof password !== 'string' || !password.length || password.length > 128) throw new ApiError('Informe sua senha.');
      const accountSource = `${source}|${email}`;
      await logins.take(source);
      await loginsByAccount.take(accountSource);
      const account = await db.prepare('SELECT id,salt,password_hash FROM nxbarber.accounts WHERE email=?').get(email);
      await accountAttempts.take(email);
      const passwordHash = await hashPassword(password,account?.salt ?? fallbackSalt,source);
      if (!account || !timingSafeEqual(Buffer.from(account.password_hash,'hex'),passwordHash)) {
        throw new ApiError('E-mail ou senha inválidos.', 401);
      }
      const headers = await db.transaction(async () => {
        const valid = await db.prepare('SELECT id FROM nxbarber.accounts WHERE id=? AND password_hash=? AND email=? FOR UPDATE')
          .get(account.id,account.password_hash,email);
        if (!valid) throw new ApiError('Entre novamente.',401);
        return startSession(request,account.id,Date.now());
      });
      await accountAttempts.reset(email);
      await loginsByAccount.reset(accountSource);
      return send({ok:true},200,headers);
    }
  };
}
