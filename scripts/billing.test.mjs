import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { testDatabase } from './test-database.mjs';
import { test } from 'node:test';
import { handleApi } from '../server/api.mjs';
import { createAuth } from '../server/auth.mjs';
import { createBilling } from '../server/billing.mjs';

const origin = 'http://localhost:3000';
const secret = 'whsec_local_fixture';
const day = 86_400_000;
const prices = Object.fromEntries(['starter', 'profissional', 'business'].map(plan => [
  plan, { monthly:'price_' + plan + '_monthly', annual:'price_' + plan + '_annual' }
]));

function stripeEvent(type, valid = true) {
  const body = JSON.stringify({ type, livemode:false, data:{ object:{
    customer:'cus_fixture', id:'sub_fixture', parent:{ subscription_details:{ subscription:'sub_fixture' } }
  } } });
  const timestamp = Math.floor(Date.now() / 1000);
  const hash = createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
  return new Request(origin + '/api/stripe/webhook', {
    method:'POST', body, headers:{ 'stripe-signature':`t=${timestamp},v1=${valid ? hash : '0'.repeat(64)}` }
  });
}

test('o portal usa o perfil NxBarber em produção e respeita a configuração do ambiente de teste', async t => {
  const db = await testDatabase();
  t.after(() => db.close());
  await db.exec(`
    INSERT INTO nxbarber.shops (id,owner,name,slug,plan,cycle,created)
      VALUES ('portal','titular','Teste','teste','starter','monthly',0);
    INSERT INTO nxbarber.stripe_billing (shop,customer) VALUES ('portal','cus_fixture');
  `);
  const cases = [
    ['live', undefined, 'bpc_1Uk48yD2dkHN8n8Z18Bt9MES'],
    ['test', undefined, null],
    ['test', 'bpc_sandbox_fixture', 'bpc_sandbox_fixture']
  ];
  for (const [mode, portalConfiguration, expected] of cases) {
    const billing = createBilling(db, {
      key:`rk_${mode}_fixture`, webhookSecret:secret, portalConfiguration,
      request:async (url, { body }) => {
        assert.equal(url, 'https://api.stripe.com/v1/billing_portal/sessions');
        assert.equal(body.get('configuration'), expected);
        assert.equal(body.get('customer'), 'cus_fixture');
        assert.equal(body.get('return_url'), origin + '/painel?aba=configuracoes');
        return Response.json({url:'https://billing.stripe.com/fixture'});
      }
    });
    assert.deepEqual(await (await billing.start({id:'portal'}, 'portal', origin)).json(), {url:'https://billing.stripe.com/fixture'});
  }
});

