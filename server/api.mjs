import { ApiError, send } from './responses.mjs';
import { clean, required, integer, shopSlug, responsibleFields, readResponsible, writeResponsible, updateShopProfile } from './shop-profile.mjs';
import { createRateLimit } from './rate-limit.mjs';
import { deletePhoto, publicImage, savePhoto } from './gallery.mjs';

const plans = { starter: 1, profissional: 5, business: 15 };
const teamHasCapacity = `(SELECT count(*) FROM nxbarber.team WHERE shop=? AND active=1) <
  (SELECT CASE plan WHEN 'starter' THEN 1 WHEN 'profissional' THEN 5 WHEN 'business' THEN 15 END FROM nxbarber.shops WHERE id=?)`;
const teamLimitError = () => new ApiError('O plano selecionado atingiu o limite de profissionais.', 409);
const dateFormat = new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' });
const timeFormat = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const today = () => dateFormat.format();
const minute = 60 * 1000;
const bookingLimitMessage = 'Muitas tentativas de agendamento. Aguarde alguns minutos ou fale com a barbearia.';
const bookingsBySource = createRateLimit(30, 15 * minute, bookingLimitMessage);
const bookingsByShopSource = createRateLimit(6, 30 * minute, bookingLimitMessage);
const bookingsByShop = createRateLimit(60, 15 * minute, 'A agenda recebeu muitas reservas. Aguarde alguns minutos ou fale com a barbearia.');
const publicBookingDays = 60;
const publicBookingPhoneLimit = 4;
const bookingMaxDay = (currentDay = today()) => {
  const date = new Date(currentDay + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + publicBookingDays);
  return date.toISOString().slice(0, 10);
};
const now = () => {
  const [hour, minute] = timeFormat.format().split(':').map(Number);
  return hour * 60 + minute;
};

const validDay = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new ApiError('Informe uma data válida.');
  const date = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(+date) || date.toISOString().slice(0, 10) !== value) throw new ApiError('Informe uma data válida.');
  return value;
};
const publicBookingDay = (value, maxDay = bookingMaxDay()) => {
  const day = validDay(value);
  if (day > maxDay) throw new ApiError(`Escolha uma data nos próximos ${publicBookingDays} dias.`);
  return day;
};
const uid = () => crypto.randomUUID();
const first = (db, sql, ...params) => db.prepare(sql).get(...params);
const all = (db, sql, ...params) => db.prepare(sql).all(...params);
const run = (db, sql, ...params) => db.prepare(sql).run(...params);
const publicFields = 'id,name,slug,description,address,phone,opens,closes';

async function getShop(db, slug) {
  const shop = await first(db, 'SELECT ' + publicFields + ',created FROM nxbarber.shops WHERE slug = ?', slug);
  if (!shop) throw new ApiError('Barbearia não encontrada.', 404);
  return shop;
}

async function dashboardPeriod(db, shop, params) {
  const tab = params.get('tab') || 'inicio';
  const finance = shop.plan !== 'starter' && ['inicio','financeiro'].includes(tab);
  if (!finance && !['agenda','inicio'].includes(tab)) return { bookings:[],ledger:[] };
  const day = tab === 'inicio' ? today() : validDay((tab === 'financeiro' ? (params.get('month') || today().slice(0,7)) + '-01' : params.get('day')) || today());
  const shift = n => new Date(Date.parse(day) + n * 86400000).toISOString().slice(0,10);
  const month = day.slice(0,7);
  const weekDay = (new Date(day).getUTCDay()+6)%7;
  const start = tab === 'agenda' ? shift(-weekDay) : (tab === 'inicio' && shift(-6) < month+'-01' ? shift(-6) : month+'-01');
  const end = tab === 'agenda' ? shift(6-weekDay) : month+'-31';
  const bookings = await all(db,`SELECT id,barber,service,day,start,status,
    CASE WHEN day=? OR ?='financeiro' OR ?='agenda' THEN name ELSE '' END AS name,
    price,${finance ? 'commission' : '0 AS commission'} FROM nxbarber.bookings
    WHERE shop=? AND day BETWEEN ? AND ? AND ((?='inicio' AND day=?) OR ?='agenda' OR (? AND status='completed')) ORDER BY day DESC,start`,
    day,tab,tab,shop.id,start,end,tab,day,tab,finance);
  const ledger = finance ? await all(db,`SELECT day,kind,amount,CASE WHEN ?='financeiro' THEN title ELSE '' END AS title
    FROM nxbarber.ledger WHERE shop=? AND day BETWEEN ? AND ? ORDER BY day DESC,id`,tab,shop.id,start,end) : [];
  return {bookings,ledger};
}

