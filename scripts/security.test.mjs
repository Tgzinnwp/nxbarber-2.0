import sharp from 'sharp';
import { readFile } from 'node:fs/promises';
import { createBookingVerification } from '../server/booking-verification.mjs';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { testDatabase } from './test-database.mjs';
import { test } from 'node:test';
import { bookingFields } from '../public/booking.js';
import { handleApi } from '../server/api.mjs';
import { createAuth } from '../server/auth.mjs';
import { createClientSource } from '../server/client-source.mjs';
import { deletePhoto, measureExistingPhotos, queueInterruptedUploads, removeQueuedPhoto, savePhoto } from '../server/gallery.mjs';
import { createRateLimit } from '../server/rate-limit.mjs';
import { createSite } from '../server/site.mjs';

const origin = 'http://localhost:3000';
const password = 'senha-local-ficticia';
const account = { email:'barbeiro@example.test', password };

async function database(t) {
  const db = await testDatabase();
  t.after(() => db.close());
  return db;
}

function call(env, path, body, source) {
  return handleApi(new Request(`${origin}/api/${path}`, {
    method:body === undefined ? 'GET' : 'POST', headers:{ origin },
    body:body === undefined || body instanceof FormData ? body : JSON.stringify(body)
  }), { ...env, source });
}

async function bookingFixture(t) {
  const db = await database(t);
  for (const slug of ['primeira', 'segunda']) {
    const shop = randomUUID();
    await db.prepare('INSERT INTO nxbarber.shops (id,owner,name,slug,plan,cycle,created) VALUES (?,?,?,?,?,?,?)')
      .run(shop, `owner-${slug}`, slug, slug, 'starter', 'monthly', Date.now());
    await db.prepare('INSERT INTO nxbarber.team (id,shop,name) VALUES (?,?,?)').run(`team-${slug}`, shop, 'Barbeiro');
    await db.prepare('INSERT INTO nxbarber.services (id,shop,name,duration,price) VALUES (?,?,?,?,?)')
      .run(`service-${slug}`, shop, 'Corte', 30, 4500);
  }
  return { db, auth:{ owner:() => 'owner-primeira' }, billing:{ access:() => ({ allowed:true }) } };
}

function shiftDay(value, offset = 1) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}

async function galleryFixture(t) {
  const db = await database(t);
  const first = randomUUID();
  const second = randomUUID();
  const add = db.prepare("INSERT INTO nxbarber.shops (id,owner,name,slug,plan,cycle,created) VALUES (?,?,?,?,'starter','monthly',0)");
  await add.run(first, 'first', 'Primeira', 'primeira');
  await add.run(second, 'second', 'Segunda', 'segunda');
  const files = new Map();
  const photos = {
    async size(id) { return files.get(id)?.size ?? 0; },
    async put(id, file) { files.set(id, file); },
    async delete(id) { files.delete(id); },
    async get(id) { return files.has(id) ? { body:files.get(id).stream() } : null; }
  };
  const env = { db, photos, auth:{ owner:() => 'first' }, billing:{ access:() => ({ allowed:true }) } };
  return { env, first, second, files, other:{ ...env, auth:{ owner:() => 'second' } } };
}

function photoForm(size = 90) {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAACXBIWXMAAAPoAAAD6AG1e1JrAAAADElEQVQImWP4//8/AAX+Av5Y8msOAAAAAElFTkSuQmCC', 'base64');
  const data = new FormData();
  data.set('photo', new File([png, Buffer.alloc(size - png.length)], 'corte.png', { type:'image/png' }));
  data.set('title', 'Corte de teste');
  return data;
}

async function authFixture(t, sendMail) {
  const db = await database(t);
  const delivered = [];
  const auth = createAuth(db, { production:false, localOwner:false, publicUrl:origin,
    mail:async message => {
      if (sendMail) await sendMail(message);
      delivered.push(message);
    } });
  return { env:{ db, auth }, delivered };
}

async function seedGalleryFile(db, shop, id, bytes, pendingSince = null) {
  await db.prepare('INSERT INTO nxbarber.gallery_storage (id,shop,bytes,pending_since) VALUES (?,?,?,?)').run(id, shop, bytes, pendingSince);
}

