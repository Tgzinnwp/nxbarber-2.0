import { ApiError } from './responses.mjs';

export const clean = (value, limit = 100) => String(value ?? '').trim().slice(0, limit);
export const required = (value, label, limit) => {
  const result = clean(value, limit);
  if (!result) throw new ApiError('Preencha ' + label + '.');
  return result;
};
export const integer = (value, min, max) => {
  if (value === '' || value == null || !Number.isInteger(Number(value)) || Number(value) < min || Number(value) > max) {
    throw new ApiError('Confira os valores informados.');
  }
  return Number(value);
};
export const shopSlug = value => clean(value, 90).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 55).replace(/-$/g, '');

export function responsibleFields(body) {
  const fullName = required(body.fullName, 'o nome completo do responsável', 120);
  const entered = typeof body.cpf === 'string' ? body.cpf.trim() : '';
  const cpf = entered.replace(/[.-]/g, '');
  if (!/^(?:\d{11}|\d{3}\.\d{3}\.\d{3}-\d{2})$/.test(entered) || /^(\d)\1{10}$/.test(cpf)) {
    throw new ApiError('Informe um CPF válido.');
  }
  const digits = Array.from(cpf, Number);
  for (const length of [9, 10]) {
    const sum = digits.slice(0,length).reduce((total,digit,index) => total + digit * (length + 1 - index), 0);
    if ((sum * 10 % 11) % 10 !== digits[length]) throw new ApiError('Informe um CPF válido.');
  }
  return { fullName, cpf };
}

export async function readResponsible(db, shop) {
  return await db.prepare('SELECT full_name AS "fullName",cpf FROM nxbarber.shop_responsibles WHERE shop=?').get(shop)
    ?? { fullName:'', cpf:'' };
}

export async function writeResponsible(db, shop, { fullName, cpf }) {
  await db.prepare(`INSERT INTO nxbarber.shop_responsibles (shop,full_name,cpf) VALUES (?,?,?)
    ON CONFLICT(shop) DO UPDATE SET full_name=excluded.full_name,cpf=excluded.cpf`).run(shop,fullName,cpf);
}

export async function updateShopProfile(db, shop, body) {
  const name = required(body.name, 'o nome da barbearia', 70);
  const opens = integer(body.opens, 0, 1439);
  const closes = integer(body.closes, opens + 15, 1439);
  await db.prepare('UPDATE nxbarber.shops SET name=?,description=?,address=?,phone=?,opens=?,closes=? WHERE id=?')
    .run(name,clean(body.description,280),clean(body.address,150),clean(body.phone,24),opens,closes,shop);
}
