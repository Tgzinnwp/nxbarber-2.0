import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { ApiError, send } from './responses.mjs';

const sessionSeconds = 8 * 60 * 60;
const pageSize = 30;
const accessStates = new Set(['active', 'paused', 'suspended']);
const billingActions = new Set(['plan', 'pause_collection', 'resume_collection', 'schedule_cancel', 'undo_cancel']);
const sha256 = input => createHash('sha256').update(input).digest('hex');

export function createAdmin(db, { tokenHash, production, billing, photos }) {
  const enabled = /^[a-f0-9]{64}$/.test(tokenHash ?? '');
  const cookieName = production ? '__Host-nxbarber_admin' : 'nxbarber_admin';
  const cookie = (value, maxAge) =>
    `${cookieName}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${maxAge}${production ? '; Secure' : ''}`;
  const findSession = db.prepare('SELECT 1 FROM admin_sessions WHERE token_hash=? AND expires>?');
  const sessionKey = request => {
    const token = (request.headers.get('cookie') ?? '').split(';').map(value => value.trim())
      .find(value => value.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    return /^[a-f0-9]{64}$/.test(token ?? '') ? sha256(tokenHash + ':' + token) : '';
  };
  const authenticated = request => Boolean(findSession.get(sessionKey(request), Date.now()));
  const restriction = db.prepare('SELECT state,reason FROM shop_controls WHERE shop=?');
  const findShop = db.prepare('SELECT id,slug,plan,cycle FROM shops WHERE id=?');
  const audit = db.prepare('INSERT INTO admin_audit (shop,action,detail,created) VALUES (?,?,?,?)');

  function transaction(operation) {
    db.exec('BEGIN');
    try {
      operation();
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  async function cleanPhotos() {
    const rows = db.prepare('SELECT id FROM admin_photo_cleanup').all();
    const remove = db.prepare('DELETE FROM admin_photo_cleanup WHERE id=?');
    let pending = 0;
    for (const { id } of rows) {
      try {
        await photos.delete(id);
        remove.run(id);
      } catch {
        pending++;
      }
    }
    return pending;
  }

  function shops(url) {
    const search = (url.searchParams.get('search') ?? '').trim().slice(0, 100);
    const requestedPage = Number(url.searchParams.get('page') ?? '1');
    const from = `FROM shops s LEFT JOIN accounts a ON a.id=s.owner
      LEFT JOIN stripe_billing b ON b.shop=s.id LEFT JOIN shop_controls c ON c.shop=s.id`;
    const where = `WHERE instr(lower(s.name),lower(?))>0 OR instr(lower(s.slug),lower(?))>0
      OR instr(lower(coalesce(a.email,'')),lower(?))>0`;
    const { total } = db.prepare(`SELECT count(*) AS total ${from} ${where}`).get(search, search, search);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Number.isSafeInteger(requestedPage) ? Math.min(pages, Math.max(1, requestedPage)) : 1;
    const rows = db.prepare(`SELECT s.id,s.name,s.slug,s.plan,s.cycle,s.created,a.email,b.status AS billingStatus,
        CASE WHEN b.customer IS NOT NULL THEN 1 ELSE 0 END AS hasCustomer,
        coalesce(c.state,'active') AS state,coalesce(c.reason,'') AS reason,
        (SELECT count(*) FROM team WHERE shop=s.id AND active=1) AS barbers,
        (SELECT count(*) FROM bookings WHERE shop=s.id) AS bookings
      ${from} ${where} ORDER BY s.created DESC,s.id LIMIT ? OFFSET ?`).all(search, search, search, pageSize, (page - 1) * pageSize);
    return send({ shops:rows, total, page, pages });
  }

  async function change(body) {
    const shop = findShop.get(String(body?.id ?? ''));
    if (!shop) throw new ApiError('Barbearia não encontrada.', 404);
    const action = body.action;
    if (action === 'access') {
      if (!accessStates.has(body.state)) throw new ApiError('Selecione um estado válido.');
      const reason = String(body.reason ?? '').trim().slice(0, 240);
      if (body.state !== 'active' && !reason) throw new ApiError('Informe o motivo da restrição.');
      transaction(() => {
        if (body.state === 'active') db.prepare('DELETE FROM shop_controls WHERE shop=?').run(shop.id);
        else db.prepare(`INSERT INTO shop_controls (shop,state,reason) VALUES (?,?,?)
          ON CONFLICT(shop) DO UPDATE SET state=excluded.state,reason=excluded.reason`).run(shop.id, body.state, reason);
        audit.run(shop.id, action, body.state, Date.now());
      });
      return send({ ok:true });
    }
    if (billingActions.has(action)) {
      await billing.managePlatform(shop.id, action, body.plan);
      audit.run(shop.id, action, action === 'plan' ? body.plan : '', Date.now());
      return send({ ok:true });
    }
    if (action === 'delete') {
      if (body.confirmation !== shop.slug) throw new ApiError('Digite o endereço da barbearia para confirmar a exclusão.');
      await billing.removePlatformShop(shop.id, () => transaction(() => {
        db.prepare('INSERT OR IGNORE INTO admin_photo_cleanup (id) SELECT id FROM photos WHERE shop=?').run(shop.id);
        for (const table of ['bookings', 'photos', 'ledger', 'services', 'shop_primary_barbers', 'team', 'stripe_billing']) {
          db.prepare(`DELETE FROM ${table} WHERE shop=?`).run(shop.id);
        }
        db.prepare('DELETE FROM shops WHERE id=?').run(shop.id);
        audit.run(shop.id, action, '', Date.now());
      }));
      return send({ ok:true, photosPending:await cleanPhotos() });
    }
    throw new ApiError('Ação administrativa não encontrada.', 404);
  }

  return {
    enabled,
    restriction: shop => restriction.get(shop),
    cleanPhotos,

    async handle(request, action) {
      if (!enabled) throw new ApiError('Área administrativa indisponível.', 404);
      const get = request.method === 'GET';
      if (get && action === 'session') return send({ authenticated:authenticated(request) });
      if (!get && action === 'login') {
        const { token } = await request.json() ?? {};
        if (typeof token !== 'string' || !/^[a-f0-9]{64}$/.test(token) ||
          !timingSafeEqual(Buffer.from(sha256(token), 'hex'), Buffer.from(tokenHash, 'hex'))) {
          throw new ApiError('Chave administrativa inválida.', 401);
        }
        const value = randomBytes(32).toString('hex');
        db.prepare('DELETE FROM admin_sessions WHERE expires<=? OR token_hash=?').run(Date.now(), sessionKey(request));
        db.prepare('INSERT INTO admin_sessions (token_hash,expires) VALUES (?,?)')
          .run(sha256(tokenHash + ':' + value), Date.now() + sessionSeconds * 1000);
        return send({ ok:true }, 200, { 'set-cookie':cookie(value, sessionSeconds) });
      }
      if (!get && action === 'logout') {
        db.prepare('DELETE FROM admin_sessions WHERE token_hash=?').run(sessionKey(request));
        return send({ ok:true }, 200, { 'set-cookie':cookie('', 0) });
      }
      if (!authenticated(request)) throw new ApiError('Entre na área administrativa.', 401);
      const url = new URL(request.url);
      if (get && action === 'shops') return shops(url);
      if (!get && action === 'shops') return change(await request.json());
      if (get && action === 'billing') {
        const shop = findShop.get(url.searchParams.get('shop') ?? '');
        if (!shop) throw new ApiError('Barbearia não encontrada.', 404);
        return send(await billing.platformDetails(shop.id));
      }
      if (get && action === 'audit') {
        return send({ records:db.prepare(`SELECT r.shop,r.action,r.detail,r.created,s.name
          FROM admin_audit r LEFT JOIN shops s ON s.id=r.shop ORDER BY r.id DESC LIMIT 50`).all() });
      }
      throw new ApiError('Rota não encontrada.', 404);
    }
  };
}
