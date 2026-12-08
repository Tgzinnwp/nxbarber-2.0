import { createHash, randomBytes } from 'node:crypto';
import { adminCredentials, decodeAuthenticatorKey, matchingTimeStep, verifyAdminPassword } from './admin-credentials.mjs';
import { sharedLimit } from './auth-limit.mjs';
import { tooManyRequests } from './rate-limit.mjs';
import { ApiError, send } from './responses.mjs';

const digest = value => createHash('sha256').update(value).digest('hex');
const sessionSeconds = 8 * 60 * 60;
const challengeSeconds = 5 * 60;

export function createAdminAccess(db, config) {
  const { username:owner, passwordHash, totpSecret, invalid } = adminCredentials(config);
  const enabled = invalid.length === 0;
  if (!enabled && config.production) console.warn('Administração desativada. Confira no ambiente: ' + invalid.join(', '));
  const secret = enabled ? decodeAuthenticatorKey(totpSecret) : null;
  const scope = digest(JSON.stringify([owner, passwordHash, totpSecret]));
  const cookieName = config.production ? '__Host-nxbarber_admin' : 'nxbarber_admin';
  const cookie = (value, seconds) => `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${config.production ? '; Secure' : ''}`;
  const tokenHash = value => digest(scope + ':' + value);
  function requestKey(request) {
    const token = (request.headers.get('cookie') ?? '').split(';').map(v => v.trim())
      .find(v => v.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    return /^[0-9a-f]{64}$/.test(token ?? '') ? tokenHash(token) : '';
  }
  const findSession = db.prepare('SELECT 1 FROM nxbarber.admin_sessions WHERE token_hash=? AND expires>?');
  const authenticated = async request => enabled && Boolean(await findSession.get(requestKey(request), Date.now()));
  const findChallenge = db.prepare('SELECT 1 FROM nxbarber.admin_login_challenges WHERE token_hash=? AND expires>? AND attempts<5');
  const slowDown = 'Muitas tentativas. Aguarde antes de tentar novamente.';
  const logins = sharedLimit(db,'admin-login',10, 15 * 60000, slowDown);
  let pending = 0;
  async function discard(key) {
    await db.prepare('DELETE FROM nxbarber.admin_sessions WHERE token_hash=? OR expires<=?').run(key, Date.now());
    await db.prepare('DELETE FROM nxbarber.admin_login_challenges WHERE token_hash=? OR expires<=?').run(key, Date.now());
  }
  return {
    enabled, authenticated,
    async requireRecent(request) {
      const session = await db.prepare('SELECT expires FROM nxbarber.admin_sessions WHERE token_hash=?').get(requestKey(request));
      if (!session || session.expires - sessionSeconds * 1000 < Date.now() - 5 * 60 * 1000)
        throw new ApiError('Para confirmar esta alteração, entre novamente com o autenticador.',401);
    },
    async status(request) {
      return send({ authenticated:await authenticated(request), mfaRequired:Boolean(await findChallenge.get(requestKey(request), Date.now())) });
    },
    async login(request, source) {
      await logins.take(source);
      const { username, password } = await request.json() ?? {};
      const invalid = () => new ApiError('Usuário ou senha inválidos.', 401);
      if (typeof username !== 'string' || typeof password !== 'string' || !password.length || password.length > 128) throw invalid();
      if (pending >= 2) throw tooManyRequests(slowDown, 2);
      pending++;
      try {
        if (!await verifyAdminPassword(password, passwordHash) || username.trim() !== owner) throw invalid();
      } finally {
        pending--;
      }
      const value = randomBytes(32).toString('hex');
      await db.transaction(async () => {
        await discard(requestKey(request));
        await db.prepare('INSERT INTO nxbarber.admin_login_challenges(token_hash,expires) VALUES (?,?)')
          .run(tokenHash(value), Date.now() + challengeSeconds * 1000);
      });
      return send({ mfaRequired:true }, 200, { 'set-cookie':cookie(value, challengeSeconds) });
    },
    async verify(request) {
      const key = requestKey(request);
      const { code } = await request.json() ?? {};
      const value = randomBytes(32).toString('hex');
      const result = await db.transaction(async () => {
        const now = Date.now();
        const challenge = await db.prepare(`UPDATE nxbarber.admin_login_challenges SET attempts=attempts+1
          WHERE token_hash=? AND expires>? AND attempts<5 RETURNING attempts`).get(key, now);
        if (!challenge) return 'expired';
        const step = matchingTimeStep(secret, code, now);
        if (step !== null) {
          const used = await db.prepare(`INSERT INTO nxbarber.admin_totp_usage(key_hash,last_step) VALUES (?,?)
            ON CONFLICT(key_hash) DO UPDATE SET last_step=excluded.last_step
            WHERE nxbarber.admin_totp_usage.last_step<excluded.last_step RETURNING last_step`).get(digest(secret), step);
          if (used) {
            await db.prepare('DELETE FROM nxbarber.admin_login_challenges WHERE token_hash=?').run(key);
            await db.prepare('INSERT INTO nxbarber.admin_sessions(token_hash,expires) VALUES (?,?)').run(tokenHash(value), now + sessionSeconds * 1000);
            return 'ok';
          }
        }
        return challenge.attempts >= 5 ? 'expired' : 'invalid';
      });
      if (result === 'expired') throw new ApiError('Verificação encerrada. Entre novamente.', 401);
      if (result === 'invalid') throw new ApiError('Código inválido ou já utilizado. Confira o autenticador.', 400);
      return send({ ok:true }, 200, { 'set-cookie':cookie(value, sessionSeconds) });
    },
    async logout(request) {
      await db.transaction(() => discard(requestKey(request)));
      return send({ ok:true }, 200, { 'set-cookie':cookie('', 0) });
    }
  };
}
