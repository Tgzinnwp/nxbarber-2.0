import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';
import { createAdmin } from '../server/admin.mjs';
import { handleApi } from '../server/api.mjs';
import { createBilling } from '../server/billing.mjs';

const origin = 'https://nxbarber.example';
const token = 'ab'.repeat(32);
const tokenHash = createHash('sha256').update(token).digest('hex');

test('administração isola a sessão, controla acesso e cobrança e exige confirmação para excluir', async () => {
  const db = new DatabaseSync(':memory:');
  try {
    db.exec('PRAGMA foreign_keys = ON');
    for (const schema of ['0000_nxbarber','0001_accounts','0002_billing','0003_shop_primary_barbers','0004_platform_admin']) {
      db.exec(readFileSync(new URL('../drizzle/' + schema + '.sql', import.meta.url),'utf8'));
    }
    const subscription = {
      id:'sub_test', customer:'cus_test', livemode:false, status:'active',
      items:{data:[{id:'si_test',price:{id:'price_pro'},quantity:1}]}
    };
    const fieldsSent = [];
    const billing = createBilling(db,{
      key:'rk_test_fixture',webhookSecret:'whsec_fixture',
      prices:{profissional:{monthly:'price_pro'},starter:{monthly:'price_starter'}},
      request:async (resource, options) => {
        const url = new URL(resource);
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
        }
        return Response.json(subscription);
      }
    });
    const cleaned = [];
    const photos = {delete:async id => { cleaned.push(id); }};
    const config = {production:true,tokenHash,billing,photos};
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
    const shop = await (await api('shop',{name:'Barbearia teste',barber:'Titular',plan:'profissional'},{tenant:true})).json();
    assert.ok(shop.id);
    assert.equal((await api('admin/shops',undefined,{tenant:true})).status,401);
    assert.equal((await api('admin/login',{token},{requestOrigin:'https://other.example'})).status,403);
    assert.equal((await api('admin/login',{token:'ff'.repeat(32)})).status,401);
    const login = await api('admin/login',{token});
    assert.equal(login.status,200);
    const header = login.headers.get('set-cookie');
    assert.match(header,/^__Host-nxbarber_admin=/);
    assert.match(header,/HttpOnly; SameSite=Strict/);
    assert.match(header,/Secure/);
    adminCookie = header.split(';')[0];
    assert.equal((await api('dashboard',undefined,{admin:true})).status,401);
    assert.equal((await api('admin/shops?id=' + shop.id,undefined,{admin:true})).status,200);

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
    db.prepare("INSERT INTO stripe_billing (shop,customer,subscription,status) VALUES (?,'cus_test','sub_test','active')").run(shop.id);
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
    assert.equal((await manage(shop.id,'delete',{confirmation:'errado'})).status,400);
    assert.equal((await manage(shop.id,'delete',{confirmation:shop.slug})).status,409);
    subscription.status = 'canceled';
    db.prepare("INSERT INTO photos (id,shop,title,mime,created) VALUES ('photo',?,'Corte','image/png',0)").run(shop.id);
    assert.equal((await manage(shop.id,'delete',{confirmation:shop.slug})).status,200);
    assert.deepEqual(cleaned,['photo']);
    assert.equal((await api('public/' + shop.slug)).status,404);
    assert.deepEqual(await (await api('dashboard',undefined,{tenant:true})).json(),{shop:null});
    const { records } = await (await api('admin/audit',undefined,{admin:true})).json();
    assert.equal(records[0].action,'delete');
    assert.equal(records[0].shop,shop.id);

    const original = env.admin;
    env.admin = createAdmin(db,{...config,tokenHash:'ef'.repeat(32)});
    assert.equal((await api('admin/shops',undefined,{admin:true})).status,401);
    env.admin = original;
    assert.equal((await api('admin/logout',{}, {admin:true})).status,200);
    assert.equal((await api('admin/shops',undefined,{admin:true})).status,401);
  } finally {
    db.close();
  }
});