test('IP encaminhado só é aceito através de proxies confiáveis', () => {
  const direct = createClientSource();
  assert.equal(direct('::ffff:192.0.2.1', '198.51.100.2'), '192.0.2.1');
  const proxied = createClientSource('10.0.0.0/24, 2001:db8:ffff::1');
  assert.equal(proxied('192.0.2.1', '198.51.100.2'), '192.0.2.1');
  assert.equal(proxied('10.0.0.1', '203.0.113.2, 198.51.100.2, 10.0.0.3'), '198.51.100.2');
  assert.equal(proxied('10.0.0.1', '198.51.100.2, inválido'), '10.0.0.1');
  assert.equal(proxied('2001:db8:ffff::1', '2001:0DB8:3:4::10'), direct('2001:db8:3:4:1:2:3:4'));
  assert.throws(() => createClientSource('invalid'), /NXBARBER_TRUSTED_PROXIES/);
});

test('o limite expira e uma tabela cheia aceita novas origens', () => {
  const limit = createRateLimit(1, 2000, 'Aguarde.', 2);
  limit.take('a', 0);
  limit.take('b', 100);
  limit.take('c', 200);
  assert.throws(() => limit.take('b', 1100), { status:429, headers:{ 'retry-after':'1' } });
  limit.take('b', 2100);
  limit.take('a', 2101);
});

test('cadastro e login têm cotas independentes e o bloqueio de login respeita a origem', async t => {
  const { env, delivered } = await authFixture(t);
  const source = '192.0.2.10';
  assert.equal((await call(env, 'auth/register', account, source)).status, 202);
  await env.auth.deliverVerificationEmails();
  const token = new URL(delivered[0].link).hash.slice(1);
  assert.equal((await call(env, 'auth/confirm-email', { token, password }, source)).status, 201);
  for (let i = 0; i < 5; i++) {
    assert.equal((await call(env, 'auth/register', account, source)).status, 202);
  }
  const limitedRegistration = await call(env, 'auth/register', { email:'outro@example.test', password }, source);
  assert.equal(limitedRegistration.status, 429);
  assert.ok(Number(limitedRegistration.headers.get('retry-after')) > 0);
  for (let i = 0; i < 8; i++) {
    const email = i % 2 ? 'BARBEIRO@Example.test' : account.email;
    assert.equal((await call(env, 'auth/login', { email, password:'incorreta' }, source)).status, 401);
  }
  const limitedLogin = await call(env, 'auth/login', account, source);
  assert.equal(limitedLogin.status, 429);
  assert.ok(Number(limitedLogin.headers.get('retry-after')) > 0);
  const result = await call(env, 'auth/login', account, '192.0.2.11');
  assert.equal(result.status, 200);
  assert.match(result.headers.get('set-cookie'), /nxbarber_session=/);
});

test('alternar e-mails preserva o limite de login por origem', async t => {
  const { env } = await authFixture(t);
  for (let i = 0; i < 30; i++) {
    const result = await call(env, 'auth/login', { email:`conta${i}@example.test`, password }, '192.0.2.12');
    assert.equal(result.status, 401);
  }
  assert.equal((await call(env, 'auth/login', account, '192.0.2.12')).status, 429);
  assert.equal((await call(env, 'auth/login', account, '192.0.2.13')).status, 401);
  assert.equal((await call(env, 'auth/register', account, '192.0.2.12')).status, 202);
});