async function clientDirectory(db,shop,params) {
  const page = integer(params.get('page') || 1,1,1000000);
  const search = clean(params.get('search'),100).toLowerCase();
  const rows = await all(db,`WITH visits AS (
    SELECT name,phone,day,coalesce(nullif(phone,''),lower(name)) AS customer,
      row_number() OVER (PARTITION BY coalesce(nullif(phone,''),lower(name)) ORDER BY day DESC,start DESC,id DESC) AS recent,
      count(*) FILTER (WHERE status='completed') OVER (PARTITION BY coalesce(nullif(phone,''),lower(name))) AS count,
      sum(CASE WHEN status='completed' THEN price ELSE 0 END) OVER (PARTITION BY coalesce(nullif(phone,''),lower(name))) AS spent
    FROM nxbarber.bookings WHERE shop=?)
    SELECT name,phone,day,count,spent FROM visits WHERE recent=1 AND strpos(lower(name || ' ' || phone),?)>0
    ORDER BY day DESC,customer LIMIT 51 OFFSET ?`,shop,search,(page-1)*50);
  return {clients:rows.slice(0,50),nextPage:rows.length>50};
}

async function readShop(db, shop, publicOnly = false, params = new URLSearchParams()) {
  const [team, services, photos, period] = await Promise.all([
    all(db, publicOnly ? 'SELECT id,name,title FROM nxbarber.team WHERE shop=? AND active=1 ORDER BY name' : 'SELECT * FROM nxbarber.team WHERE shop=? ORDER BY active DESC,name', shop.id),
    all(db, 'SELECT id,name,duration,price,active FROM nxbarber.services WHERE shop=? ' + (publicOnly ? 'AND active=1 ' : '') + 'ORDER BY active DESC, name', shop.id),
    all(db, 'SELECT id,title FROM nxbarber.photos WHERE shop=? ORDER BY created DESC', shop.id),
    publicOnly ? {bookings:[],ledger:[]} : dashboardPeriod(db,shop,params)
  ]);
  return { shop, team, services, photos: photos.map((p) => ({ ...p, src: '/api/photo/' + p.id })), ...period };
}

async function bookable(db, shop, barberId, serviceId) {
  const [barber, service] = await Promise.all([
    first(db, 'SELECT * FROM nxbarber.team WHERE id=? AND shop=? AND active=1', clean(barberId), shop.id),
    first(db, 'SELECT * FROM nxbarber.services WHERE id=? AND shop=? AND active=1', clean(serviceId), shop.id)
  ]);
  if (!barber || !service) throw new ApiError('Selecione um profissional e um serviço disponíveis.');
  return { barber, service };
}

async function available(db, shop, day, barber, service) {
  const occupied = await all(db, `SELECT start,"end" FROM nxbarber.bookings WHERE shop=? AND barber=? AND day=? AND status!='cancelled'`, shop.id, barber.id, day);
  const slots = [];
  if (day < today()) return slots;
  for (let start = shop.opens; start + service.duration <= shop.closes; start += 15) {
    if ((day !== today() || start > now()) && !occupied.some((item) => start < item.end && item.start < start + service.duration)) {
      slots.push(start);
    }
  }
  return slots;
}

async function bookingSlots(db, shop, params, publicBooking = false) {
  const { barber, service } = await bookable(db, shop, params.get('barber'), params.get('service'));
  const day = publicBooking ? publicBookingDay(params.get('day')) : validDay(params.get('day'));
  return send({ slots:await available(db, shop, day, barber, service) });
}

