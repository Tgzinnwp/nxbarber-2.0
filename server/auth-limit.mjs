import { createHash } from 'node:crypto';
import { tooManyRequests } from './rate-limit.mjs';

export function sharedLimit(db, namespace, maximum, windowMs, message) {
  const key = value => createHash('sha256').update(namespace + ':' + value).digest('hex');
  return {
    async take(value) {
      const now = Date.now();
      await db.prepare('DELETE FROM nxbarber.auth_limits WHERE expires<=?').run(now);
      const row = await db.prepare(`INSERT INTO nxbarber.auth_limits (bucket,attempts,expires) VALUES (?,1,?)
        ON CONFLICT (bucket) DO UPDATE SET attempts=auth_limits.attempts+1
        WHERE auth_limits.attempts < ? RETURNING attempts`).get(key(value), now + windowMs, maximum);
      if (!row) throw tooManyRequests(message, Math.ceil(windowMs / 1000));
    },
    reset(value) { return db.prepare('DELETE FROM nxbarber.auth_limits WHERE bucket=?').run(key(value)); }
  };
}
