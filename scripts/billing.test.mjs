import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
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

for (const [plan, cycles] of Object.entries(prices)) {
  for (const [cycle, price] of Object.entries(cycles)) {
    test(`${plan} ${cycle}: prazo de 14 dias, e-mail e eventos de cobrança`, async () => {
      const db = new DatabaseSync(':memory:');
      try {
        for (const name of ['0000_nxbarber', '0001_accounts', '0002_billing']) {
          db.exec(readFileSync(new URL('../drizzle/' + name + '.sql', import.meta.url), 'utf8'));
        }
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
        const env = { db, billing, auth:createAuth(db, { production:false, localOwner:false }) };
        let cookie;
        const call = (path, body) => handleApi(new Request(origin + '/api/' + path, {
          method:body === undefined ? 'GET' : 'POST', headers:{ origin, ...(cookie ? { cookie } : {}) },
          body:body === undefined ? undefined : JSON.stringify(body)
        }), env);
        const signup = await call('auth/register', { email:'Barbeiro@Example.test', password:'senha-local-ficticia' });
        assert.equal(signup.status, 201);
        cookie = signup.headers.get('set-cookie').split(';')[0];
        assert.equal((await call('shop', { plan, cycle, name:'Barbearia teste', slug:'barbearia-teste', barber:'Barbeiro' })).status, 201);
        const initial = await (await call('dashboard')).json();
        assert.equal(initial.shop.plan, plan);
        assert.equal(initial.shop.cycle, cycle);
        assert.equal(initial.billing.email, email);
        assert.equal(initial.billing.remaining, 14);
        assert.equal(initial.billing.trialEndsAt - initial.shop.created, 14 * day);
        assert.equal(billing.access(initial.shop, initial.billing.trialEndsAt - 1).allowed, true);
        assert.equal(billing.access(initial.shop, initial.billing.trialEndsAt).allowed, false);
        assert.equal((await call('billing/checkout', {})).status, 409);
        assert.equal((await (await call('public/barbearia-teste')).json()).bookingAvailable, true);

        db.prepare('UPDATE shops SET created=?').run(Date.now() - 14 * day);
        const expired = await (await call('dashboard')).json();
        assert.equal(expired.billing.allowed, false);
        assert.equal(expired.bookings, undefined);
        assert.equal((await call('public/barbearia-teste/book', {})).status, 403);
        const checkouts = await Promise.all([call('billing/checkout', {}), call('billing/checkout', {})]);
        for (const result of checkouts) assert.equal((await result.json()).url, checkoutUrl);
        assert.equal(checkoutCalls, 1);

        async function notify(type, valid = true) {
          const body = JSON.stringify({ type, livemode:false, data:{ object:{
            customer:'cus_fixture', id:'sub_fixture', parent:{ subscription_details:{ subscription:'sub_fixture' } }
          } } });
          const timestamp = Math.floor(Date.now() / 1000);
          const hash = createHmac('sha256', secret).update(timestamp + '.' + body).digest('hex');
          return handleApi(new Request(origin + '/api/stripe/webhook', {
            method:'POST', body, headers:{ 'stripe-signature':`t=${timestamp},v1=${valid ? hash : '0'.repeat(64)}` }
          }), env);
        }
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
        db.close();
      }
    });
  }
}