async function createBooking(db, shop, body, publicBooking = false) {
  if (!body || typeof body !== 'object') throw new ApiError('Informe os dados da reserva.');
  return db.withShopLock(shop.id, async () => {
    const { barber, service } = await bookable(db, shop, body.barber, body.service);
    const currentDay = today();
    const currentMinute = now();
    const day = publicBooking ? publicBookingDay(body.day, bookingMaxDay(currentDay)) : validDay(body.day);
    const start = integer(body.start, 0, 1439);
    const end = start + service.duration;
    const name = required(body.name, 'o nome do cliente');
    const phone = clean(body.phone, 24).replace(/\D/g, '');
    if (phone.length < 10 || phone.length > 13) throw new ApiError('Informe um telefone com DDD.');
    if (start < shop.opens || (start - shop.opens) % 15 !== 0 || end > shop.closes || day < currentDay || (day === currentDay && start <= currentMinute)) {
      throw new ApiError('Escolha um horário disponível.');
    }
    const id = uid();
    const localPhone = phone.replace(/^55(?=\d{10,11}$)/, '');
    const internationalPhone = localPhone.length <= 11 ? '55' + localPhone : localPhone;
    const phoneLimit = publicBooking ? ` AND (
      SELECT count(*) FROM nxbarber.bookings WHERE shop=? AND phone IN (?,?) AND status='scheduled' AND (day,start) > (?,?)
    ) < ?` : '';
    const phoneParams = publicBooking ? [shop.id, localPhone, internationalPhone, currentDay, currentMinute, publicBookingPhoneLimit] : [];
    const attemptTime = performance.now();
    if (publicBooking) bookingsByShop.check(shop.id, attemptTime);
    const result = await run(db, `INSERT INTO nxbarber.bookings (id,shop,barber,service,name,phone,day,start,"end",price,commission)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE NOT EXISTS (
        SELECT 1 FROM nxbarber.bookings WHERE shop=? AND barber=? AND day=? AND status!='cancelled' AND start < ? AND "end" > ?
      )${phoneLimit}`,
      id, shop.id, barber.id, service.id, name, phone, day, start, end, service.price,
      Math.round(service.price * barber.commission / 100), shop.id, barber.id, day, end, start, ...phoneParams);
    if (!result.changes) throw new ApiError(publicBooking
      ? 'Não foi possível confirmar a reserva. Escolha outro horário ou fale com a barbearia.'
      : 'Esse horário acabou de ficar indisponível. Escolha outro.', 409);
    if (publicBooking) bookingsByShop.take(shop.id, attemptTime);
    return { id, day, start, service: service.name, barber: barber.name };
  });
}

async function createShop(db, owner, body) {
  const name = required(body.name, 'o nome da barbearia', 70);
  const slug = shopSlug(body.slug || name);
  if (slug.length < 3 || slug === 'estudio-nx') throw new ApiError('Escolha outro endereço para sua página.');
  const plan = Object.hasOwn(plans, body.plan) ? body.plan : 'profissional';
  const cycle = body.cycle === 'annual' ? 'annual' : 'monthly';
  const barber = required(body.barber, 'seu nome');
  const responsible = responsibleFields(body);
  const id = uid();
  const barberId = uid();
  try {
    await db.transaction(async () => {
      if (owner !== 'nxbarber-local-owner' && !await first(db,'SELECT id FROM nxbarber.accounts WHERE id=? FOR UPDATE',owner)) {
        throw new ApiError('Conta encerrada. Entre novamente.',401);
      }
      await run(db, 'INSERT INTO nxbarber.shops (id,owner,name,slug,plan,cycle,created) VALUES (?,?,?,?,?,?,?)', id, owner, name, slug, plan, cycle, Date.now());
      await run(db, 'INSERT INTO nxbarber.team (id,shop,name,title) VALUES (?,?,?,?)', barberId, id, barber, 'Barbeiro principal');
      await run(db, 'INSERT INTO nxbarber.shop_primary_barbers (shop,barber) VALUES (?,?)', id, barberId);
      await writeResponsible(db, id, responsible);
      await run(db, 'INSERT INTO nxbarber.services (id,shop,name,duration,price) VALUES (?,?,?,?,?)', uid(), id, 'Corte clássico', 30, 4500);
    });
  } catch (error) {
    if (error.code === '23505') throw new ApiError('Essa conta ou endereço já está em uso.', 409);
    throw error;
  }
  return { id, slug };
}

async function saveSettings(db, shop, body, allowed) {
  const hasResponsible = Object.hasOwn(body, 'fullName') || Object.hasOwn(body, 'cpf');
  if (!allowed && !hasResponsible) throw new ApiError('Assine um plano para continuar usando o painel.', 403);
  await db.withShopLock(shop,async () => {
    const current = hasResponsible && !body.cpf ? await readResponsible(db,shop) : null;
    const responsible = hasResponsible ? responsibleFields({...body,cpf:body.cpf || current?.cpf}) : null;
    if (allowed) await updateShopProfile(db, shop, body);
    if (responsible) await writeResponsible(db, shop, responsible);
  });
}

async function saveTeam(db, shop, body) {
  const name = required(body.name, 'o nome do profissional');
  const title = clean(body.title, 50) || 'Barbeiro';
  const commission = integer(body.commission, 0, 100);
  if (body.id) {
    await run(db, 'UPDATE nxbarber.team SET name=?,title=?,commission=? WHERE id=? AND shop=?', name, title, commission, clean(body.id), shop.id);
    return;
  }
  const result = await run(db, `INSERT INTO nxbarber.team (id,shop,name,title,commission) SELECT ?,?,?,?,? WHERE ${teamHasCapacity}`,
    uid(), shop.id, name, title, commission, shop.id, shop.id);
  if (!result.changes) throw teamLimitError();
}

