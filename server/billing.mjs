import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { ApiError, send } from './responses.mjs';

const day = 86_400_000;
const livePrices = {
  starter: { monthly:'price_1UekShD2dkHN8n8ZTQQopQWu', annual:'price_1Uf19kD2dkHN8n8ZYrv4ridi' },
  profissional: { monthly:'price_1UekShD2dkHN8n8ZVPU5Puts', annual:'price_1Uf19rD2dkHN8n8ZAaKYOk1I' },
  business: { monthly:'price_1UekShD2dkHN8n8Z57Rf7mtI', annual:'price_1Uf19yD2dkHN8n8ZyfaC3dPt' }
};
const terminal = new Set(['canceled', 'incomplete_expired']);
const subscriptionEvents = new Set([
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'customer.subscription.paused', 'customer.subscription.resumed', 'invoice.paid', 'invoice.payment_failed',
  'checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'
]);

export function trialEndsAt(shop) {
  return shop.created + 14 * day;
}

export function createBilling(db, { localOwner, key, webhookSecret, prices, request = fetch }) {
  const live = /^(sk|rk)_live_/.test(key ?? '');
  const catalog = prices ?? (live ? livePrices : {});
  const configured = Boolean(/^(sk|rk)_(live|test)_/.test(key ?? '') && webhookSecret?.startsWith('whsec_'));
  const queues = new Map();
  const read = db.prepare('SELECT * FROM stripe_billing WHERE shop=?');
  const account = db.prepare('SELECT email FROM accounts WHERE id=?');

  function access(shop, now = Date.now()) {
    const status = read.get(shop.id)?.status;
    const ends = trialEndsAt(shop);
    const remaining = Math.max(0, Math.ceil((ends - now) / day));
    return { status, trialEndsAt:ends, remaining, allowed:localOwner || status === 'active' || remaining > 0 };
  }

  function summary(shop) {
    const entry = read.get(shop.id);
    return {
      ...access(shop),
      email:account.get(shop.owner)?.email,
      configured:Boolean(configured && catalog[shop.plan]?.[shop.cycle] && !localOwner),
      manage:Boolean(entry?.subscription && !terminal.has(entry.status))
    };
  }

  async function stripe(path, fields, idempotencyKey) {
    const headers = {
      Authorization:'Bearer ' + key,
      'Stripe-Version':'2026-11-18.endive'
    };
    if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;
    let response;
    try {
      response = await request('https://api.stripe.com/v1/' + path, {
        method:fields ? 'POST' : 'GET', headers, signal:AbortSignal.timeout(12_000),
        body:fields ? new URLSearchParams(fields) : undefined
      });
    } catch {
      throw new ApiError('Não foi possível conectar à Stripe. Tente novamente.', 502);
    }
    if (!response.ok) {
      console.error('Stripe API', response.status, response.headers.get('request-id'));
      throw new ApiError('A Stripe não pôde concluir a operação. Tente novamente.', 502);
    }
    return response.json();
  }

  async function serial(shopId, operation) {
    const pending = (queues.get(shopId) ?? Promise.resolve()).then(operation);
    queues.set(shopId, pending);
    try {
      return await pending;
    } finally {
      if (queues.get(shopId) === pending) queues.delete(shopId);
    }
  }

  const subscriptionPath = id => 'subscriptions/' + encodeURIComponent(id);

  async function syncSubscription(entry, id) {
    if (!id) return;
    // A previous subscription can still deliver events after a new Checkout starts.
    if (entry.subscription && entry.subscription !== id && !terminal.has(entry.status)) return;
    const sub = await stripe(subscriptionPath(id) + '?expand%5B%5D=latest_invoice');
    if (sub.customer !== entry.customer || sub.livemode !== live) return;
    const item = sub.items?.data;
    if (item?.length !== 1) return;
    const price = item[0].price?.id;
    const plan = Object.keys(catalog).find(name => Object.values(catalog[name]).includes(price));
    if (!plan) return;
    if (entry.subscription && entry.subscription !== id && terminal.has(sub.status)) return;
    const cycle = catalog[plan].annual === price ? 'annual' : 'monthly';
    const invoice = sub.latest_invoice;
    const pendingFirstPayment = invoice?.billing_reason === 'subscription_create' && invoice.status !== 'paid';
    const status = sub.status === 'active' && pendingFirstPayment ? 'incomplete' : sub.status;
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE stripe_billing SET subscription=?, status=? WHERE shop=?').run(id, status, entry.shop);
      if (status === 'active') {
        db.prepare('UPDATE shops SET plan=?, cycle=? WHERE id=?').run(plan, cycle, entry.shop);
        if (plan === 'starter') {
          db.prepare(`UPDATE team SET active = (team.id = titular.barber)
            FROM shop_primary_barbers AS titular
            WHERE team.shop = ? AND titular.shop = team.shop
              AND team.active <> (team.id = titular.barber)`).run(entry.shop);
        }
      }
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  async function checkout(shop, origin) {
    if (access(shop).remaining) throw new ApiError('A assinatura fica disponível ao fim do teste gratuito.', 409);
    const price = catalog[shop.plan]?.[shop.cycle];
    const email = account.get(shop.owner)?.email;
    if (!price || !email) throw new ApiError('A cobrança deste plano está indisponível.', 503);
    db.prepare('INSERT OR IGNORE INTO stripe_billing (shop) VALUES (?)').run(shop.id);
    let entry = read.get(shop.id);
    if (!entry.customer) {
      const customer = await stripe('customers', { email, name:shop.name }, 'nxbarber-customer-' + shop.id);
      db.prepare('UPDATE stripe_billing SET customer=? WHERE shop=?').run(customer.id, shop.id);
      entry = read.get(shop.id);
    }
    if (entry.subscription && !terminal.has(entry.status)) {
      await syncSubscription(entry, entry.subscription);
      entry = read.get(shop.id);
      if (!terminal.has(entry.status)) throw new ApiError('Gerencie sua assinatura existente pelo portal.', 409);
    }
    if (entry.checkout) {
      const previous = await stripe('checkout/sessions/' + encodeURIComponent(entry.checkout));
      if (previous.status === 'open') return previous.url;
      if (previous.status === 'complete') {
        await syncSubscription(entry, previous.subscription);
        if (!terminal.has(read.get(shop.id).status)) {
          throw new ApiError('Já existe uma assinatura para esta barbearia. Atualize o painel.', 409);
        }
      }
    }
    if (entry.checkout || !entry.checkout_key || Date.now() - entry.checkout_started >= day) {
      db.prepare('UPDATE stripe_billing SET checkout=NULL, checkout_key=?, checkout_started=? WHERE shop=?')
        .run(randomUUID(), Date.now(), shop.id);
      entry = read.get(shop.id);
    }
    const session = await stripe('checkout/sessions', {
      mode:'subscription',
      customer:entry.customer,
      locale:'pt-BR',
      integration_identifier:'nxbarber-assinaturas-nsxbqkft',
      'line_items[0][price]':price,
      'line_items[0][quantity]':'1',
      success_url:origin + '/painel?aba=configuracoes&assinatura=confirmar',
      cancel_url:origin + '/painel?aba=configuracoes'
    }, entry.checkout_key);
    db.prepare('UPDATE stripe_billing SET checkout=? WHERE shop=?').run(session.id, shop.id);
    return session.url;
  }

  async function portal(shop, origin) {
    const entry = read.get(shop.id);
    if (!entry?.customer) throw new ApiError('Ainda não existe uma assinatura para esta barbearia.', 409);
    const session = await stripe('billing_portal/sessions', {
      customer:entry.customer, return_url:origin + '/painel?aba=configuracoes', locale:'pt-BR'
    });
    return session.url;
  }

  return {
    access, summary,

    async start(shop, action, origin) {
      if (!configured || localOwner) throw new ApiError('A cobrança está indisponível neste ambiente.', 503);
      if (action === 'checkout') return send({ url:await serial(shop.id, () => checkout(shop, origin)) });
      if (action === 'portal') return send({ url:await portal(shop, origin) });
      throw new ApiError('Rota não encontrada.', 404);
    },

    async webhook(request) {
      if (!configured) throw new ApiError('A cobrança está indisponível neste ambiente.', 503);
      const raw = Buffer.from(await request.arrayBuffer());
      const signature = (request.headers.get('stripe-signature') ?? '').split(',').map(value => value.trim());
      const timestamp = signature.find(value => /^t=\d+$/.test(value))?.slice(2);
      const expected = createHmac('sha256', webhookSecret).update(timestamp + '.').update(raw).digest();
      const valid = timestamp && Math.abs(Date.now() / 1000 - Number(timestamp)) <= 300 && signature.some(value =>
        /^v1=[a-f\d]{64}$/.test(value) && timingSafeEqual(expected, Buffer.from(value.slice(3), 'hex'))
      );
      if (!valid) throw new ApiError('Assinatura do webhook inválida.', 400);
      const event = JSON.parse(raw);
      if (event.livemode !== live || !subscriptionEvents.has(event.type)) return send({ ok:true });
      const object = event.data.object;
      const entry = db.prepare('SELECT shop FROM stripe_billing WHERE customer=?').get(object.customer ?? '');
      if (!entry) return send({ ok:true });
      const id = event.type.startsWith('customer.subscription.')
        ? object.id
        : object.parent?.subscription_details?.subscription ?? object.subscription;
      await serial(entry.shop, () => syncSubscription(read.get(entry.shop), id));
      return send({ ok:true });
    }
  };
}
