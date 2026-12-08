import sharp from 'sharp';
import { ApiError } from './responses.mjs';
import { createRateLimit } from './rate-limit.mjs';
import { required } from './shop-profile.mjs';

const maxPhotoBytes = 4_000_000;
const maxGalleryBytes = 40_000_000;
const maxGalleryPhotos = 40;
const uploadAttempts = createRateLimit(10, 15 * 60 * 1000, 'Muitos envios de fotos. Aguarde alguns minutos.');
let processing = 0;
export async function cleanImage(bytes, mime) {
  if (bytes.length > maxPhotoBytes) throw new ApiError('A foto excede o limite de tamanho.');
  if (processing >= 2) throw new ApiError('A galeria está processando outras fotos. Tente novamente.',429);
  processing++;
  try {
    const image = sharp(bytes,{limitInputPixels:24_000_000,failOn:'error'});
    const meta = await image.metadata();
    if (!['jpeg','png','webp'].includes(meta.format) || mime !== 'image/' + meta.format)
      throw new ApiError('Use uma imagem JPG, PNG ou WebP.');
    const output = await image.autoOrient().resize({width:2400,height:2400,fit:'inside',withoutEnlargement:true})
      .webp({quality:85}).toBuffer();
    if (output.length > maxPhotoBytes) throw new ApiError('Reduza o tamanho da foto.');
    return new Blob([output],{type:'image/webp'});
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw new ApiError('A imagem é inválida ou excede o limite de resolução.');
  } finally {
    processing--;
  }
}

// Older photos are immutable. Cache only the redacted copy and check publication in the database on every request.
const legacyPreviews = new Map();
export async function publicImage(photos,id,meta) {
  if (!meta) return null;
  if (!meta.sanitized && legacyPreviews.has(id)) return legacyPreviews.get(id);
  const file = await photos.get(id);
  if (!file) return null;
  if (meta.sanitized) return file.body;
  const image = await cleanImage(Buffer.from(await new Response(file.body).arrayBuffer()),meta.mime);
  if (legacyPreviews.size >= 4) legacyPreviews.delete(legacyPreviews.keys().next().value);
  legacyPreviews.set(id,image);
  return image;
}

export async function measureExistingPhotos(db, photos) {
  const unmeasured = await db.prepare('SELECT id,shop FROM nxbarber.photos WHERE id NOT IN (SELECT id FROM nxbarber.gallery_storage)').all();
  const record = db.prepare(`INSERT INTO nxbarber.gallery_storage (id,shop,bytes)
    SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM nxbarber.photos WHERE id=? AND shop=?) ON CONFLICT DO NOTHING`);
  for (const { id, shop } of unmeasured) {
    await record.run(id, shop, await photos.size(id), id, shop);
  }
}

export async function removeQueuedPhoto(db, photos, id) {
  await photos.delete(id);
  await db.transaction(async () => {
    await db.prepare('DELETE FROM nxbarber.gallery_storage WHERE id=?').run(id);
    await db.prepare('DELETE FROM nxbarber.admin_photo_cleanup WHERE id=?').run(id);
  });
}

export async function queueInterruptedUploads(db) {
  const cutoff = Date.now() - 15 * 60 * 1000;
  await db.prepare(`INSERT INTO nxbarber.admin_photo_cleanup (id)
    SELECT id FROM nxbarber.gallery_storage WHERE pending_since<=? ON CONFLICT DO NOTHING`).run(cutoff);
}

export async function savePhoto({ db, photos }, shopId, request) {
  uploadAttempts.take(shopId);
  if (Number(request.headers.get('content-length')) > 4200000) throw new ApiError('Escolha uma foto de até 4 MB.', 413);
  const data = await request.formData();
  const file = data.get('photo');
  if (!(file instanceof File) || !file.size || file.size > maxPhotoBytes) throw new ApiError('Escolha uma foto de até 4 MB.');
  const image = await cleanImage(Buffer.from(await file.arrayBuffer()),file.type);
  const reservedBytes = Math.max(file.size,image.size);
  const title = required(data.get('title'), 'o título da foto', 80);

  const id = crypto.randomUUID();
  const reserved = await db.withShopLock(shopId, () => db.prepare(`INSERT INTO nxbarber.gallery_storage (id,shop,bytes,pending_since)
    SELECT ?,?,?,? FROM (SELECT COUNT(*) AS quantity, COALESCE(SUM(bytes),0) AS used FROM nxbarber.gallery_storage WHERE shop=?)
    AS usage WHERE quantity < ? AND used + CAST(? AS bigint) <= CAST(? AS bigint) AND EXISTS (SELECT 1 FROM nxbarber.shops WHERE id=?)`).run(
    id, shopId, reservedBytes, Date.now(), shopId, maxGalleryPhotos, reservedBytes, maxGalleryBytes, shopId));
  if (!reserved.changes) {
    throw new ApiError(`A galeria comporta até ${maxGalleryPhotos} fotos e ${maxGalleryBytes / 1_000_000} MB. Libere espaço para enviar outra foto.`, 409);
  }

  try {
    await photos.put(id, image);
    await db.transaction(async () => {
      const published = await db.prepare(`UPDATE nxbarber.gallery_storage SET pending_since=NULL WHERE id=?
        AND id NOT IN (SELECT id FROM nxbarber.admin_photo_cleanup)`).run(id);
      if (!published.changes) throw new ApiError('O envio foi interrompido. Tente novamente.', 409);
      await db.prepare('INSERT INTO nxbarber.photos (id,shop,title,mime,created,sanitized) VALUES (?,?,?,?,?,true)').run(id, shopId, title, image.type, Date.now());
    });
  } catch (error) {
    await db.prepare('INSERT INTO nxbarber.admin_photo_cleanup (id) VALUES (?) ON CONFLICT DO NOTHING').run(id);
    try {
      await removeQueuedPhoto(db, photos, id);
    } catch (cleanupError) {
      console.error('Limpeza de foto pendente:', cleanupError.message);
    }
    throw error;
  }
}

export async function deletePhoto({ db, photos }, shopId, id) {
  const removed = await db.transaction(async () => {
    const result = await db.prepare('DELETE FROM nxbarber.photos WHERE id=? AND shop=?').run(id, shopId);
    if (result.changes) await db.prepare('INSERT INTO nxbarber.admin_photo_cleanup (id) VALUES (?) ON CONFLICT DO NOTHING').run(id);
    return result.changes;
  });
  if (removed) await removeQueuedPhoto(db, photos, id);
}