async function reactivateTeam(db, shopId, body) {
  const id = clean(body.id);
  const result = await run(db, `UPDATE nxbarber.team SET active=1
    WHERE id=? AND shop=? AND active=0
      AND (SELECT plan FROM nxbarber.shops WHERE id=?) <> 'starter'
      AND ${teamHasCapacity}`, id, shopId, shopId, shopId, shopId);
  if (result.changes) return;
  const barber = await first(db, 'SELECT active FROM nxbarber.team WHERE id=? AND shop=?', id, shopId);
  if (!barber) throw new ApiError('Profissional não encontrado.', 404);
  if ((await first(db, 'SELECT plan FROM nxbarber.shops WHERE id=?', shopId)).plan === 'starter') {
    throw new ApiError('A reativação está disponível a partir do plano Profissional.', 403);
  }
  if (!barber.active) throw teamLimitError();
}

async function saveService(db, shop, body) {
  const name = required(body.name, 'o nome do serviço');
  const duration = integer(body.duration, 15, 240);
  const price = integer(body.price, 0, 10000000);
  if (body.id) {
    await run(db, 'UPDATE nxbarber.services SET name=?,duration=?,price=? WHERE id=? AND shop=?', name, duration, price, clean(body.id), shop.id);
  } else {
    await run(db, 'INSERT INTO nxbarber.services (id,shop,name,duration,price) VALUES (?,?,?,?,?)', uid(), shop.id, name, duration, price);
  }
}

