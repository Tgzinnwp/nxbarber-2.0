import assert from 'node:assert/strict';
import test from 'node:test';
import { createSite, readPublicAsset } from '../server/site.mjs';

const site = createSite(readPublicAsset);
const request = path => new Request(new URL(path, 'https://nxbarber.com/'));

test('a página pública entrega o produto, os planos e as dúvidas antes de executar JavaScript', async () => {
  const response = await site.fetch(request('/'));
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('x-robots-tag'), null);
  const html = await response.text();
  assert.match(html, /<h1\b/);
  assert.match(html, /<link rel="canonical" href="https:\/\/nxbarber\.com\/"/);
  assert.match(html, /<h3>Starter<\/h3>/);
  assert.match(html, /id="duvidas"/);
  assert.match(html, /<details\b/);
  assert.match(html, /src="\/home\.js"/);
  assert.doesNotMatch(html, /src="\/app\.js"/);
  const [, metadata] = html.match(/<script type="application\/ld\+json">([^<]+)<\/script>/);
  assert.equal(JSON.parse(metadata).name, 'NxBarber');
});

test('o sitemap, as permissões e os links de leitura apontam para conteúdo publicado', async () => {
  const robots = await site.fetch(request('/robots.txt'));
  const sitemap = await site.fetch(request('/sitemap.xml'));
  const summary = await site.fetch(request('/llms.txt'));
  for (const response of [robots, sitemap, summary]) assert.equal(response.status, 200);
  assert.match(await robots.text(), /Sitemap: https:\/\/nxbarber\.com\/sitemap\.xml/);
  assert.match(sitemap.headers.get('content-type'), /xml/);
  assert.match(await sitemap.text(), /<loc>https:\/\/nxbarber\.com\/<\/loc>/);
  const anchors = [...(await summary.text()).matchAll(/https:\/\/nxbarber\.com\/#([\w-]+)/g)];
  assert.ok(anchors.length > 0);
  const html = await (await site.fetch(request('/'))).text();
  for (const [, id] of anchors) assert.ok(html.includes('id="' + id + '"'));
});

test('o painel e a demonstração mantêm a aplicação e uma rota inexistente retorna 404', async () => {
  for (const path of ['/painel', '/demo', '/b/estudio-nx']) {
    const response = await site.fetch(request(path));
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('x-robots-tag'), 'noindex');
    assert.match(await response.text(), /src="\/app\.js"/);
  }
  assert.equal((await site.fetch(request('/pagina-inexistente'))).status, 404);
});
test('a rota administrativa desativada não armazena o 404 e passa a abrir quando habilitada', async () => {
  for (const path of ['/administracao', '/administracao/']) {
    const disabled = await site.fetch(request(path), {admin:{enabled:false}});
    assert.equal(disabled.status, 404);
    assert.equal(disabled.headers.get('cache-control'), 'no-store');
    const enabled = await site.fetch(request(path), {admin:{enabled:true}});
    assert.equal(enabled.status, 200);
    assert.match(await enabled.text(), /src="\/admin\.js"/);
  }
});