for (const [plan, cycles] of Object.entries(prices)) {
  for (const [cycle, price] of Object.entries(cycles)) {
    test(`${plan} ${cycle}: prazo de 14 dias, e-mail e eventos de cobrança`, async () => {
      const db = await testDatabase();
      try {
        const email = 'barbeiro@example.test';
        const checkoutUrl = 'https://checkout.stripe.com/example';
        let stripeStatus = 'active';
        let invoicePaid = true;
        let checkoutCalls = 0;
        const billing = createBilling(db, {
          key:'rk_test_fixture', webhookSecret:secret, prices,
          request:async (href, options) => {
            const path = new URL(href).pathname;
            if (path === '/v1/customers') {
              assert.equal(options.body.get('email'), email);
              return Response.json({ id:'cus_fixture' });
            }
            if (path === '/v1/checkout/sessions') {
              checkoutCalls++;
              assert.equal(options.body.get('mode'), 'subscription');
              assert.equal(options.body.get('customer'), 'cus_fixture');
              assert.equal(options.body.get('line_items[0][price]'), price);
              assert.equal(options.body.get('subscription_data[trial_period_days]'), null);
              return Response.json({ id:'cs_fixture', url:checkoutUrl });
            }
            if (path === '/v1/checkout/sessions/cs_fixture') return Response.json({ status:'open', url:checkoutUrl });
            if (path === '/v1/subscriptions/sub_fixture') {
              return Response.json({
                customer:'cus_fixture', livemode:false, status:stripeStatus,
                items:{ data:[{ price:{ id:price } }] },
                latest_invoice:{ billing_reason:'subscription_create', status:invoicePaid ? 'paid' : 'open' }
              });
            }
            assert.fail('Unexpected Stripe API route: ' + path);
          }
        });
        let verificationLink;
        const auth = createAuth(db, { production:false, localOwner:false, publicUrl:origin,
          mail:async ({ link }) => { verificationLink = link; } });
        const env = { db, billing, auth };
        let cookie;
        const call = (path, body) => handleApi(new Request(origin + '/api/' + path, {
          method:body === undefined ? 'GET' : 'POST', headers:{ origin, ...(cookie ? { cookie } : {}) },
          body:body === undefined ? undefined : JSON.stringify(body)
        }), env);
        const signup = await call('auth/register', { email:'Barbeiro@Example.test', plan, cycle });
        assert.equal(signup.status, 202);
        assert.equal(signup.headers.get('set-cookie'), null);
        await auth.deliverVerificationEmails();
        const confirmation = await call('auth/confirm-email', { token:new URL(verificationLink).hash.slice(1), password:'senha-local-ficticia' });
        assert.equal(confirmation.status, 201);
        cookie = confirmation.headers.get('set-cookie').split(';')[0];
        assert.equal((await call('shop', {
          plan, cycle, name:'Barbearia teste', slug:'barbearia-teste', barber:'Barbeiro',
          fullName:'Responsável Fictício', cpf:'000.000.001-91'
        })).status, 201);
        const initial = await (await call('dashboard')).json();
        assert.equal(initial.shop.plan, plan);
        assert.equal(initial.shop.cycle, cycle);
        assert.equal(initial.billing.email, email);
        assert.equal(initial.billing.remaining, 14);
        assert.equal(initial.billing.trialEndsAt - initial.shop.created, 14 * day);
        assert.equal((await billing.access(initial.shop, initial.billing.trialEndsAt - 1)).allowed, true);
        assert.equal((await billing.access(initial.shop, initial.billing.trialEndsAt)).allowed, false);
        assert.equal((await call('billing/checkout', {})).status, 409);
        assert.equal((await (await call('public/barbearia-teste')).json()).bookingAvailable, true);

        await db.prepare('UPDATE nxbarber.shops SET created=?').run(Date.now() - 14 * day);
        const expired = await (await call('dashboard')).json();
        assert.equal(expired.billing.allowed, false);
        assert.equal(expired.bookings, undefined);
        assert.equal((await call('public/barbearia-teste/book', {})).status, 403);
        const checkouts = await Promise.all([call('billing/checkout', {}), call('billing/checkout', {})]);
        for (const result of checkouts) assert.equal((await result.json()).url, checkoutUrl);
        assert.equal(checkoutCalls, 1);

        const notify = (type, valid) => handleApi(stripeEvent(type, valid), env);
        const access = async () => (await (await call('dashboard')).json()).billing.allowed;
        assert.equal((await notify('invoice.paid', false)).status, 400);
        assert.equal(await access(), false);
        invoicePaid = false;
        assert.equal((await notify('customer.subscription.created')).status, 200);
        assert.equal(await access(), false);
        invoicePaid = true;
        assert.equal((await notify('invoice.paid')).status, 200);
        assert.equal(await access(), true);
        stripeStatus = 'past_due';
        assert.equal((await notify('invoice.payment_failed')).status, 200);
        assert.equal(await access(), false);
        stripeStatus = 'active';
        assert.equal((await notify('invoice.paid')).status, 200);
        assert.equal(await access(), true);
        stripeStatus = 'canceled';
        assert.equal((await notify('customer.subscription.deleted')).status, 200);
        assert.equal(await access(), false);
      } finally {
        await db.close();
      }
    });
  }
}

