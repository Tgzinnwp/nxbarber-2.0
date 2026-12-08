import { ApiError } from './responses.mjs';
import { sharedLimit } from './auth-limit.mjs';

function brazilianPhone(value) {
  const digits = String(value ?? '').replace(/\D/g,'');
  const local = digits.replace(/^55(?=\d{10,11}$)/,'');
  if (!/^[1-9]\d{9,10}$/.test(local)) throw new ApiError('Informe um telefone brasileiro com DDD.');
  return '+55' + local;
}

export function createBookingVerification(db,env,request = fetch) {
  const { TWILIO_VERIFY_SERVICE_SID:service,TWILIO_API_KEY_SID:key,TWILIO_API_KEY_SECRET:secret } = env;
  if (!service && !key && !secret) return null;
  if (!/^VA[0-9a-f]{32}$/i.test(service || '') || !/^SK[0-9a-f]{32}$/i.test(key || '') || !secret)
    throw new Error('Confira as três variáveis Twilio Verify no ambiente.');
  const message = 'Limite de verificações atingido. Tente mais tarde.';
  const minute = 60000;
  const bySource = sharedLimit(db,'sms-source',5,30*minute,message);
  const byPhone = sharedLimit(db,'sms-phone',1,minute,message);
  const dailyLimit = Number(env.NXBARBER_SMS_DAILY_LIMIT || 100);
  if (!Number.isSafeInteger(dailyLimit) || dailyLimit < 1)
    throw new Error('Confira NXBARBER_SMS_DAILY_LIMIT.');
  const daily = sharedLimit(db,'sms-day',dailyLimit,1440*minute,message);
  const checks = sharedLimit(db,'sms-check',10,15*minute,message);
  async function call(path,fields) {
    let response;
    try {
      response = await request('https://verify.twilio.com/v2/Services/' + service + '/' + path,{
        method:'POST',headers:{authorization:'Basic ' + Buffer.from(key+':'+secret).toString('base64')},
        body:new URLSearchParams(fields),signal:AbortSignal.timeout(10000)
      });
    } catch { throw new ApiError('Verificação temporariamente indisponível.',503); }
    return response;
  }
  return {
    async send(phone,source) {
      const to = brazilianPhone(phone);
      await bySource.take(source);
      await byPhone.take(to);
      await daily.take('all');
      const response = await call('Verifications',{To:to,Channel:'sms'});
      if (!response.ok) throw new ApiError('Falha ao enviar o código. Confira o telefone e tente novamente.',503);
    },
    async confirm(phone,code,source) {
      const to = brazilianPhone(phone);
      if (typeof code !== 'string' || !/^\d{4,10}$/.test(code)) throw new ApiError('Confirme o código recebido por SMS.');
      await checks.take(source);
      const response = await call('VerificationCheck',{To:to,Code:code});
      if (!response.ok || (await response.json()).status !== 'approved') throw new ApiError('Código inválido ou expirado.');
      return to;
    }
  };
}
