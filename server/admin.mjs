import { stageEmailChange } from './email-change.mjs';
import { createAdminAccess } from './admin-access.mjs';
import { ApiError, send } from './responses.mjs';
import { trialEndsAt } from './billing.mjs';
import { queueInterruptedUploads, removeQueuedPhoto } from './gallery.mjs';
import { clean, readResponsible, responsibleFields, shopSlug, updateShopProfile, writeResponsible } from './shop-profile.mjs';

const pageSize = 30;
const accessStates = new Set(['active', 'paused', 'suspended']);
const billingActions = new Set(['plan', 'pause_collection', 'resume_collection', 'schedule_cancel', 'undo_cancel', 'adjust_renewal']);
export function createAdmin(db, config) {
  const { billing, photos } = config;
  const access = createAdminAccess(db, config);
  const { enabled, authenticated } = access;
  const restriction = db.prepare('SELECT state,reason FROM nxbarber.shop_controls WHERE shop=?');
  const findShop = db.prepare('SELECT * FROM nxbarber.shops WHERE id=?');
  const primaryBarber = db.prepare('SELECT t.id,t.name FROM nxbarber.shop_primary_barbers p JOIN nxbarber.team t ON t.id=p.barber AND t.shop=p.shop WHERE p.shop=?');
  const audit = db.prepare('INSERT INTO nxbarber.admin_audit (shop,action,detail,created) VALUES (?,?,?,?)');

  async function cleanPhotos() {
    await queueInterruptedUploads(db);
    const rows = await db.prepare('SELECT id FROM nxbarber.admin_photo_cleanup').all();
    let pending = 0;
    for (const { id } of rows) {
      try {
        await removeQueuedPhoto(db, photos, id);
      } catch {
        pending++;
      }
    }
    return pending;
  }

  async function shops(url) {
    const search = (url.searchParams.get('search') ?? '').trim().slice(0, 100);
    const requestedPage = Number(url.searchParams.get('page') ?? '1');
    const from = `FROM nxbarber.shops s LEFT JOIN nxbarber.accounts a ON a.id=s.owner
      LEFT JOIN nxbarber.stripe_billing b ON b.shop=s.id LEFT JOIN nxbarber.shop_controls c ON c.shop=s.id`;
    const where = `WHERE strpos(lower(s.name),lower(?))>0 OR strpos(lower(s.slug),lower(?))>0
      OR strpos(lower(coalesce(a.email,'')),lower(?))>0`;
    const { total } = await db.prepare(`SELECT count(*) AS total ${from} ${where}`).get(search, search, search);
    const pages = Math.max(1, Math.ceil(total / pageSize));
    const page = Number.isSafeInteger(requestedPage) ? Math.min(pages, Math.max(1, requestedPage)) : 1;
    const rows = await db.prepare(`SELECT s.id,s.name,s.slug,s.plan,s.cycle,s.created,a.email,b.status AS "billingStatus",
        CASE WHEN b.customer IS NOT NULL THEN 1 ELSE 0 END AS "hasCustomer",
        coalesce(c.state,'active') AS state,coalesce(c.reason,'') AS reason,
        (SELECT count(*) FROM nxbarber.team WHERE shop=s.id AND active=1) AS barbers,
        (SELECT count(*) FROM nxbarber.bookings WHERE shop=s.id) AS bookings
      ${from} ${where} ORDER BY s.created DESC,s.id LIMIT ? OFFSET ?`).all(search, search, search, pageSize, (page - 1) * pageSize);
    return send({ shops:rows, total, page, pages });
  }

  async function change(body) {
    const shop = await findShop.get(String(body?.id ?? ''));
    if (!shop) throw new ApiError('Barbearia não encontrada.', 404);
    const action = body.action;
    if (action === 'profile') {
      const responsible = responsibleFields(body);
      const slug = shopSlug(body.slug);
      if (slug.length < 3 || slug === 'estudio-nx') throw new ApiError('Escolha outro endereço para a página.');
      const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
      if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ApiError('Informe um e-mail válido.');
      const barber = clean(body.barber,100);
      if (!barber) throw new ApiError('Informe o nome do barbeiro titular.');
      let deliver;
      try {
        await db.transaction(async () => {
          await updateShopProfile(db,shop.id,body);
          await db.prepare('UPDATE nxbarber.shops SET slug=? WHERE id=?').run(slug,shop.id);
          deliver = await stageEmailChange(db,shop.owner,email,config);
          const primary = await primaryBarber.get(shop.id);
          if (!primary) throw new ApiError('Barbeiro titular não encontrado.', 409);
          await db.prepare('UPDATE nxbarber.team SET name=? WHERE id=? AND shop=?').run(barber,primary.id,shop.id);
          await writeResponsible(db,shop.id,responsible);
          await audit.run(shop.id,action,'',Date.now());
        });
      } catch (error) {
        if (error.code === '23505') throw new ApiError('Esse e-mail ou endereço público já está em uso.', 409);
        throw error;
      }
      if (deliver) {
        try { await deliver(); }
        catch { throw new ApiError('Perfil salvo. Reenvie a alteração do e-mail para concluir a entrega.',503); }
      }
      return send({ ok:true, emailPending:Boolean(deliver) });
    }
    if (action === 'access') {
      if (!accessStates.has(body.state)) throw new ApiError('Selecione um estado válido.');
      const reason = String(body.reason ?? '').trim().slice(0, 240);
      if (body.state !== 'active' && !reason) throw new ApiError('Informe o motivo da restrição.');
      await db.transaction(async () => {
        if (body.state === 'active') await db.prepare('DELETE FROM nxbarber.shop_controls WHERE shop=?').run(shop.id);
        else await db.prepare(`INSERT INTO nxbarber.shop_controls (shop,state,reason) VALUES (?,?,?)
          ON CONFLICT(shop) DO UPDATE SET state=excluded.state,reason=excluded.reason`).run(shop.id, body.state, reason);
        await audit.run(shop.id, action, body.state, Date.now());
      });
      return send({ ok:true });
    }
    if (billingActions.has(action)) {
      await billing.managePlatform(shop.id, action, body);
      const detail = action === 'plan' ? body.plan : action === 'adjust_renewal'
        ? (body.reason === 'discount' ? 'Desconto' : 'Cancelamento') + ' · ' + body.date : '';
      await audit.run(shop.id, action, detail, Date.now());
      return send({ ok:true });
    }
    if (action === 'delete' || action === 'close_account') {
      if (body.confirmation !== shop.slug) throw new ApiError('Digite o endereço da barbearia para confirmar a exclusão.');
      await billing.removePlatformShop(shop.id, () => db.withShopLock(shop.id, async () => {
        await db.prepare(`INSERT INTO nxbarber.admin_photo_cleanup (id)
          SELECT id FROM nxbarber.photos WHERE shop=? UNION SELECT id FROM nxbarber.gallery_storage WHERE shop=? ON CONFLICT DO NOTHING`).run(shop.id, shop.id);
        for (const table of ['bookings', 'photos', 'ledger', 'services', 'shop_primary_barbers', 'team', 'stripe_billing']) {
          await db.prepare(`DELETE FROM nxbarber.${table} WHERE shop=?`).run(shop.id);
        }
        await db.prepare('DELETE FROM nxbarber.shops WHERE id=?').run(shop.id);
        if (action === 'close_account') {
          await db.prepare('DELETE FROM nxbarber.accounts WHERE id=?').run(shop.owner);
        }
        await audit.run(shop.id, action, '', Date.now());
      }));
      return send({ ok:true, photosPending:await cleanPhotos() });
    }
    throw new ApiError('Ação administrativa não encontrada.', 404);
  }

  return {
    enabled,
    restriction: shop => restriction.get(shop),
    cleanPhotos,

    async handle(request, action, source) {
      if (!enabled) throw new ApiError('Área administrativa indisponível.', 404);
      const get = request.method === 'GET';
      if (get && action === 'session') return access.status(request);
      if (!get && action === 'login') return access.login(request, source);
      if (!get && action === 'verify') return access.verify(request);
      if (!get && action === 'logout') return access.logout(request);
      if (!await authenticated(request)) throw new ApiError('Entre na área administrativa.', 401);
      const url = new URL(request.url);
      if (get && action === 'shops') return shops(url);
      if (!get && action === 'shops') {
        await access.requireRecent(request);
        return change(await request.json());
      }
      if (get && action === 'profile') {
        const shop = await findShop.get(url.searchParams.get('shop') ?? '');
        if (!shop) throw new ApiError('Barbearia não encontrada.', 404);
        return send({
          name:shop.name, slug:shop.slug, phone:shop.phone, address:shop.address, description:shop.description,
          opens:shop.opens, closes:shop.closes, created:shop.created, trialEndsAt:trialEndsAt(shop),
          email:(await db.prepare('SELECT email FROM nxbarber.accounts WHERE id=?').get(shop.owner))?.email ?? '',
          barber:(await primaryBarber.get(shop.id))?.name ?? '',
          responsible:await readResponsible(db,shop.id)
        });
      }
      if (get && action === 'billing') {
        const shop = await findShop.get(url.searchParams.get('shop') ?? '');
        if (!shop) throw new ApiError('Barbearia não encontrada.', 404);
        return send(await billing.platformDetails(shop.id));
      }
      if (get && action === 'audit') {
        return send({ records:await db.prepare(`SELECT r.shop,r.action,r.detail,r.created,s.name
          FROM nxbarber.admin_audit r LEFT JOIN nxbarber.shops s ON s.id=r.shop ORDER BY r.id DESC LIMIT 50`).all() });
      }
      throw new ApiError('Rota não encontrada.', 404);
    }
  };
}