test('o cadastro tem resposta uniforme e só cria a conta após comprovação do e-mail', async t => {
  const { env, delivered } = await authFixture(t);
  const requested = { email:'BARBEIRO@Example.test', password:'senha-do-envio-ignorada', plan:'business', cycle:'annual' };
  const fresh = await call(env, 'auth/register', requested);
  assert.equal(fresh.status, 202);
  assert.equal(fresh.headers.get('set-cookie'), null);
  assert.equal((await env.db.prepare('SELECT count(*) AS total FROM nxbarber.accounts').get()).total, 0);
  assert.equal((await env.db.prepare('SELECT count(*) AS total FROM nxbarber.sessions').get()).total, 0);
  assert.equal((await call(env, 'auth/login', account)).status, 401);
  const pending = await call(env, 'auth/register', account);
  await env.auth.deliverVerificationEmails();
  assert.equal(delivered.length, 1);
  assert.equal(delivered[0].email, account.email);
  const link = new URL(delivered[0].link);
  assert.equal(link.pathname, '/confirmar-email');
  assert.equal(link.search, '');
  const token = link.hash.slice(1);
  assert.match(token, /^[a-f0-9]{64}$/);
  assert.notEqual((await env.db.prepare('SELECT token_hash FROM nxbarber.email_verifications').get()).token_hash, token);

  const site = createSite(async () => ({ body:'Página de confirmação', type:'text/html' }), { handleApi });
  const opened = await site.fetch(new Request(link),env);
  assert.equal(opened.headers.get('cache-control'), 'no-store');
  assert.equal((await env.db.prepare('SELECT count(*) AS total FROM nxbarber.accounts').get()).total, 0);
  assert.equal((await call(env, 'auth/confirm-email', { token, password:'curta' })).status, 400);
  const confirmed = await call(env, 'auth/confirm-email', { token, password });
  assert.equal(confirmed.status, 201);
  assert.match(confirmed.headers.get('set-cookie'), /nxbarber_session=/);
  assert.deepEqual(await confirmed.json(), { ok:true, plan:'business', cycle:'annual' });
  assert.equal((await call(env, 'auth/login', { email:account.email, password:requested.password })).status, 401);

  const inUse = await call(env, 'auth/register', account);
  await env.auth.deliverVerificationEmails();
  assert.equal(delivered.length, 1);
  const responseView = async response => ({ status:response.status, headers:[...response.headers], body:await response.json() });
  const expected = await responseView(fresh);
  assert.deepEqual(await responseView(pending), expected);
  assert.deepEqual(await responseView(inUse), expected);
  const withoutMail = { ...env, auth:createAuth(env.db,{ production:false, localOwner:false }) };
  assert.equal((await call(withoutMail, 'auth/login', account)).status, 200);
});

test('links expirados e reutilizados são recusados e duas confirmações só criam uma sessão', async t => {
  const { env, delivered } = await authFixture(t);
  assert.equal((await call(env, 'auth/register', account)).status, 202);
  await env.auth.deliverVerificationEmails();
  const expired = new URL(delivered[0].link).hash.slice(1);
  await env.db.prepare('UPDATE nxbarber.email_verifications SET expires=0 WHERE email=?').run(account.email);
  assert.equal((await call(env, 'auth/confirm-email', { token:expired, password })).status, 400);
  assert.equal((await call(env, 'auth/register', account)).status, 202);
  await env.auth.deliverVerificationEmails();
  const token = new URL(delivered[1].link).hash.slice(1);
  assert.notEqual(token, expired);
  const responses = await Promise.all([
    call(env, 'auth/confirm-email', { token, password }),
    call(env, 'auth/confirm-email', { token, password })
  ]);
  assert.deepEqual(responses.map(response => response.status).sort(), [201,400]);
  assert.equal((await call(env, 'auth/confirm-email', { token, password })).status, 400);
  assert.equal((await env.db.prepare('SELECT count(*) AS total FROM nxbarber.sessions').get()).total, 1);
});

test('falhas de entrega são reprocessadas sem expor o resultado no cadastro', async t => {
  let fail = true;
  const { env, delivered } = await authFixture(t, async () => {
    if (fail) throw new Error('falha de SMTP simulada');
  });
  const log = t.mock.method(console, 'error', () => {});
  const first = await call(env, 'auth/register', account);
  await env.auth.deliverVerificationEmails();
  assert.equal(first.status, 202);
  assert.equal(log.mock.callCount(), 1);
  assert.equal(delivered.length, 0);
  assert.ok((await env.db.prepare('SELECT next_attempt FROM nxbarber.email_verifications').get()).next_attempt > Date.now());
  const second = await call(env, 'auth/register', account);
  assert.equal(second.status, 202);
  assert.deepEqual(await first.json(), await second.json());
  fail = false;
  await env.db.prepare('UPDATE nxbarber.email_verifications SET next_attempt=0').run();
  await env.auth.deliverVerificationEmails();
  await env.auth.deliverVerificationEmails();
  assert.equal(delivered.length, 1);
  const token = new URL(delivered[0].link).hash.slice(1);
  assert.equal((await call(env, 'auth/confirm-email', { token, password })).status, 201);
});

