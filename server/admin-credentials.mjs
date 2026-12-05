import { createHmac, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const derive = promisify(scrypt);
const cost = { N:32768, r:8, p:3, maxmem:64 * 1024 * 1024 };
const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export function newAuthenticatorKey() {
  return Array.from(randomBytes(32), byte => alphabet[byte & 31]).join('');
}

export async function hashAdminPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, salt, 32, cost);
  return salt + ':' + hash.toString('hex');
}

export function adminCredentials({ username = '', passwordHash = '', totpSecret = '' }) {
  username = username.trim();
  passwordHash = passwordHash.trim().toLowerCase();
  totpSecret = totpSecret.replace(/\s+/g, '').toUpperCase();
  const invalid = [];
  if (!username || username.length > 254 || /[\r\n]/.test(username)) invalid.push('NXBARBER_ADMIN_USERNAME');
  if (!/^[a-f0-9]{32}:[a-f0-9]{64}$/.test(passwordHash)) invalid.push('NXBARBER_ADMIN_PASSWORD_HASH');
  if (!/^[A-Z2-7]{32}$/.test(totpSecret)) invalid.push('NXBARBER_ADMIN_TOTP_SECRET');
  return { username, passwordHash, totpSecret, invalid };
}

export async function verifyAdminPassword(password, encoded) {
  const [salt, hash] = encoded.split(':');
  return timingSafeEqual(await derive(password, salt, 32, cost), Buffer.from(hash, 'hex'));
}

export function decodeAuthenticatorKey(secret) {
  const bits = [...secret].map(char => alphabet.indexOf(char).toString(2).padStart(5, '0')).join('');
  return Buffer.from(bits.match(/.{8}/g).map(byte => parseInt(byte, 2)));
}

export function matchingTimeStep(key, code, now) {
  if (typeof code !== 'string' || !/^[0-9]{6}$/.test(code)) return null;
  const current = Math.floor(now / 30000);
  for (const step of [current, current - 1, current + 1]) {
    const counter = Buffer.alloc(8);
    counter.writeBigUInt64BE(BigInt(step));
    const digest = createHmac('sha1', key).update(counter).digest();
    const value = (digest.readUInt32BE(digest[19] & 15) & 0x7fffffff) % 1000000;
    if (timingSafeEqual(Buffer.from(String(value).padStart(6, '0')), Buffer.from(code))) return step;
  }
  return null;
}
