import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { landing } from '../public/marketing.js';

const mimeTypes = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml',
  '.webp':'image/webp', '.ttf':'font/ttf', '.woff':'font/woff', '.woff2':'font/woff2',
  '.xml':'application/xml; charset=utf-8', '.txt':'text/plain; charset=utf-8'
};
const publicRoot = resolve(fileURLToPath(new URL('../public/',import.meta.url)));
const demoPages = new Set(['/','/demo','/b/estudio-nx']);
const appPages = new Set(['/','/cadastro','/confirmar-email','/demo','/painel','/administracao']);
const homeHead = `<link rel="canonical" href="https://nxbarber.com/">
    <link rel="preload" as="image" href="/images/hero-mobile.webp" media="(max-width: 590px)" fetchpriority="high">
    <link rel="preload" as="image" href="/images/hero.webp" media="(min-width: 591px)" fetchpriority="high">
    <script type="application/ld+json">{"@context":"https://schema.org","@type":"WebApplication","name":"NxBarber","url":"https://nxbarber.com/","applicationCategory":"BusinessApplication","operatingSystem":"Web","inLanguage":"pt-BR","description":"Sistema de gestão para barbearias com agenda online, gestão de equipe, caixa e galeria de cortes."}</script>`;
const notFound = () => new Response('Arquivo não encontrado.', {status:404});
const security = {
  'x-content-type-options':'nosniff',
  'referrer-policy':'strict-origin-when-cross-origin',
  'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'"
};

export async function readPublicAsset(path) {
  const file = resolve(publicRoot,'.' + path);
  if (!file.startsWith(publicRoot + sep)) return null;
  try {
    return { body:await readFile(file), type:mimeTypes[extname(file)] || 'application/octet-stream' };
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR') return null;
    throw error;
  }
}

export function createSite(getAsset, { handleApi, demoOnly = false } = {}) {
  return {
    async fetch(request, env) {
      const pathname = new URL(request.url).pathname;
      if (pathname === '/healthz' && request.method === 'GET') return Response.json({status:'ok',app:'nxbarber',...(demoOnly ? {mode:'demo'} : {})});
      if (pathname.startsWith('/api/')) return handleApi ? handleApi(request, env) : notFound();
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, {status:405});
      if (pathname === '/index.html') return new Response(null,{status:301,headers:{location:'/'}});
      const adminPage = pathname === '/administracao' || pathname === '/administracao/';
      const confirmationPage = pathname === '/confirmar-email' || pathname === '/confirmar-email/';
      if (adminPage && !env?.admin?.enabled) {
        const response = notFound();
        response.headers.set('cache-control', 'no-store');
        return response;
      }
      if (pathname === '/admin.html') return notFound();
      const isPage = !pathname.split('/').at(-1).includes('.');
      const page = pathname.replace(/\/+$/,'') || '/';
      if (isPage && !appPages.has(page) && !/^\/b\/[a-z0-9-]+$/.test(page)) return notFound();
      if (demoOnly && isPage) {
        if (page === '/painel' || page === '/cadastro') {
          return new Response(null,{status:302,headers:{location:'/demo','cache-control':'no-store'}});
        }
        if (!demoPages.has(page)) return notFound();
      }
      const asset = await getAsset(adminPage ? '/admin.html' : isPage ? '/index.html' : pathname);
      if (!asset) return notFound();
      let body = asset.body;
      if (page === '/' && request.method === 'GET') {
        body = body.toString().replace('</head>', homeHead + '</head>')
          .replace('src="/app.js"', 'src="/home.js"')
          .replace('<div id="app"></div>', () => '<div id="app">' + landing(demoOnly) + '</div>');
        if (demoOnly) body = body.replace('<html lang="pt-BR">','<html lang="pt-BR" data-demo-only>');
      }
      return new Response(request.method === 'HEAD' ? null : body, {
        headers: {
          ...security,
          ...(demoOnly || (appPages.has(page) && page !== '/') || page === '/b/estudio-nx' ? { 'x-robots-tag':'noindex' } : {}),
          ...(adminPage ? { 'content-security-policy':security['content-security-policy'] + "; frame-ancestors 'none'" } : {}),
          ...(confirmationPage ? { 'referrer-policy':'no-referrer' } : {}),
          'content-type': asset.type,
          'cache-control': adminPage || confirmationPage ? 'no-store' : isPage || demoOnly || env?.local ? 'no-cache' : 'public, max-age=300'
        }
      });
    }
  };
}