test('a janela pública e a cota por telefone valem no servidor e preservam a reserva interna', async t => {
  const env = await bookingFixture(t);
  const publicShop = await (await call(env, 'public/primeira')).json();
  const { bookingMaxDay } = publicShop;
  assert.ok(bookingFields(publicShop).includes(`max="${bookingMaxDay}"`));
  const extraDay = shiftDay(bookingMaxDay);
  const slots = day => `public/primeira/slots?day=${day}&barber=team-primeira&service=service-primeira`;
  assert.ok((await (await call(env, slots(bookingMaxDay))).json()).slots.includes(540));
  assert.equal((await call(env, slots(extraDay))).status, 400);
  const privateSlots = `booking/slots?day=${extraDay}&barber=team-primeira&service=service-primeira`;
  assert.ok((await (await call(env, privateSlots)).json()).slots.includes(540));
  assert.equal((await call({ ...env, auth:{ owner:() => null } }, privateSlots)).status, 401);
  assert.equal((await call(env, privateSlots.replace('team-primeira', 'team-segunda'))).status, 400);
  const booking = { barber:'team-primeira', service:'service-primeira', day:bookingMaxDay, start:540,
    name:'Cliente de teste', phone:'(11) 99999-0000' };
  const book = (body, source) => call(env, 'public/primeira/book', { ...booking, ...body }, source);
  assert.equal((await book({ day:extraDay }, '192.0.2.20')).status, 400);
  for (let i = 0; i < 3; i++) {
    assert.equal((await book({ start:540 + 30 * i }, '192.0.2.20')).status, 201);
  }
  const responses = await Promise.all([
    book({ start:630, phone:'+55 11 99999-0000' }, '192.0.2.21'),
    book({ start:660, phone:'11999990000' }, '192.0.2.22')
  ]);
  assert.deepEqual(responses.map(result => result.status).sort(), [201, 409]);
  assert.equal((await book({ start:690, phone:'11999990001' }, '192.0.2.23')).status, 201);
  await env.db.prepare("UPDATE nxbarber.bookings SET status='cancelled' WHERE start=540").run();
  assert.equal((await book({ start:720 }, '192.0.2.24')).status, 201);
  assert.equal((await call(env, 'booking/save', { ...booking, day:extraDay })).status, 201);
});

test('a agenda limita tentativas por origem e só conta reservas confirmadas na cota da barbearia', async t => {
  const env = await bookingFixture(t);
  const source = '192.0.2.30';
  for (let i = 0; i < 6; i++) {
    assert.equal((await call(env, 'public/primeira/book', {}, source)).status, 400);
  }
  const limited = await call(env, 'public/primeira/book', {}, source);
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal((await call(env, 'public/segunda/book', {}, source)).status, 400);
  const { bookingMaxDay } = await (await call(env, 'public/primeira')).json();
  for (let i = 0; i < 60; i++) {
    const booking = { barber:'team-primeira', service:'service-primeira', day:shiftDay(bookingMaxDay, -4 + Math.floor(i / 20)),
      start:540 + 30 * (i % 20), name:'Cliente de teste', phone:`11999990${String(i).padStart(3, '0')}` };
    assert.equal((await call(env, 'public/primeira/book', booking, `198.51.100.${i + 1}`)).status, 201);
  }
  const booking = { barber:'team-primeira', service:'service-primeira', day:bookingMaxDay, start:540,
    name:'Cliente de teste', phone:'11999991999' };
  assert.equal((await call(env, 'public/primeira/book', booking, '198.51.100.61')).status, 429);
  assert.equal((await call(env, 'public/segunda/book', { ...booking, barber:'team-segunda', service:'service-segunda' }, '198.51.100.61')).status, 201);
  for (let i = 0; i < 30; i++) {
    assert.equal((await call(env, 'public/inexistente/book', {}, '203.0.113.5')).status, 404);
  }
  assert.equal((await call(env, 'public/segunda/book', {}, '203.0.113.5')).status, 429);
});

