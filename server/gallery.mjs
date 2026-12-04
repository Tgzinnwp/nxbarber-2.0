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

function transaction(db, operation) {
  db.exec('BEGIN');
  try {
    const result = operation();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

export async function measureExistingPhotos(db, photos) {
  const unmeasured = db.prepare('SELECT id,shop FROM photos WHERE id NOT IN (SELECT id FROM gallery_storage)').all();
  const record = db.prepare(`INSERT OR IGNORE INTO gallery_storage (id,shop,bytes)
    SELECT ?,?,? WHERE EXISTS (SELECT 1 FROM photos WHERE id=? AND shop=?)`);
  for (const { id, shop } of unmeasured) {
    record.run(id, shop, await photos.size(id), id, shop);
  }
}

export async function removeQueuedPhoto(db, photos, id) {
  await photos.delete(id);
  transaction(db, () => {
    db.prepare('DELETE FROM gallery_storage WHERE id=?').run(id);
    db.prepare('DELETE FROM admin_photo_cleanup WHERE id=?').run(id);
  });
}

export function queueInterruptedUploads(db) {
  const cutoff = Date.now() - 15 * 60 * 1000;
  db.prepare(`INSERT OR IGNORE INTO admin_photo_cleanup (id)
    SELECT id FROM gallery_storage WHERE pending_since<=?`).run(cutoff);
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
  const reserved = db.prepare(`INSERT INTO gallery_storage (id,shop,bytes,pending_since)
    SELECT ?,?,?,? FROM (SELECT COUNT(*) AS quantity, COALESCE(SUM(bytes),0) AS used FROM gallery_storage WHERE shop=?)
    WHERE quantity < ? AND used + ? <= ? AND EXISTS (SELECT 1 FROM shops WHERE id=?)`).run(
    id, shopId, file.size, Date.now(), shopId, maxGalleryPhotos, file.size, maxGalleryBytes, shopId);
  if (!reserved.changes) {
    throw new ApiError(`A galeria comporta até ${maxGalleryPhotos} fotos e ${maxGalleryBytes / 1_000_000} MB. Libere espaço para enviar outra foto.`, 409);
  }

  try {
    await photos.put(id, file);
    transaction(db, () => {
      const published = db.prepare(`UPDATE gallery_storage SET pending_since=NULL WHERE id=?
        AND id NOT IN (SELECT id FROM admin_photo_cleanup)`).run(id);
      if (!published.changes) throw new ApiError('O envio foi interrompido. Tente novamente.', 409);
      db.prepare('INSERT INTO photos (id,shop,title,mime,created) VALUES (?,?,?,?,?)').run(id, shopId, title, file.type, Date.now());
    });
  } catch (error) {
    db.prepare('INSERT OR IGNORE INTO admin_photo_cleanup (id) VALUES (?)').run(id);
    try {
      await removeQueuedPhoto(db, photos, id);
    } catch (cleanupError) {
      console.error('Limpeza de foto pendente:', cleanupError.message);
    }
    throw error;
  }
}

export async function deletePhoto({ db, photos }, shopId, id) {
  const removed = transaction(db, () => {
    const result = db.prepare('DELETE FROM photos WHERE id=? AND shop=?').run(id, shopId);
    if (result.changes) db.prepare('INSERT OR IGNORE INTO admin_photo_cleanup (id) VALUES (?)').run(id);
    return result.changes;
  });
  if (removed) await removeQueuedPhoto(db, photos, id);
}