test('downgrade para Starter mantém o titular e preserva equipe e agendamentos', async () => {
  const db = await testDatabase();
  const bookingDay = new Intl.DateTimeFormat('sv-SE', { timeZone:'America/Sao_Paulo' }).format(Date.now() + day);
  try {
    await db.exec(`
      INSERT INTO nxbarber.shops (id,owner,name,slug,plan,cycle,created) VALUES
        ('shop','owner','Barbearia teste','barbearia-teste','profissional','monthly',0),
        ('other','other-owner','Outra barbearia','outra-barbearia','profissional','monthly',0);
      INSERT INTO nxbarber.team (id,shop,name,title,active) VALUES
        ('titular','shop','Zeca','Proprietário',0),
        ('colega','shop','Ana','Barbeiro principal',1),
        ('outro','other','Outro barbeiro','Barbeiro principal',1);
      INSERT INTO nxbarber.services (id,shop,name,duration,price) VALUES ('corte','shop','Corte',30,4500);
      INSERT INTO nxbarber.stripe_billing (shop,customer,subscription,status) VALUES ('shop','cus_fixture','sub_fixture','active');
    `);
    await db.prepare(`INSERT INTO nxbarber.bookings (id,shop,barber,service,name,day,start,"end",price,commission) VALUES
      ('reserva','shop','colega','corte','Cliente',?,540,570,4500,0)`).run(bookingDay);
    await db.exec("INSERT INTO nxbarber.shop_primary_barbers (shop,barber) VALUES ('shop','titular'), ('other','outro')");
    assert.equal((await db.prepare("SELECT barber FROM nxbarber.shop_primary_barbers WHERE shop='shop'").get()).barber, 'titular');
    assert.equal((await db.prepare("SELECT active FROM nxbarber.team WHERE id='colega'").get()).active, 1);

    let plan = 'starter';
    const billing = createBilling(db, {
      key:'rk_test_fixture', webhookSecret:secret, prices,
      request:async () => Response.json({
        customer:'cus_fixture', livemode:false, status:'active',
        items:{ data:[{ price:{ id:prices[plan].monthly } }] }
      })
    });
    const env = { db, billing, auth:{ owner:() => 'owner' } };
    const call = (path, body) => handleApi(new Request(origin + '/api/' + path, {
      method:body === undefined ? 'GET' : 'POST', headers:{ origin },
      body:body === undefined ? undefined : JSON.stringify(body)
    }), env);
    for (let delivery = 0; delivery < 2; delivery++) {
      assert.equal((await handleApi(stripeEvent('customer.subscription.updated'), env)).status, 200);
      const dashboard = await (await call('dashboard?tab=agenda&day=' + bookingDay)).json();
      assert.equal(dashboard.shop.plan, 'starter');
      assert.deepEqual(dashboard.team.map(({ id, active }) => [id, active]), [['titular',1],['colega',0]]);
      assert.equal(dashboard.bookings[0].barber, 'colega');
      assert.equal(dashboard.bookings[0].status, 'scheduled');
      const publicShop = await (await call('public/barbearia-teste')).json();
      assert.deepEqual(publicShop.team.map(({ id }) => id), ['titular']);
      assert.equal((await call(`public/barbearia-teste/slots?barber=colega&service=corte&day=${bookingDay}`)).status, 400);
    }
    assert.equal((await call('team/reactivate', { id:'colega' })).status, 403);
    assert.equal((await db.prepare("SELECT active FROM nxbarber.team WHERE id='outro'").get()).active, 1);
    plan = 'profissional';
    assert.equal((await handleApi(stripeEvent('customer.subscription.updated'), env)).status, 200);
    assert.equal((await db.prepare("SELECT active FROM nxbarber.team WHERE id='colega'").get()).active, 0);
    assert.equal((await call('team/reactivate', { id:'outro' })).status, 404);
    assert.equal((await call('team/reactivate', { id:'colega' })).status, 200);
    const restored = await (await call('dashboard?tab=agenda&day=' + bookingDay)).json();
    assert.equal(restored.bookings[0].id, 'reserva');
    assert.equal(restored.bookings[0].barber, 'colega');
    assert.equal(restored.bookings[0].status, 'scheduled');
    const publicShop = await (await call('public/barbearia-teste')).json();
    assert.deepEqual(publicShop.team.map(({ id }) => id).sort(), ['colega','titular']);
    const { slots } = await (await call(`public/barbearia-teste/slots?barber=colega&service=corte&day=${bookingDay}`)).json();
    assert.ok(slots.includes(570));
    assert.ok(!slots.includes(540));

    for (const name of ['Beto','Duda']) {
      assert.equal((await call('team/save', { name, commission:30 })).status, 200);
    }
    await db.exec(`INSERT INTO nxbarber.team (id,shop,name,active) VALUES ('rui','shop','Rui',0), ('lia','shop','Lia',0)`);
    const attempts = await Promise.all(['rui','lia'].map(id => call('team/reactivate', { id })));
    assert.deepEqual(attempts.map(response => response.status).sort(), [200,409]);
    const fullTeam = await (await call('dashboard?tab=agenda&day=' + bookingDay)).json();
    assert.equal(fullTeam.team.filter(barber => barber.active).length, 5);
    assert.equal((await call('team/save', { name:'Excedente', commission:30 })).status, 409);
    assert.equal((await call('team/reactivate', { id:'colega' })).status, 200);
  } finally {
    await db.close();
  }
});

test('dois processos usam uma única chave para iniciar a assinatura',async t => {
  const db = await testDatabase();
  t.after(() => db.close());
  await db.exec(`
    INSERT INTO nxbarber.accounts VALUES ('owner','teste@example.test','salt','hash');
    INSERT INTO nxbarber.shops (id,owner,name,slug,plan,cycle,created) VALUES ('shop','owner','Teste','teste','starter','monthly',0);
    INSERT INTO nxbarber.stripe_billing(shop,customer) VALUES ('shop','cus_fixture');`);
  const keys = new Set();
  // Both workers see the same unreserved row before either attempts the atomic update.
  const bothRead = Promise.withResolvers();
  let readers = 0;
  const concurrentDb = {...db,prepare(sql) {
    const statement = db.prepare(sql);
    if (sql !== 'SELECT * FROM nxbarber.stripe_billing WHERE shop=?') return statement;
    return {...statement,async get(...args) {
      const row = await statement.get(...args);
      if (!row?.checkout_key && readers < 2) {
        if (++readers === 2) bothRead.resolve();
        await bothRead.promise;
      }
      return row;
    }};
  }};
  const options = {key:'rk_test_fixture',webhookSecret:secret,prices,request:async (resource,options) => {
    if (options.method === 'POST') keys.add(new Headers(options.headers).get('idempotency-key'));
    return Response.json({id:'checkout_fixture',url:'https://example.test/test',status:'open'});
  }};
  const start = () => createBilling(concurrentDb,options).start({id:'shop'},'checkout',origin);
  const attempts = await Promise.allSettled([start(),start()]);
  assert.equal(attempts.filter(item=>item.status==='fulfilled').length,1);
  assert.equal(attempts.find(item=>item.status==='rejected').reason.status,409);
  assert.equal((await start()).status,200);
  assert.equal(keys.size,1);
  assert.ok([...keys][0]);
});