test('a galeria mede as fotos antigas, aplica a cota por barbearia e devolve o espaço ao excluir', async t => {
  const { env, other, first, files } = await galleryFixture(t);
  const old = env.db.prepare("INSERT INTO nxbarber.photos (id,shop,title,mime,created) VALUES (?,?,'Foto antiga','image/png',0)");
  for (let i = 0; i < 9; i++) {
    const id = `old-${i}`;
    await old.run(id, first);
    files.set(id, new Blob([Buffer.alloc(4_000_000)]));
  }
  await measureExistingPhotos(env.db, env.photos);
  await measureExistingPhotos(env.db, env.photos);
  assert.equal((await env.db.prepare('SELECT SUM(bytes) AS total FROM nxbarber.gallery_storage WHERE shop=?').get(first)).total, 36_000_000);
  assert.equal((await call(env, 'gallery/upload', photoForm(4_000_000))).status, 200);
  assert.equal((await call(env, 'gallery/upload', photoForm())).status, 409);
  assert.equal(files.size, 10);
  assert.equal((await call(other, 'gallery/delete', { id:'old-0' })).status, 200);
  assert.ok(files.has('old-0'));
  assert.equal((await call(other, 'gallery/upload', photoForm())).status, 200);
  assert.equal((await call(env, 'gallery/delete', { id:'old-0' })).status, 200);
  assert.ok(!files.has('old-0'));
  assert.equal((await call(env, 'gallery/upload', photoForm())).status, 200);
});

test('a galeria limita o número de arquivos e a frequência por barbearia', async t => {
  const { env, other, first, files, second } = await galleryFixture(t);
  for (let i = 0; i < 40; i++) await seedGalleryFile(env.db, first, `tiny-${i}`, 1);
  assert.equal((await call(env, 'gallery/upload', photoForm())).status, 409);
  assert.equal(files.size, 0);
  for (let i = 0; i < 10; i++) {
    assert.equal((await call(other, 'gallery/upload', photoForm(), `192.0.2.${i + 1}`)).status, 200);
  }
  const limited = await call(other, 'gallery/upload', photoForm(), '198.51.100.20');
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) > 0);
  assert.equal((await env.db.prepare('SELECT count(*) AS quantity FROM nxbarber.photos WHERE shop=?').get(second)).quantity, 10);
});

test('uploads simultâneos reservam a cota antes de gravar e arquivos pendentes ficam fora da galeria', async t => {
  const { env, first } = await galleryFixture(t);
  await seedGalleryFile(env.db, first, 'existing', 36_000_000);
  const writing = Promise.withResolvers();
  const finish = Promise.withResolvers();
  const put = env.photos.put;
  env.photos.put = async (id, file) => {
    writing.resolve(id);
    await finish.promise;
    return put(id, file);
  };
  const upload = call(env, 'gallery/upload', photoForm(4_000_000));
  try {
    const id = await Promise.race([writing.promise, upload.then(result => assert.fail(`Upload retornou ${result.status} antes de gravar`))]);
    assert.equal((await call(env, 'photo/' + id)).status, 404);
    assert.equal((await call(env, 'gallery/upload', photoForm())).status, 409);
  } finally {
    finish.resolve();
    assert.equal((await upload).status, 200);
  }
});

