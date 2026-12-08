import { confirmEmailChange } from '../server/email-change.mjs';
import assert from 'node:assert/strict';
import { createHmac, randomBytes } from 'node:crypto';
import { testDatabase } from './test-database.mjs';
import { test } from 'node:test';
import { adminCredentials, hashAdminPassword, matchingTimeStep } from '../server/admin-credentials.mjs';
import { createAdmin } from '../server/admin.mjs';
import { handleApi } from '../server/api.mjs';
import { createBilling } from '../server/billing.mjs';

const origin = 'https://nxbarber.example';
test('o diagnóstico informa quais variáveis administrativas precisam ser corrigidas', () => {
  assert.deepEqual(adminCredentials({username:'proprietario', totpSecret:'123456'}).invalid,
    ['NXBARBER_ADMIN_PASSWORD_HASH', 'NXBARBER_ADMIN_TOTP_SECRET']);
});

test('o autenticador aceita o vetor público da RFC 6238 em seis dígitos', () => {
  const key = Buffer.from('12345678901234567890');
  assert.equal(matchingTimeStep(key, '287082', 59000), 1);
  assert.equal(matchingTimeStep(key, '287082', 125000), null);
  assert.equal(matchingTimeStep(key, '12345', 59000), null);
});

test('administração isola a sessão, controla acesso e cobrança e exige confirmação para excluir', async () => {
  const db = await testDatabase();
  try {
    const seconds = Math.floor(Date.now() / 1000);
    const cycleEnd = seconds + 8 * 86400;
    const dateIn = days => new Date((seconds + days * 86400) * 1000).toISOString().slice(0,10);
    const subscription = {
      id:'sub_test', customer:'cus_test', livemode:false, status:'active',
      items:{data:[{id:'si_test',price:{id:'price_pro'},quantity:1,current_period_end:cycleEnd}]}
    };
    const renewal = {id:'in_renewal',customer:'cus_test',livemode:false,subscription:'sub_test',
      billing_reason:'subscription_cycle',created:cycleEnd,status:'draft',discounts:['di_existing']};
    const fieldsSent = [];
    const billing = createBilling(db,{
      key:'rk_test_fixture',webhookSecret:'whsec_fixture',renewalDiscounts:true,
      prices:{profissional:{monthly:'price_pro'},starter:{monthly:'price_starter'}},
      request:async (resource, options) => {
        const url = new URL(resource);
        if (url.pathname === '/v1/coupons') {
          assert.deepEqual(Object.fromEntries(options.body),{
            name:'Desconto na próxima renovação NxBarber',percent_off:'20',duration:'once',max_redemptions:'1'
          });
          return Response.json({id:'coupon_fixture',livemode:false});
        }
        if (url.pathname === '/v1/invoices/in_renewal') {
          if (options.method === 'POST') {
            const fields = Object.fromEntries(options.body);
            fieldsSent.push(fields);
            renewal.metadata = { nxbarber_renewal_coupon:fields['metadata[nxbarber_renewal_coupon]'] };
          }
          return Response.json(renewal);
        }
        if (url.pathname === '/v1/invoices') {
          assert.equal(url.searchParams.get('customer'),'cus_test');
          return Response.json({data:[{id:'in_test',total:6990,currency:'brl',created:1,status:'paid'}]});
        }
        if (url.pathname === '/v1/subscriptions') {
          assert.equal(url.searchParams.get('customer'),'cus_test');
          return Response.json({data:[subscription],has_more:false});
        }
        assert.equal(url.pathname,'/v1/subscriptions/sub_test');
        if (options.method === 'POST') {
          const fields = Object.fromEntries(options.body);
          fieldsSent.push(fields);
          if ('items[0][price]' in fields) subscription.items.data[0].price.id = fields['items[0][price]'];
          if ('pause_collection[behavior]' in fields) subscription.pause_collection = {behavior:fields['pause_collection[behavior]']};
          if ('pause_collection' in fields) subscription.pause_collection = null;
          if ('cancel_at_period_end' in fields) subscription.cancel_at_period_end = fields.cancel_at_period_end === 'true';
          if ('cancel_at' in fields) {
            subscription.cancel_at = Number(fields.cancel_at) || null;
            subscription.metadata = {nxbarber_cancel_at:fields['metadata[nxbarber_cancel_at]']};
          }
        }
        return Response.json(subscription);
      }
    });
    const cleaned = [];
    const photos = {delete:async id => { cleaned.push(id); }};
    const username = 'admin-teste';
    const password = randomBytes(24).toString('hex');
    const bytes = randomBytes(20);
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    const bits = [...bytes].map(value => value.toString(2).padStart(8, '0')).join('');
    const totpSecret = bits.match(/.{5}/g).map(group => alphabet[parseInt(group, 2)]).join('');
    const messages = [];
    const config = {publicUrl:origin,mail:async message => messages.push(message),production:true, username, passwordHash:(await hashAdminPassword(password)) + '\n',
      totpSecret:totpSecret.toLowerCase().match(/.{4}/g).join(' '), billing, photos};
    const env = {db,billing,auth:{owner:request => request.headers.has('x-tenant') ? 'owner' : null},
      admin:createAdmin(db,config)};
    let adminCookie;
    const api = (path,body,{tenant = false,admin = false,requestOrigin = origin} = {}) =>
      handleApi(new Request(origin + '/api/' + path,{
        method:body === undefined ? 'GET' : 'POST',
        headers:{origin:requestOrigin,...(tenant ? {'x-tenant':'1'} : {}),...(admin && adminCookie ? {cookie:adminCookie} : {})},
        body:body === undefined ? undefined : JSON.stringify(body)
      }),env);
    const manage = (id,action,fields = {}) => api('admin/shops',{id,action,...fields},{admin:true});
    await db.prepare("INSERT INTO nxbarber.accounts (id,email,salt,password_hash) VALUES ('owner','original@example.test','salt','hash')").run();
    const signup = {name:'Barbearia teste',barber:'Titular',plan:'profissional',fullName:'Responsável Inicial',cpf:'000.000.001-91'};
    assert.equal((await api('shop',{...signup,cpf:'000.000.000-00'},{tenant:true})).status,400);
    const shop = await (await api('shop',signup,{tenant:true})).json();
    assert.ok(shop.id);
    assert.equal((await api('admin/shops',undefined,{tenant:true})).status,401);
    assert.equal((await api('admin/login',{username,password},{requestOrigin:'https://other.example'})).status,403);
    assert.equal((await api('admin/login',{token:password})).status,401);
    assert.equal((await api('admin/login',{username,password:password + 'x'})).status,401);
    assert.equal((await api('admin/verify',{code:'000000'})).status,401);
    async function beginLogin() {
      const first = await api('admin/login',{username,password});
      assert.equal(first.status,200);
      assert.equal((await first.json()).mfaRequired,true);
      adminCookie = first.headers.get('set-cookie').split(';')[0];
    }
    await beginLogin();
    assert.equal((await api('admin/shops',undefined,{admin:true})).status,401);
    assert.deepEqual(await (await api('admin/session',undefined,{admin:true})).json(),{authenticated:false,mfaRequired:true});
    for (let i=0;i<5;i++) {
      assert.equal((await api('admin/verify',{code:'invalid'},{admin:true})).status,i===4 ? 401 : 400);
    }
    await beginLogin();
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(Math.floor(Date.now()/30000)));
    const mac = createHmac('sha1',bytes).update(counter).digest();
    const code = String((mac.readUInt32BE(mac[19] & 15) & 0x7fffffff) % 1000000).padStart(6,'0');
    const login = await api('admin/verify',{code},{admin:true});
    assert.equal((await api('admin/verify',{code},{admin:true})).status,401);
    await beginLogin();
    assert.equal((await api('admin/verify',{code},{admin:true})).status,400);
    assert.equal(login.status,200);
    const header = login.headers.get('set-cookie');
    assert.match(header,/^__Host-nxbarber_admin=/);
    assert.match(header,/HttpOnly; SameSite=Strict/);
    assert.match(header,/Secure/);
    adminCookie = header.split(';')[0];
    assert.equal((await api('dashboard',undefined,{admin:true})).status,401);
    assert.equal((await api('admin/shops?id=' + shop.id,undefined,{admin:true})).status,200);
    assert.equal((await api('admin/profile?shop=' + shop.id,undefined,{tenant:true})).status,401);
    const detailsBefore = await (await api('admin/profile?shop=' + shop.id,undefined,{admin:true})).json();
    assert.deepEqual(detailsBefore.responsible,{fullName:'Responsável Inicial',cpf:'00000000191'});
    assert.equal(detailsBefore.trialEndsAt - detailsBefore.created,14 * 86400000);
    assert.equal((await api('settings',{...detailsBefore,fullName:'Responsável Atualizado',cpf:'000.000.002-72'},{tenant:true})).status,200);
    assert.equal((await manage(shop.id,'profile',{...detailsBefore,fullName:'Responsável Editado',cpf:'00000000191',
      email:'alterado@example.test',barber:'Titular Alterado',trialEndsAt:0})).status,200);
    assert.equal((await db.prepare("SELECT email FROM nxbarber.accounts WHERE id='owner'").get()).email,'original@example.test');
    assert.deepEqual(messages.map(m=>m.purpose),['email-notice','email-change']);
    const token = new URL(messages[1].link).hash.slice(1);
    assert.equal((await confirmEmailChange(db,token)).status,200);
    await assert.rejects(confirmEmailChange(db,token));
    const profile = await (await api('admin/profile?shop=' + shop.id,undefined,{admin:true})).json();
    assert.equal(profile.email,'alterado@example.test');
    assert.equal(profile.barber,'Titular Alterado');
    assert.equal(profile.trialEndsAt,detailsBefore.trialEndsAt);
    assert.deepEqual(profile.responsible,{fullName:'Responsável Editado',cpf:'00000000191'});
    const publicShop = await (await api('public/' + shop.slug)).json();
    assert.equal(publicShop.responsible,undefined);
    assert.ok(!JSON.stringify(publicShop).includes('00000000191'));

    assert.equal((await manage(shop.id,'access',{state:'paused',reason:'Manutenção'})).status,200);
    const paused = await (await api('dashboard',undefined,{tenant:true})).json();
    assert.deepEqual(paused.restriction,{state:'paused',reason:'Manutenção'});
    assert.equal(paused.billing.allowed,false);
    assert.equal((await api('team/save',{name:'Outro',commission:0},{tenant:true})).status,403);
    assert.equal((await (await api('public/' + shop.slug)).json()).bookingAvailable,false);
    assert.equal((await manage(shop.id,'access',{state:'suspended',reason:'Revisão'})).status,200);
    assert.equal((await api('public/' + shop.slug + '/book',{})).status,403);
    assert.equal((await manage(shop.id,'access',{state:'active'})).status,200);
    assert.equal((await (await api('public/' + shop.slug)).json()).bookingAvailable,true);

    assert.equal((await api('team/save',{name:'Outro',commission:0},{tenant:true})).status,200);
    await db.prepare("INSERT INTO nxbarber.stripe_billing (shop,customer,subscription,status) VALUES (?,'cus_test','sub_test','active')").run(shop.id);
    const details = await (await api('admin/billing?shop=' + shop.id,undefined,{admin:true})).json();
    assert.equal(details.subscription.status,'active');
    assert.equal(details.invoices[0].amount,6990);
    assert.equal((await manage(shop.id,'plan',{plan:'starter'})).status,200);
    assert.equal(fieldsSent[0].proration_behavior,'none');
    const starter = await (await api('dashboard',undefined,{tenant:true})).json();
    assert.equal(starter.shop.plan,'starter');
    assert.deepEqual(starter.team.map(person => person.active),[1,0]);
    for (const [action,expected] of [
      ['pause_collection',{'pause_collection[behavior]':'void'}],['resume_collection',{pause_collection:''}],
      ['schedule_cancel',{cancel_at_period_end:'true'}],['undo_cancel',{cancel_at_period_end:'false'}]
    ]) {
      assert.equal((await manage(shop.id,action)).status,200);
      assert.deepEqual(fieldsSent.at(-1),{...expected,'expand[0]':'latest_invoice'});
    }
    assert.equal((await manage(shop.id,'adjust_renewal',{reason:'cancel',date:dateIn(6)})).status,200);
    assert.equal(fieldsSent.at(-1).proration_behavior,'none');
    assert.equal((await manage(shop.id,'undo_cancel')).status,200);
    assert.equal(subscription.cancel_at,null);
    assert.equal((await manage(shop.id,'adjust_renewal',{reason:'discount',date:dateIn(12),percent:'0'})).status,400);
    assert.equal((await manage(shop.id,'adjust_renewal',{reason:'discount',date:dateIn(12),percent:'20'})).status,200);
    assert.equal((await manage(shop.id,'adjust_renewal',{reason:'discount',date:dateIn(13),percent:'20'})).status,409);
    const event = JSON.stringify({type:'invoice.created',livemode:false,data:{object:renewal}});
    const signature = createHmac('sha256','whsec_fixture').update(seconds + '.' + event).digest('hex');
    const webhook = () => handleApi(new Request(origin + '/api/stripe/webhook',{
      method:'POST',body:event,headers:{'stripe-signature':`t=${seconds},v1=${signature}`}
    }),env);
    assert.equal((await webhook()).status,200);
    assert.equal(fieldsSent.at(-1)['discounts[0][discount]'],'di_existing');
    assert.equal(fieldsSent.at(-1)['discounts[1][coupon]'],'coupon_fixture');
    assert.equal(fieldsSent.at(-1).automatically_finalizes_at,String(Date.parse(dateIn(12) + 'T15:00:00Z') / 1000));
    const mutations = fieldsSent.length;
    assert.equal((await webhook()).status,200);
    assert.equal(fieldsSent.length,mutations);
    assert.equal((await manage(shop.id,'delete',{confirmation:'errado'})).status,400);
    assert.equal((await manage(shop.id,'delete',{confirmation:shop.slug})).status,409);
    subscription.status = 'canceled';
    await db.prepare("INSERT INTO nxbarber.photos (id,shop,title,mime,created) VALUES ('photo',?,'Corte','image/png',0)").run(shop.id);
    const storage = db.prepare('INSERT INTO nxbarber.gallery_storage (id,shop,bytes,pending_since) VALUES (?,?,?,?)');
    await storage.run('photo',shop.id,70,null);
    await storage.run('pending-photo',shop.id,70,Date.now());
    assert.equal((await manage(shop.id,'delete',{confirmation:shop.slug})).status,200);
    assert.deepEqual(cleaned.sort(),['pending-photo','photo']);
    assert.equal((await db.prepare('SELECT count(*) AS total FROM nxbarber.gallery_storage WHERE shop=?').get(shop.id)).total,0);
    assert.equal((await api('public/' + shop.slug)).status,404);
    assert.deepEqual(await (await api('dashboard',undefined,{tenant:true})).json(),{shop:null});
    const { records } = await (await api('admin/audit',undefined,{admin:true})).json();
    assert.equal(records[0].action,'delete');
    assert.equal(records[0].shop,shop.id);

    const another = await (await api('shop',{...signup,slug:'segunda-loja'},{tenant:true})).json();
    await db.prepare("INSERT INTO nxbarber.sessions VALUES ('session-test','owner',?)").run(Date.now()+60000);
    assert.equal((await manage(another.id,'close_account',{confirmation:another.slug})).status,200);
    assert.equal(await db.prepare("SELECT id FROM nxbarber.accounts WHERE id='owner'").get(),undefined);
    assert.equal(await db.prepare("SELECT account FROM nxbarber.sessions WHERE account='owner'").get(),undefined);
    await db.prepare('UPDATE nxbarber.admin_sessions SET expires=expires-?').run(6*60000);
    assert.equal((await api('admin/shops',undefined,{admin:true})).status,200);
    assert.equal((await manage(shop.id,'delete',{confirmation:shop.slug})).status,401);

    const original = env.admin;
    env.admin = createAdmin(db,{...config,username:'outro-admin'});
    assert.equal((await api('admin/shops',undefined,{admin:true})).status,401);
    env.admin = original;
    assert.equal((await api('admin/logout',{}, {admin:true})).status,200);
    assert.equal((await api('admin/shops',undefined,{admin:true})).status,401);
  } finally {
    await db.close();
  }
});
