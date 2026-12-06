import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import test from 'node:test';
import nodemailer from 'nodemailer';
import { createVerificationMailer } from '../server/verification-mail.mjs';

test('o envio Hostinger usa a caixa de suporte e preserva a senha literal mesmo com uma URL SMTP antiga', async t => {
  const password = randomBytes(16).toString('hex') + '@%:/#';
  const sendMail = t.mock.fn(async () => ({}));
  const transport = t.mock.method(nodemailer, 'createTransport', () => ({ sendMail }));
  const mail = await createVerificationMailer({
    smtpPassword:password, smtpUrl:'smtp://old.example.test', from:'antigo@example.test'
  });
  const options = transport.mock.calls[0].arguments[0];
  assert.equal(options.host, 'smtp.hostinger.com');
  assert.equal(options.port, 465);
  assert.equal(options.secure, true);
  assert.deepEqual(options.auth, { user:'suporte@nxbarber.com', pass:password });
  const link = 'https://nxbarber.com/confirmar-email#' + randomBytes(32).toString('hex');
  await mail({ email:'destino@example.test', link });
  const message = sendMail.mock.calls[0].arguments[0];
  assert.equal(message.from, 'suporte@nxbarber.com');
  assert.equal(message.to.address, 'destino@example.test');
  assert.ok(message.text.includes(link));
});

test('o transporte alternativo preserva o remetente e exige STARTTLS na porta 587', async t => {
  const transport = t.mock.method(nodemailer, 'createTransport', () => ({ sendMail:async message => message }));
  const mail = await createVerificationMailer({ smtpUrl:'smtp://relay.example.test', from:'avisos@example.test' });
  const options = transport.mock.calls[0].arguments[0];
  assert.equal(options.host, 'relay.example.test');
  assert.equal(options.port, 587);
  assert.equal(options.requireTLS, true);
  assert.equal((await mail({ email:'destino@example.test', link:'https://example.test' })).from, 'avisos@example.test');
});