test('a cota continua reservada quando a limpeza falha e é liberada após a limpeza', async t => {
  const { env, first, files } = await galleryFixture(t);
  const originalPut = env.photos.put;
  env.photos.put = async () => { throw new Error('falha de gravação simulada'); };
  const upload = new Request(origin + '/api/gallery/upload', { method:'POST', body:photoForm() });
  await assert.rejects(savePhoto(env, first, upload), /falha de gravação/);
  assert.equal((await env.db.prepare('SELECT count(*) AS total FROM nxbarber.gallery_storage').get()).total, 0);
  env.photos.put = originalPut;
  assert.equal((await call(env, 'gallery/upload', photoForm())).status, 200);
  const { id } = await env.db.prepare('SELECT id FROM nxbarber.photos').get();
  await assert.rejects(deletePhoto({ ...env, photos:{ delete:async () => { throw new Error('falha de remoção'); } } }, first, id), /falha de remoção/);
  assert.ok(files.has(id));
  assert.ok(await env.db.prepare('SELECT id FROM nxbarber.gallery_storage WHERE id=?').get(id));
  assert.ok(await env.db.prepare('SELECT id FROM nxbarber.admin_photo_cleanup WHERE id=?').get(id));
  await removeQueuedPhoto(env.db, env.photos, id);
  assert.ok(!files.has(id));
  assert.equal((await env.db.prepare('SELECT count(*) AS total FROM nxbarber.gallery_storage').get()).total, 0);

  await seedGalleryFile(env.db, first, 'interrupted', 100, 0);
  files.set('interrupted', new Blob(['imagem incompleta']));
  await queueInterruptedUploads(env.db);
  assert.ok(await env.db.prepare("SELECT id FROM nxbarber.admin_photo_cleanup WHERE id='interrupted'").get());
  await removeQueuedPhoto(env.db, env.photos, 'interrupted');
  assert.equal((await env.db.prepare('SELECT count(*) AS total FROM nxbarber.gallery_storage').get()).total, 0);
});

test('recuperação por e-mail revoga todas as sessões e o link só pode ser usado uma vez', async t => {
  const {env,delivered} = await authFixture(t);
  await call(env,'auth/register',{email:account.email});
  await env.auth.deliverVerificationEmails();
  const token = new URL(delivered[0].link).hash.slice(1);
  const first = await call(env,'auth/confirm-email',{token,password});
  const second = await call(env,'auth/login',account);
  const sessions = [first,second].map(r => new Request(origin,{headers:{cookie:r.headers.get('set-cookie').split(';')[0]}}));
  for (const req of sessions) assert.ok(await env.auth.owner(req));
  assert.equal((await call(env,'auth/forgot',{email:account.email})).status,202);
  assert.equal(delivered[1].purpose,'reset');
  const reset = {token:new URL(delivered[1].link).hash.slice(1),password:password+'-alterada'};
  assert.equal((await call(env,'auth/reset',reset)).status,200);
  assert.equal((await call(env,'auth/reset',reset)).status,400);
  for (const req of sessions) assert.ok(!await env.auth.owner(req));
  assert.equal((await call(env,'auth/login',account)).status,401);
  const login = await call(env,'auth/login',{...account,password:reset.password});
  assert.equal(login.status,200);
  const all = await env.auth.handle(new Request(origin,{headers:{cookie:login.headers.get('set-cookie').split(';')[0]}}),'logout-all');
  assert.equal(all.status,200);
  assert.equal((await env.db.prepare('SELECT count(*) AS total FROM nxbarber.sessions').get()).total,0);
});

test('galeria reprocessa JPEG antigo com EXIF antes de servir e remove os metadados dos novos',async t => {
  const {env,first,files} = await galleryFixture(t);
  const original = await sharp({create:{width:12,height:12,channels:3,background:'blue'}})
    .withExif({IFD0:{Artist:'Fotógrafo de teste'}}).jpeg().toBuffer();
  assert.ok((await sharp(original).metadata()).exif);
  files.set('antiga',new Blob([original]));
  await env.db.prepare("INSERT INTO nxbarber.photos(id,shop,title,mime,created) VALUES ('antiga',?,'Foto','image/jpeg',0)").run(first);
  const form = new FormData();
  form.set('photo',new File([original],'nova.jpg',{type:'image/jpeg'}));
  form.set('title','Nova');
  assert.equal((await call(env,'gallery/upload',form)).status,200);
  const photos = await env.db.prepare('SELECT id FROM nxbarber.photos').all();
  for (const photo of photos) {
    const response = await call(env,'photo/'+photo.id);
    const metadata = await sharp(Buffer.from(await response.arrayBuffer())).metadata();
    assert.equal(metadata.format,'webp');
    assert.equal(metadata.exif,undefined);
  }
});

