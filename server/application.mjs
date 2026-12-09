import { createBookingVerification } from './booking-verification.mjs';
import { mkdir, open, stat, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { openDatabase } from './database.mjs';
import { handleApi } from './api.mjs';
import { createAuth } from './auth.mjs';
import { createAdmin } from './admin.mjs';
import { createBilling } from './billing.mjs';
import { measureExistingPhotos } from './gallery.mjs';
import { createVerificationMailer } from './verification-mail.mjs';

export async function initializeServices({local,publicUrl}) {
  const localOwner = local && !process.argv.includes('--accounts');
  const directory = resolve(process.env.NXBARBER_DATA_DIR || (local ? '.local' : 'data'));
  const uploads = join(directory,'photos');
  await mkdir(directory,{recursive:true,mode:0o700});
  await mkdir(uploads,{recursive:true});
  const db = await openDatabase();
  const mail = await createVerificationMailer({
    local, directory, smtpUrl:process.env.NXBARBER_SMTP_URL,
    smtpPassword:process.env.NXBARBER_SMTP_PASSWORD, from:process.env.NXBARBER_MAIL_FROM
  });
  const auth = createAuth(db,{production:!local,localOwner,publicUrl,mail});
  if (mail) {
    const sendVerificationEmails = () => void auth.deliverVerificationEmails().catch(() => console.error('Falha ao processar confirmações de e-mail.'));
    sendVerificationEmails();
    setInterval(sendVerificationEmails, 1000).unref();
  }
  const billing = createBilling(db, {
    localOwner,
    key:process.env.STRIPE_API_KEY,
    webhookSecret:process.env.STRIPE_WEBHOOK_SECRET,
    portalConfiguration:process.env.NXBARBER_STRIPE_PORTAL_CONFIG,
    renewalDiscounts:process.env.NXBARBER_RENEWAL_DISCOUNTS === '1',
    prices:process.env.NXBARBER_STRIPE_PRICES ? JSON.parse(process.env.NXBARBER_STRIPE_PRICES) : undefined
  });
  const photoWrites = new Map();
  const photos = {
    async put(key, body) {
      const pending = body.arrayBuffer().then(bytes => writeFile(join(uploads,key),new Uint8Array(bytes),{flag:'wx'}));
      photoWrites.set(key,pending);
      try {
        await pending;
      } finally {
        photoWrites.delete(key);
      }
    },
    async size(key) {
      const file = await stat(join(uploads,key)).catch(error => { if (error.code !== 'ENOENT') throw error; });
      return file?.size ?? 0;
    },
    async get(key) {
      try {
        const file = await open(join(uploads,key),'r');
        return { body:Readable.toWeb(file.createReadStream()) };
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },
    async delete(key) {
      const pending = photoWrites.get(key);
      if (pending) await pending.catch(() => {});
      await unlink(join(uploads,key)).catch(error=>{ if (error.code !== 'ENOENT') throw error; });
    }
  };
  await measureExistingPhotos(db,photos);
  const admin = createAdmin(db, {
    username:process.env.NXBARBER_ADMIN_USERNAME, passwordHash:process.env.NXBARBER_ADMIN_PASSWORD_HASH,
    totpSecret:process.env.NXBARBER_ADMIN_TOTP_SECRET, production:!local, billing, photos, mail, publicUrl
  });
  const cleanupAdminPhotos = () => void admin.cleanPhotos().catch(error => console.error('Limpeza de fotos pendentes:',error.message));
  cleanupAdminPhotos();
  setInterval(cleanupAdminPhotos, 5 * 60 * 1000).unref();
  const phoneVerification = createBookingVerification(db,process.env);
  return {db,photos,auth,billing,admin,phoneVerification,handleApi};
}
