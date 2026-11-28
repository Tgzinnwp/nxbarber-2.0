import { createHmac } from 'node:crypto';
import { parseEnv } from 'node:util';

const { PUBLIC_URL, NXBARBER_ENV_FILE } = process.env;
const { STRIPE_WEBHOOK_SECRET } = parseEnv(NXBARBER_ENV_FILE ?? '');
if (!STRIPE_WEBHOOK_SECRET) throw new Error('Segredo de assinatura não configurado.');

const endpoint = new URL('/api/stripe/webhook',PUBLIC_URL);
// O aplicativo reconhece a assinatura e ignora este evento de verificação.
const body = JSON.stringify({type:'nxbarber.webhook_check',livemode:true,data:{object:{}}});
const timestamp = Math.floor(Date.now() / 1000);
const signature = createHmac('sha256',STRIPE_WEBHOOK_SECRET).update(`${timestamp}.${body}`).digest('hex');

function sendProbe(digest) {
  return fetch(endpoint,{
    method:'POST', redirect:'error', signal:AbortSignal.timeout(10_000), body,
    headers:{'content-type':'application/json','stripe-signature':`t=${timestamp},v1=${digest}`}
  });
}

const rejected = await sendProbe('0'.repeat(64));
if (rejected.status !== 400) throw new Error(`Assinatura inválida esperava HTTP 400, recebeu ${rejected.status}.`);
await rejected.body?.cancel();

const accepted = await sendProbe(signature);
if (accepted.status !== 200 || (await accepted.json()).ok !== true) {
  throw new Error(`Falha na verificação do evento assinado, HTTP ${accepted.status}.`);
}
console.log('Webhook rejeitou a assinatura inválida e aceitou o evento de verificação assinado.');