test('o escopo RLS limita leituras e inserções à barbearia da transação',async t => {
  const {db} = await bookingFixture(t);
  const sql = await readFile(new URL('./configure-tenant-rls.sql',import.meta.url),'utf8');
  await db.exec(sql);
  await db.exec(sql);
  const shops = await db.prepare('SELECT id FROM nxbarber.shops ORDER BY slug').all();
  for (const shop of shops) {
    const scope = db.tenant(shop.id);
    assert.deepEqual(await scope.prepare('SELECT id FROM nxbarber.shops').all(),[shop]);
    assert.deepEqual(await scope.prepare('SELECT DISTINCT shop FROM nxbarber.team').all(),[{shop:shop.id}]);
    const other = shops.find(row => row.id!==shop.id);
    await assert.rejects(scope.prepare("INSERT INTO nxbarber.team(id,shop,name) VALUES ('novo',?,'Outra')").run(other.id),/row.level security/i);
  }
});

test('a reserva com SMS habilitado só ocupa o horário após confirmação do telefone',async t => {
  const env = await bookingFixture(t);
  let approved = false;
  const targets = [];
  env.phoneVerification = createBookingVerification(env.db,{
    TWILIO_VERIFY_SERVICE_SID:'VA'+'a'.repeat(32),TWILIO_API_KEY_SID:'SK'+'b'.repeat(32),TWILIO_API_KEY_SECRET:randomUUID()
  },async (url,{body}) => {
    targets.push(body.get('To'));
    return Response.json({status:url.endsWith('/VerificationCheck') && approved ? 'approved' : 'pending'});
  });
  const day = shiftDay(new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Sao_Paulo'}).format());
  const booking = {barber:'team-primeira',service:'service-primeira',phone:'(11) 91234-5678',name:'Teste',day,start:540};
  assert.equal((await call(env,'public/primeira/sms',booking)).status,200);
  assert.equal((await call(env,'public/primeira/sms',booking)).status,429);
  assert.equal((await call(env,'public/primeira/book',booking)).status,400);
  booking.code='123456';
  assert.equal((await call(env,'public/primeira/book',booking)).status,400);
  assert.equal((await env.db.prepare('SELECT COUNT(*) AS n FROM nxbarber.bookings').get()).n,0);
  approved = true;
  assert.equal((await call(env,'public/primeira/book',booking)).status,201);
  assert.ok(targets.every(to=>to==='+5511912345678'));
});

test('as telas privadas consultam só seu período, mascaram o CPF e respeitam o plano',async t => {
  const env = await bookingFixture(t);
  env.billing.summary = async () => ({allowed:true});
  const shop = (await env.db.prepare("SELECT id FROM nxbarber.shops WHERE slug='primeira'").get()).id;
  await env.db.prepare('INSERT INTO nxbarber.shop_responsibles(shop,full_name,cpf) VALUES (?,?,?)').run(shop,'Titular','00000000191');
  await env.db.prepare("INSERT INTO nxbarber.ledger VALUES ('l',?,'Entrada','income',100,'2026-12-01')").run(shop);
  await env.db.prepare(`INSERT INTO nxbarber.bookings(id,shop,barber,service,name,phone,day,start,"end",price,commission)
    VALUES ('b',?,'team-primeira','service-primeira','Cliente','11912345678','2026-12-01',600,630,4000,200)`).run(shop);
  const settings = await (await call(env,'dashboard?tab=configuracoes')).json();
  assert.deepEqual(settings.responsible,{fullName:'Titular',lastDigits:'91'});
  assert.deepEqual(settings.bookings,[]);
  const finance = await (await call(env,'dashboard?tab=financeiro&month=2026-12')).json();
  assert.deepEqual(finance.ledger,[]);
  assert.deepEqual(finance.bookings,[]);
  const agenda = await (await call(env,'dashboard?tab=agenda&day=2026-12-01')).json();
  assert.equal(agenda.bookings.length,1);
  assert.equal(agenda.bookings[0].phone,undefined);
  assert.equal(agenda.responsible,undefined);
  const directory = await (await call(env,'dashboard/clientes',{search:'Cliente'})).json();
  assert.equal(directory.clients[0].phone,'11912345678');
  assert.deepEqual(directory.bookings,[]);
});
