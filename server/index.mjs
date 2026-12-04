import { createServer } from 'node:http';
import { mkdir, open, readFile, stat, unlink, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { DatabaseSync } from 'node:sqlite';
import { createSite, readPublicAsset } from './site.mjs';
import { handleApi } from './api.mjs';
import { createAuth } from './auth.mjs';
import { createAdmin } from './admin.mjs';
import { createBilling } from './billing.mjs';
import { ApiError, send } from './responses.mjs';
import { createClientSource } from './client-source.mjs';
import { measureExistingPhotos } from './gallery.mjs';
import { createVerificationMailer } from './verification-mail.mjs';

const local = process.argv.includes('--dev');
const localOwner = local && !process.argv.includes('--accounts');
const port = Number(process.env.NXBARBER_PORT || (local ? 3000 : process.env.PORT || 8080));
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta HTTP inválida.');
const publicUrl = new URL(local ? 'http://localhost:' + port : process.env.NXBARBER_PUBLIC_URL || 'https://nxbarber.discloud.app');
if (!local && (publicUrl.protocol !== 'https:' || publicUrl.username || publicUrl.password || publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash)) {
  throw new Error('NXBARBER_PUBLIC_URL deve ser a origem HTTPS do site.');
}
const clientSource = createClientSource(local ? undefined : process.env.NXBARBER_TRUSTED_PROXIES);

const directory = resolve(process.env.NXBARBER_DATA_DIR || (local ? '.local' : 'data'));
const uploads = join(directory,'photos');
await mkdir(uploads,{recursive:true});
const db = new DatabaseSync(join(directory,'nxbarber.sqlite'));
db.exec('PRAGMA foreign_keys = ON');
if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='shops'").get()) {
  const schema = await readFile(new URL('../drizzle/0000_nxbarber.sql',import.meta.url),'utf8');
  db.exec('BEGIN');
  try {
    db.exec(schema);
    db.exec('COMMIT');
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}
db.exec(await readFile(new URL('../drizzle/0001_accounts.sql',import.meta.url),'utf8'));
db.exec(await readFile(new URL('../drizzle/0002_billing.sql',import.meta.url),'utf8'));
db.exec(await readFile(new URL('../drizzle/0003_shop_primary_barbers.sql',import.meta.url),'utf8'));
db.exec(await readFile(new URL('../drizzle/0004_platform_admin.sql',import.meta.url),'utf8'));
db.exec(await readFile(new URL('../drizzle/0005_shop_responsibles.sql',import.meta.url),'utf8'));
db.exec(await readFile(new URL('../drizzle/0006_renewal_discounts.sql',import.meta.url),'utf8'));
db.exec(await readFile(new URL('../drizzle/0007_booking_phone_index.sql',import.meta.url),'utf8'));
db.exec(await readFile(new URL('../drizzle/0008_gallery_storage.sql',import.meta.url),'utf8'));
db.exec(await readFile(new URL('../drizzle/0009_email_verification.sql',import.meta.url),'utf8'));
const mail = await createVerificationMailer({
  local, directory, smtpUrl:process.env.NXBARBER_SMTP_URL, from:process.env.NXBARBER_MAIL_FROM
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
const admin = createAdmin(db,{tokenHash:process.env.NXBARBER_ADMIN_TOKEN_HASH,production:!local,billing,photos});
const cleanupAdminPhotos = () => void admin.cleanPhotos().catch(error => console.error('Limpeza de fotos pendentes:',error.message));
cleanupAdminPhotos();
setInterval(cleanupAdminPhotos, 5 * 60 * 1000).unref();
const site = createSite(readPublicAsset,{handleApi});
const server = createServer(async (req,res)=>{
  const headers = new Headers(req.headers);
  const devHost = headers.get('host');
  if (local && devHost !== '127.0.0.1:' + port && devHost !== 'localhost:' + port) {
    res.writeHead(403).end();
    return;
  }
  const options = {method:req.method,headers};
  try {
    const origin = local ? 'http://' + devHost : publicUrl.origin;
    const url = new URL(origin + req.url);
    const limit = url.pathname === '/api/gallery/upload' ? 4200000 : url.pathname === '/api/stripe/webhook' ? 1048576 : 32768;
    let response;
    if (Number(headers.get('content-length')) > limit) {
      response = send({error:'O conteúdo enviado excede o tamanho permitido.'},413);
    } else {
      if (!['GET','HEAD'].includes(req.method)) {
        let size = 0;
        options.body = Readable.toWeb(req).pipeThrough(new TransformStream({
          transform(chunk, controller) {
            size += chunk.byteLength;
            if (size > limit) throw new ApiError('O conteúdo enviado excede o tamanho permitido.',413);
            controller.enqueue(chunk);
          }
        }));
        options.duplex = 'half';
      }
      const source = clientSource(req.socket.remoteAddress,headers.get('x-forwarded-for'));
      response = await site.fetch(new Request(url,options),{db,photos,auth,billing,admin,local,source});
    }
    res.writeHead(response.status,Object.fromEntries(response.headers));
    if (response.body) await pipeline(Readable.fromWeb(response.body),res);
    else res.end();
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});
server.listen(port,local ? '127.0.0.1' : '0.0.0.0',()=>{
  console.log(local ? 'NxBarber local: ' + publicUrl.origin : 'NxBarber escutando na porta ' + port);
});
