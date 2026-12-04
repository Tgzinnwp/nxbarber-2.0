import { ApiError } from './responses.mjs';
import { createRateLimit } from './rate-limit.mjs';
import { required } from './shop-profile.mjs';

const maxPhotoBytes = 4_000_000;
const maxGalleryBytes = 40_000_000;
const maxGalleryPhotos = 40;
const uploadAttempts = createRateLimit(10, 15 * 60 * 1000, 'Muitos envios de fotos. Aguarde alguns minutos.');
const signatures = {
  'image/jpeg': { offset: 0, bytes: [255, 216, 255] },
  'image/png': { offset: 0, bytes: [137, 80, 78, 71, 13, 10, 26, 10] },
  'image/webp': { offset: 8, bytes: [87, 69, 66, 80] }
};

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
  const signature = Object.hasOwn(signatures, file.type) ? signatures[file.type] : null;
  const prefix = new Uint8Array(await file.slice(0, 12).arrayBuffer());
  if (!signature || !signature.bytes.every((byte, i) => byte === prefix[signature.offset + i])) throw new ApiError('Use uma imagem JPG, PNG ou WebP.');
  const title = required(data.get('title'), 'o título da foto', 80);

  const id = crypto.randomUUID();
  const reserved = await db.withShopLock(shopId, () => db.prepare(`INSERT INTO nxbarber.gallery_storage (id,shop,bytes,pending_since)
    SELECT ?,?,?,? FROM (SELECT COUNT(*) AS quantity, COALESCE(SUM(bytes),0) AS used FROM nxbarber.gallery_storage WHERE shop=?)
    AS usage WHERE quantity < ? AND used + CAST(? AS bigint) <= CAST(? AS bigint) AND EXISTS (SELECT 1 FROM nxbarber.shops WHERE id=?)`).run(
    id, shopId, file.size, Date.now(), shopId, maxGalleryPhotos, file.size, maxGalleryBytes, shopId));
  if (!reserved.changes) {
    throw new ApiError(`A galeria comporta até ${maxGalleryPhotos} fotos e ${maxGalleryBytes / 1_000_000} MB. Libere espaço para enviar outra foto.`, 409);
  }

  try {
    await photos.put(id, file);
    await db.transaction(async () => {
      const published = await db.prepare(`UPDATE nxbarber.gallery_storage SET pending_since=NULL WHERE id=?
        AND id NOT IN (SELECT id FROM nxbarber.admin_photo_cleanup)`).run(id);
      if (!published.changes) throw new ApiError('O envio foi interrompido. Tente novamente.', 409);
      await db.prepare('INSERT INTO nxbarber.photos (id,shop,title,mime,created) VALUES (?,?,?,?,?)').run(id, shopId, title, file.type, Date.now());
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