export async function handleApi(request, env) {
  const url = new URL(request.url);
  const [area, action, sub] = url.pathname.slice(5).split('/');
  let db = env.db;
  const source = env.source ?? 'unknown';
  const get = request.method === 'GET';
  try {
    if (!get && request.method !== 'POST') throw new ApiError('Método não permitido.', 405);
    if (!get && area === 'stripe' && action === 'webhook' && sub === undefined) return await env.billing.webhook(request);
    if (!get && request.headers.get('origin') !== url.origin) throw new ApiError('Origem inválida.', 403);
    if (area === 'admin' && env.admin && sub === undefined) return await env.admin.handle(request, action, source);
    if (area === 'auth' && !get) return await env.auth.handle(request, action, source);
    if (area === 'session' && get) return send({ authenticated: Boolean(await env.auth.owner(request)), local:env.local });
    if (area === 'photo' && get) {
      const meta = await first(db, 'SELECT mime,sanitized FROM nxbarber.photos WHERE id=?', action || '');
      const body = await publicImage(env.photos,action,meta);
      if (!body) throw new ApiError('Foto não encontrada.',404);
      return new Response(body, { headers: { 'content-type': 'image/webp', 'x-content-type-options': 'nosniff', 'cache-control': 'public, max-age=60' } });
    }
    if (area === 'public' && action) {
      const booking = !get && sub === 'book';
      if (booking) bookingsBySource.take(source);
      const shop = await getShop(db, action);
      db = db.forShop?.(shop.id) ?? db;
      const allowed = !await env.admin?.restriction(shop.id) && (await env.billing.access(shop)).allowed;
      if (get && !sub) {
        const { created, ...profile } = shop;
        return send({ ...await readShop(db, profile, true), bookingAvailable:allowed, phoneVerification:Boolean(env.phoneVerification), bookingMaxDay:bookingMaxDay() });
      }
      if (!allowed) throw new ApiError('A agenda desta barbearia está indisponível.', 403);
      if (!get && sub === 'sms' && env.phoneVerification) {
        const body = await request.json();
        await env.phoneVerification.send(body?.phone,source);
        return send({ok:true});
      }
      if (get && sub === 'slots') return await bookingSlots(db, shop, url.searchParams, true);
      if (booking) {
        bookingsByShopSource.take(`${source}|${shop.id}`);
        const body = await request.json();
        if (env.phoneVerification) {
          const verifiedPhone = await env.phoneVerification.confirm(body?.phone,body?.code,source);
          body.phone = verifiedPhone;
        }
        return send(await createBooking(db, shop, body, true), 201);
      }
      throw new ApiError('Rota não encontrada.', 404);
    }
    const user = await env.auth.owner(request);
    if (!user) throw new ApiError('Entre na sua conta.', 401);
    const shop = await first(db, 'SELECT * FROM nxbarber.shops WHERE owner=?', user);
    if (shop && db.forShop) db = db.forShop(shop.id);
    const restriction = shop && await env.admin?.restriction(shop.id);
    if (area === 'dashboard' && (get || action === 'clientes')) {
      if (!get) {
        const body = await request.json();
        url.searchParams.set('tab','clientes');
        url.searchParams.set('search',clean(body?.search,100));
      }
      if (!shop) return send({ shop:null });
      const billing = await env.billing.summary(shop);
      if (restriction) return send({ shop, billing:{ ...billing, allowed:false }, restriction });
      const tab = url.searchParams.get('tab') || 'inicio';
      let responsible;
      if (tab === 'configuracoes' || !billing.allowed) {
        const profile = await readResponsible(db,shop.id);
        responsible = {fullName:profile.fullName,lastDigits:profile.cpf.slice(-2)};
      }
      const directory = billing.allowed && tab === 'clientes' ? await clientDirectory(db,shop.id,url.searchParams) : {};
      return send(billing.allowed ? { ...await readShop(db,shop,false,url.searchParams), billing, responsible,...directory } : { shop,billing,responsible });
    }
    if (!get && area === 'shop' && !shop) return send(await createShop(db, user, await request.json()), 201);
    if (!shop) throw new ApiError('Cadastre sua barbearia primeiro.', 404);
    if (restriction) throw new ApiError('O acesso da barbearia está restrito pela administração.', 403);
    if (!get && area === 'billing') return await env.billing.start(shop, action, url.origin);
    const allowed = (await env.billing.access(shop)).allowed;
    if (!get && area === 'settings' && !action) {
      await saveSettings(db,shop.id,await request.json(),allowed);
      return send({ ok:true });
    }
    if (!allowed) throw new ApiError('Assine um plano para continuar usando o painel.', 403);
    if (get && area === 'booking' && action === 'slots') return await bookingSlots(db, shop, url.searchParams);
    if (get) throw new ApiError('Rota não encontrada.', 404);
    if (area === 'gallery' && action === 'upload') {
      await savePhoto(env, shop.id, request);
      return send({ ok: true });
    }
    const body = await request.json();
    if (area === 'team' && action === 'save') await db.withShopLock(shop.id, () => saveTeam(db, shop, body));
    else if (area === 'team' && action === 'reactivate') await db.withShopLock(shop.id, () => reactivateTeam(db, shop.id, body));
    else if (area === 'service' && action === 'save') await saveService(db, shop, body);
    else if (area === 'service' && action === 'archive') await run(db, 'UPDATE nxbarber.services SET active=0 WHERE id=? AND shop=?', clean(body.id), shop.id);
    else if (area === 'team' && action === 'archive') {
      const result = await db.withShopLock(shop.id, () => run(db, 'UPDATE nxbarber.team SET active=0 WHERE id=? AND shop=? AND (SELECT count(*) FROM nxbarber.team WHERE shop=? AND active=1)>1', clean(body.id), shop.id, shop.id));
      if (!result.changes) throw new ApiError('Mantenha pelo menos um profissional ativo.');
    } else if (area === 'booking' && action === 'save') return send(await createBooking(db, shop, body), 201);
    else if (area === 'booking' && action === 'status') {
      if (!['completed', 'cancelled'].includes(body.status)) throw new ApiError('Status inválido.');
      const result = await run(db, "UPDATE nxbarber.bookings SET status=? WHERE id=? AND shop=? AND status='scheduled'", body.status, clean(body.id), shop.id);
      if (!result.changes) throw new ApiError('Esse agendamento já foi atualizado.', 409);
    } else if (area === 'finance' && action === 'save') {
      if (shop.plan === 'starter') throw new ApiError('O controle financeiro está disponível a partir do plano Profissional.', 403);
      const kind = body.kind === 'expense' ? 'expense' : 'income';
      await run(db, 'INSERT INTO nxbarber.ledger (id,shop,title,kind,amount,day) VALUES (?,?,?,?,?,?)', uid(), shop.id, required(body.title, 'a descrição'), kind, integer(body.amount, 1, 100000000), validDay(body.day));
    } else if (area === 'gallery' && action === 'delete') {
      await deletePhoto(env, shop.id, clean(body.id));
    } else throw new ApiError('Rota não encontrada.', 404);
    return send({ ok: true });
  } catch (error) {
    if (error instanceof ApiError) return send({ error:error.message }, error.status, error.headers);
    if (error instanceof SyntaxError) return send({ error:'Dados inválidos.' }, error.status ?? 400);
    console.error('Falha na API NxBarber',error?.name,error?.code);
    return send({ error:'Não foi possível concluir a operação. Tente de novo.' }, error.status ?? 500);
  }
}
