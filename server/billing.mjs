import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { ApiError, send } from './responses.mjs';

const day = 86_400_000;
const livePrices = {
  starter: { monthly:'price_1UekShD2dkHN8n8ZTQQopQWu', annual:'price_1Uf19kD2dkHN8n8ZYrv4ridi' },
  profissional: { monthly:'price_1UekShD2dkHN8n8ZVPU5Puts', annual:'price_1Uf19rD2dkHN8n8ZAaKYOk1I' },
  business: { monthly:'price_1UekShD2dkHN8n8Z57Rf7mtI', annual:'price_1Uf19yD2dkHN8n8ZyfaC3dPt' }
};
const livePortalConfiguration = 'bpc_1Uk48yD2dkHN8n8Z18Bt9MES';
const terminal = new Set(['canceled', 'incomplete_expired']);
const platformPlans = new Set(['starter', 'profissional', 'business']);
const subscriptionEvents = new Set([
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'customer.subscription.paused', 'customer.subscription.resumed', 'invoice.created', 'invoice.paid', 'invoice.payment_failed',
  'checkout.session.completed', 'checkout.session.async_payment_succeeded', 'checkout.session.async_payment_failed'
]);

export function trialEndsAt(shop) {
  return shop.created + 14 * day;
}

export function createBilling(db, { localOwner, key, webhookSecret, prices, portalConfiguration, renewalDiscounts = false, request = fetch }) {
  const live = /^(sk|rk)_live_/.test(key ?? '');
  const catalog = prices ?? (live ? livePrices : {});
  const portalConfig = portalConfiguration || (live ? livePortalConfiguration : undefined);
  const configured = Boolean(/^(sk|rk)_(live|test)_/.test(key ?? '') && webhookSecret?.startsWith('whsec_'));
  const queues = new Map();
  const read = db.prepare('SELECT * FROM nxbarber.stripe_billing WHERE shop=?');
  const account = db.prepare('SELECT email FROM nxbarber.accounts WHERE id=?');
  const findShop = db.prepare('SELECT id,plan,cycle FROM nxbarber.shops WHERE id=?');

  async function access(shop, now = Date.now()) {
    const status = (await read.get(shop.id))?.status;
    const ends = trialEndsAt(shop);
    const remaining = Math.max(0, Math.ceil((ends - now) / day));
    return { status, trialEndsAt:ends, remaining, allowed:localOwner || status === 'active' || remaining > 0 };
  }

  async function summary(shop) {
    const entry = await read.get(shop.id);
    return {
      ...await access(shop),
      email:(await account.get(shop.owner))?.email,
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

  async function applyShopPlan(shopId, plan, cycle) {
    await db.prepare('UPDATE nxbarber.shops SET plan=?, cycle=? WHERE id=?').run(plan, cycle, shopId);
    if (plan === 'starter') {
      await db.prepare(`UPDATE nxbarber.team SET active = CASE WHEN team.id = titular.barber THEN 1 ELSE 0 END
        FROM nxbarber.shop_primary_barbers AS titular
        WHERE team.shop = ? AND titular.shop = team.shop
          AND team.active <> CASE WHEN team.id = titular.barber THEN 1 ELSE 0 END`).run(shopId);
    }
  }

  function planForPrice(price) {
    const plan = Object.keys(catalog).find(name => Object.values(catalog[name]).includes(price));
    if (plan) return { plan, cycle:catalog[plan].annual === price ? 'annual' : 'monthly' };
  }

  async function syncSubscription(entry, id) {
    if (!entry || !id) return;
    // A previous subscription can still deliver events after a new Checkout starts.
    if (entry.subscription && entry.subscription !== id && !terminal.has(entry.status)) return;
    const sub = await stripe(subscriptionPath(id) + '?expand%5B%5D=latest_invoice');
    await recordSubscription(entry, id, sub);
  }

  async function recordSubscription(entry, id, sub) {
    if (sub.customer !== entry.customer || sub.livemode !== live) return;
    const item = sub.items?.data;
    if (item?.length !== 1) return;
    const selection = planForPrice(item[0].price?.id);
    if (!selection) return;
    if (entry.subscription && entry.subscription !== id && terminal.has(sub.status)) return;
    const invoice = sub.latest_invoice;
    const pendingFirstPayment = invoice?.billing_reason === 'subscription_create' && invoice.status !== 'paid';
    const status = sub.status === 'active' && pendingFirstPayment ? 'incomplete' : sub.status;
    await db.transaction(async () => {
      await db.prepare('UPDATE nxbarber.stripe_billing SET subscription=?, status=? WHERE shop=?').run(id, status, entry.shop);
      if (status === 'active') await applyShopPlan(entry.shop, selection.plan, selection.cycle);
    });
  }

  async function checkout(shopId, origin) {
    const shop = await db.prepare('SELECT * FROM nxbarber.shops WHERE id=?').get(shopId);
    if (!shop) throw new ApiError('Barbearia não encontrada.', 404);
    if ((await access(shop)).remaining) throw new ApiError('A assinatura fica disponível ao fim do teste gratuito.', 409);
    const price = catalog[shop.plan]?.[shop.cycle];
    const email = (await account.get(shop.owner))?.email;
    if (!price || !email) throw new ApiError('A cobrança deste plano está indisponível.', 503);
    await db.prepare('INSERT INTO nxbarber.stripe_billing (shop) VALUES (?) ON CONFLICT DO NOTHING').run(shop.id);
    let entry = await read.get(shop.id);
    if (!entry.customer) {
      const customer = await stripe('customers', { email, name:shop.name }, 'nxbarber-customer-' + shop.id);
      await db.prepare('UPDATE nxbarber.stripe_billing SET customer=? WHERE shop=?').run(customer.id, shop.id);
      entry = await read.get(shop.id);
    }
    if (entry.subscription && !terminal.has(entry.status)) {
      await syncSubscription(entry, entry.subscription);
      entry = await read.get(shop.id);
      if (!terminal.has(entry.status)) throw new ApiError('Gerencie sua assinatura existente pelo portal.', 409);
    }
    if (entry.checkout) {
      const previous = await stripe('checkout/sessions/' + encodeURIComponent(entry.checkout));
      if (previous.status === 'open') return previous.url;
      if (previous.status === 'complete') {
        await syncSubscription(entry, previous.subscription);
        if (!terminal.has((await read.get(shop.id)).status)) {
          throw new ApiError('Já existe uma assinatura para esta barbearia. Atualize o painel.', 409);
        }
      }
    }
    if (entry.checkout || !entry.checkout_key || Date.now() - entry.checkout_started >= day) {
      const reserved = await db.prepare(`UPDATE nxbarber.stripe_billing SET checkout=NULL, checkout_key=?, checkout_started=?
        WHERE shop=? AND checkout IS NOT DISTINCT FROM ? AND checkout_key IS NOT DISTINCT FROM ?`)
        .run(randomUUID(), Date.now(), shop.id, entry.checkout, entry.checkout_key);
      if (!reserved.changes) throw new ApiError('O checkout está sendo atualizado. Tente novamente.', 409);
      entry = await read.get(shop.id);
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
    const saved = await db.prepare('UPDATE nxbarber.stripe_billing SET checkout=? WHERE shop=? AND checkout_key=?')
      .run(session.id, shop.id, entry.checkout_key);
    if (!saved.changes) throw new ApiError('O checkout mudou. Atualize o painel.', 409);
    return session.url;
  }

  async function portal(shop, origin) {
    const entry = await read.get(shop.id);
    if (!entry?.customer) throw new ApiError('Ainda não existe uma assinatura para esta barbearia.', 409);
    const session = await stripe('billing_portal/sessions', {
      customer:entry.customer, return_url:origin + '/painel?aba=configuracoes', locale:'pt-BR',
      ...(portalConfig ? { configuration:portalConfig } : {})
    });
    return session.url;
  }

  function assertStripeConfigured() {
    if (!configured || localOwner) throw new ApiError('A cobrança está indisponível neste ambiente.', 503);
  }

  async function platformSubscription(entry) {
    if (!entry?.subscription) return null;
    const sub = await stripe(subscriptionPath(entry.subscription));
    if (sub.id !== entry.subscription || sub.customer !== entry.customer || sub.livemode !== live) {
      throw new ApiError('Não foi possível verificar o vínculo da assinatura.', 409);
    }
    return sub;
  }

  async function platformDetails(shopId) {
    const entry = await read.get(shopId);
    if (!entry?.customer) return { subscription:null, invoices:[] };
    assertStripeConfigured();
    const [sub, invoices] = await Promise.all([
      platformSubscription(entry),
      stripe('invoices?' + new URLSearchParams({customer:entry.customer,limit:'10'}))
    ]);
    return {
      subscription:sub ? {
        id:sub.id, status:sub.status, collectionPaused:Boolean(sub.pause_collection),
        cancelScheduled:Boolean(sub.cancel_at_period_end || sub.cancel_at),
        currentPeriodEnd:sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end ?? null,
        cancelAt:sub.cancel_at ?? null,
        canAdjustRenewal:sub.status === 'active' && !sub.schedule && !sub.pending_update && sub.items?.data?.length === 1,
        dashboardUrl:`https://dashboard.stripe.com/${live ? '' : 'test/'}subscriptions/${encodeURIComponent(sub.id)}`
      } : null,
      canScheduleDiscount:renewalDiscounts,
      renewal:sub && renewalDiscounts ? await db.prepare('SELECT finalize_at AS "finalizeAt",percent,applied_at AS "appliedAt" FROM nxbarber.renewal_discounts WHERE shop=? AND subscription=? AND finalize_at>?')
        .get(shopId, sub.id, Math.floor(Date.now() / 1000)) ?? null : null,
      invoices:invoices.data.map(invoice => ({
        id:invoice.id, number:invoice.number, status:invoice.status,
        amount:invoice.total, currency:invoice.currency, created:invoice.created,
        dashboardUrl:`https://dashboard.stripe.com/${live ? '' : 'test/'}invoices/${encodeURIComponent(invoice.id)}`
      }))
    };
  }

  async function closeUnusedCheckout(entry) {
    if (!entry?.customer) return;
    assertStripeConfigured();
    async function verifyNoActiveSubscriptions() {
      const subs = await stripe('subscriptions?' + new URLSearchParams({customer:entry.customer,status:'all',limit:'100'}));
      if (subs.has_more || subs.data.some(sub => !terminal.has(sub.status))) {
        throw new ApiError('Encerre as assinaturas da barbearia na Stripe antes de continuar.', 409);
      }
    }
    await verifyNoActiveSubscriptions();
    const sessions = 'checkout/sessions/' + encodeURIComponent(entry.checkout);
    if (entry.checkout) {
      const checkout = await stripe(sessions);
      if (checkout.customer !== entry.customer || checkout.livemode !== live) {
        throw new ApiError('Não foi possível verificar o vínculo do Checkout.', 409);
      }
      if (checkout.status === 'open') {
        await stripe(sessions + '/expire', {});
        await verifyNoActiveSubscriptions();
      } else if (checkout.status === 'complete') {
        await verifyNoActiveSubscriptions();
      }
    }
  }

  async function adjustRenewal(shopId, sub, { reason, date, percent }) {
    const cycleEnd = sub.items?.data?.[0]?.current_period_end ?? sub.current_period_end;
    if (sub.status !== 'active' || sub.pending_update || sub.items?.data?.length !== 1 || !Number.isSafeInteger(cycleEnd)) {
      throw new ApiError('Ajuste a próxima cobrança de uma assinatura ativa com um único plano.', 409);
    }
    const calendarDay = new Date(typeof date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(date) ? date + 'T15:00:00Z' : NaN);
    if (!Number.isFinite(+calendarDay) || calendarDay.toISOString().slice(0,10) !== date || +calendarDay <= Date.now()) {
      throw new ApiError('Informe uma data futura. O ajuste será feito às 12h de Brasília.');
    }
    const timestamp = +calendarDay / 1000;
    const pending = await db.prepare('SELECT * FROM nxbarber.renewal_discounts WHERE shop=? AND subscription=?').get(shopId,sub.id);
    if (pending && pending.finalize_at > Date.now() / 1000) {
      throw new ApiError('Já existe um ajuste pendente para a próxima cobrança.', 409);
    }
    if (reason === 'cancel') {
      if (timestamp > cycleEnd) throw new ApiError('Escolha uma data anterior ou igual à próxima renovação.');
      return { cancel_at:String(timestamp), 'metadata[nxbarber_cancel_at]':String(timestamp), proration_behavior:'none' };
    }
    if (reason !== 'discount') throw new ApiError('Selecione cancelamento ou desconto.');
    if (!renewalDiscounts) throw new ApiError('Ative a integração de descontos e o evento invoice.created na Stripe.', 503);
    if (sub.cancel_at || sub.cancel_at_period_end || sub.pause_collection) {
      throw new ApiError('Retome a cobrança regular antes de programar um desconto.', 409);
    }
    const discount = Number(percent);
    if (!(discount > 0 && discount <= 100) || !/^\d{1,3}(?:\.\d{1,2})?$/.test(String(percent))) {
      throw new ApiError('Informe um desconto percentual maior que 0 e de até 100.');
    }
    const latest = new Date(cycleEnd * 1000);
    latest.setUTCFullYear(latest.getUTCFullYear() + 5);
    if (timestamp <= cycleEnd || +calendarDay >= +latest) {
      throw new ApiError('Escolha uma data posterior à próxima renovação, dentro do prazo de cinco anos da Stripe.');
    }
    const coupon = await stripe('coupons',{
      name:'Desconto na próxima renovação NxBarber', percent_off:String(discount), duration:'once', max_redemptions:'1'
    });
    await db.prepare(`INSERT INTO nxbarber.renewal_discounts (shop,subscription,cycle_end,finalize_at,coupon,percent)
      VALUES (?,?,?,?,?,?) ON CONFLICT(shop) DO UPDATE SET subscription=excluded.subscription,cycle_end=excluded.cycle_end,
      finalize_at=excluded.finalize_at,coupon=excluded.coupon,percent=excluded.percent,invoice=NULL,applied_at=NULL`)
      .run(shopId,sub.id,cycleEnd,timestamp,coupon.id,discount);
  }

  async function applyRenewalDiscount(entry, subscription, object) {
    if (!renewalDiscounts || !entry || entry.subscription !== subscription || object.billing_reason !== 'subscription_cycle') return;
    const adjustment = await db.prepare('SELECT * FROM nxbarber.renewal_discounts WHERE shop=? AND subscription=?').get(entry.shop,subscription);
    if (!adjustment || adjustment.applied_at || (adjustment.invoice && adjustment.invoice !== object.id)) return;
    if (!adjustment.invoice && (!Number.isSafeInteger(object.created) ||
      object.created < adjustment.cycle_end - 300 || object.created > adjustment.cycle_end + day / 1000)) return;
    await db.prepare('UPDATE nxbarber.renewal_discounts SET invoice=? WHERE shop=?').run(object.id,entry.shop);
    const invoice = await stripe('invoices/' + encodeURIComponent(object.id));
    const subscriptionId = invoice.parent?.subscription_details?.subscription ?? invoice.subscription;
    if (invoice.customer !== entry.customer || invoice.livemode !== live || subscriptionId !== subscription) {
      throw new ApiError('Não foi possível verificar a fatura da renovação.', 502);
    }
    const applied = invoice.metadata?.nxbarber_renewal_coupon === adjustment.coupon;
    if (!applied) {
      if (invoice.status !== 'draft' || adjustment.finalize_at <= Date.now() / 1000) {
        throw new ApiError('O prazo para ajustar a fatura em rascunho terminou.', 409);
      }
      const fields = {
        auto_advance:'true', automatically_finalizes_at:String(adjustment.finalize_at),
        'metadata[nxbarber_renewal_coupon]':adjustment.coupon
      };
      const existing = invoice.discounts ?? [];
      existing.forEach((value,index) => { fields[`discounts[${index}][discount]`] = typeof value === 'string' ? value : value.id; });
      fields[`discounts[${existing.length}][coupon]`] = adjustment.coupon;
      await stripe('invoices/' + encodeURIComponent(object.id),fields,'nxbarber-renewal-' + object.id + '-' + adjustment.coupon);
    }
    await db.prepare('UPDATE nxbarber.renewal_discounts SET applied_at=? WHERE shop=?').run(Date.now(),entry.shop);
  }

  async function managePlatform(shopId, action, body) {
    const { plan, cycle } = body;
    return serial(shopId, async () => {
      const shop = await findShop.get(shopId);
      if (!shop) throw new ApiError('Barbearia não encontrada.', 404);
      if (action === 'plan' && !platformPlans.has(plan)) throw new ApiError('Selecione um plano válido.');
      if (action === 'plan' && cycle !== undefined && !['monthly','annual'].includes(cycle)) throw new ApiError('Selecione uma periodicidade válida.');
      const entry = await read.get(shopId);
      if (entry?.customer) assertStripeConfigured();
      const sub = await platformSubscription(entry);
      if (action === 'plan' && (!sub || terminal.has(sub.status))) {
        if (shop.plan === plan && (cycle ?? shop.cycle) === shop.cycle) return;
        await closeUnusedCheckout(entry);
        await db.transaction(async () => {
          await applyShopPlan(shop.id, plan, cycle ?? shop.cycle);
          await db.prepare('UPDATE nxbarber.stripe_billing SET checkout=NULL, checkout_key=NULL, checkout_started=NULL WHERE shop=?').run(shop.id);
        });
        return;
      }
      if (!sub || terminal.has(sub.status)) throw new ApiError('A barbearia não tem uma assinatura em andamento.', 409);
      if (sub.schedule) throw new ApiError('Gerencie esta assinatura com calendário diretamente na Stripe.', 409);
      let fields;
      if (action === 'plan') {
        const items = sub.items?.data;
        const item = items?.[0];
        const current = planForPrice(item?.price?.id);
        const price = current && catalog[plan]?.[current.cycle];
        if (sub.status !== 'active' || items?.length !== 1 || !price || sub.pending_update) {
          throw new ApiError('A assinatura precisa estar ativa e associada ao catálogo do NxBarber.', 409);
        }
        if (cycle && cycle !== current.cycle) throw new ApiError('Uma assinatura ativa só permite trocar o plano mantendo a periodicidade.', 409);
        if (item.price.id === price) return;
        fields = {
          'items[0][id]':item.id, 'items[0][price]':price, 'items[0][quantity]':String(item.quantity ?? 1),
          proration_behavior:'none'
        };
      } else if (action === 'pause_collection') {
        if (sub.pause_collection) return;
        fields = { 'pause_collection[behavior]':'void' };
      } else if (action === 'resume_collection') {
        if (!sub.pause_collection) return;
        fields = { pause_collection:'' };
      } else if (action === 'schedule_cancel') {
        if (sub.cancel_at_period_end || sub.cancel_at) return;
        fields = { cancel_at_period_end:'true' };
      } else if (action === 'undo_cancel') {
        if (sub.cancel_at && !sub.cancel_at_period_end) {
          if (sub.metadata?.nxbarber_cancel_at !== String(sub.cancel_at)) {
            throw new ApiError('Gerencie a data personalizada de cancelamento diretamente na Stripe.', 409);
          }
          fields = { cancel_at:'', 'metadata[nxbarber_cancel_at]':'', proration_behavior:'none' };
        } else {
          if (!sub.cancel_at_period_end) return;
          fields = { cancel_at_period_end:'false' };
        }
      } else if (action === 'adjust_renewal') {
        fields = await adjustRenewal(shopId,sub,body);
        if (!fields) return;
      } else throw new ApiError('Ação de cobrança não encontrada.', 404);
      const updated = await stripe(subscriptionPath(sub.id), { ...fields, 'expand[0]':'latest_invoice' });
      await recordSubscription(entry, sub.id, updated);
    });
  }

  async function removePlatformShop(shopId, remove) {
    return serial(shopId, async () => {
      if (!await findShop.get(shopId)) throw new ApiError('Barbearia não encontrada.', 404);
      await closeUnusedCheckout(await read.get(shopId));
      await remove();
    });
  }

  return {
    access, summary, platformDetails, managePlatform, removePlatformShop,

    async start(shop, action, origin) {
      if (!configured || localOwner) throw new ApiError('A cobrança está indisponível neste ambiente.', 503);
      if (action === 'checkout') return send({ url:await serial(shop.id, () => checkout(shop.id, origin)) });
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
      const entry = await db.prepare('SELECT shop FROM nxbarber.stripe_billing WHERE customer=?').get(object.customer ?? '');
      if (!entry) return send({ ok:true });
      const id = event.type.startsWith('customer.subscription.')
        ? object.id
        : object.parent?.subscription_details?.subscription ?? object.subscription;
      if (event.type === 'invoice.created') {
        if (id) await serial(entry.shop, async () => applyRenewalDiscount(await read.get(entry.shop), id, object));
      } else {
        await serial(entry.shop, async () => syncSubscription(await read.get(entry.shop), id));
      }
      return send({ ok:true });
    }
  };
}
