import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { landing } from '../public/marketing.js';
import { accountEntry } from '../public/account-entry.js';

const mimeTypes = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml',
  '.webp':'image/webp', '.ttf':'font/ttf', '.woff':'font/woff', '.woff2':'font/woff2',
  '.xml':'application/xml; charset=utf-8', '.txt':'text/plain; charset=utf-8'
};
const publicRoot = resolve(fileURLToPath(new URL('../public/',import.meta.url)));
const demoPages = new Set(['/','/demo','/b/estudio-nx']);
const appPages = new Set(['/','/cadastro','/confirmar-email','/confirmar-alteracao','/recuperar-senha','/demo','/painel','/administracao']);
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

function startingResponse(request, navigation) {
  const headers = {...security,'cache-control':'no-store','referrer-policy':'no-referrer','retry-after':'2'};
  if (navigation && request.method === 'GET' && request.headers.get('accept')?.includes('text/html')) {
    const page = '<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="refresh" content="2"><title>Iniciando · NxBarber</title><main><h1>O NxBarber está iniciando</h1><p>Esta página será atualizada automaticamente.</p></main></html>';
    return new Response(page,{status:503,headers:{...headers,'content-type':'text/html; charset=utf-8'}});
  }
  return Response.json({app:'nxbarber',status:'starting',error:'O NxBarber está iniciando. Tente novamente em instantes.'},{status:503,headers});
}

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
      if (env?.starting && (pathname === '/healthz' || pathname.startsWith('/api/'))) return startingResponse(request,false);
      if (pathname === '/healthz' && request.method === 'GET') return Response.json({status:'ok',app:'nxbarber',...(demoOnly ? {mode:'demo'} : {})});
      if (pathname.startsWith('/api/')) return handleApi ? handleApi(request, env) : notFound();
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, {status:405});
      if (pathname === '/index.html') return new Response(null,{status:301,headers:{location:'/'}});
      const page = pathname.replace(/\/+$/,'') || '/';
      const adminPage = page === '/administracao';
      const adminUnavailable = adminPage && !env?.admin?.enabled;
      const confirmationPage = ['/confirmar-email','/recuperar-senha','/confirmar-alteracao'].includes(page);
      const accountPage = page === '/cadastro' || page === '/painel';
      if (pathname === '/admin.html') return notFound();
      const isPage = !pathname.split('/').at(-1).includes('.');
      if (isPage && !appPages.has(page) && !/^\/b\/[a-z0-9-]+$/.test(page)) return notFound();
      if (env?.starting && isPage && !demoPages.has(page)) return startingResponse(request,true);
      if (demoOnly && isPage) {
        if (page === '/painel' || page === '/cadastro') {
          return new Response(null,{status:302,headers:{location:'/demo','cache-control':'no-store'}});
        }
        if (!demoPages.has(page)) return notFound();
      }
      const asset = await getAsset(adminPage ? '/admin.html' : isPage ? '/index.html' : pathname);
      if (!asset) return notFound();
      let body = asset.body;
      if (adminUnavailable && request.method === 'GET') {
        body = body.toString().replace('<div id="admin-root" aria-busy="true"></div>',
          '<main class="account-layout"><div class="account-card"><h1>Administração temporariamente indisponível.</h1><p>Tente acessar novamente mais tarde.</p><a class="text-link" href="/">Voltar ao início</a></div></main>')
          .replace('<script type="module" src="/admin.js"></script>', '');
      } else if (accountPage && request.method === 'GET') {
        body = body.toString().replace('<div id="app"></div>', () => '<div id="app">' + accountEntry(page === '/cadastro', '', true) + '</div>');
      } else if (page === '/' && request.method === 'GET') {
        body = body.toString().replace('</head>', homeHead + '</head>')
          .replace('src="/app.js"', 'src="/home.js"')
          .replace('<div id="app"></div>', () => '<div id="app">' + landing(demoOnly) + '</div>');
        if (demoOnly) body = body.replace('<html lang="pt-BR">','<html lang="pt-BR" data-demo-only>');
      }
      return new Response(request.method === 'HEAD' ? null : body, {
        status:adminUnavailable ? 503 : 200,
        headers: {
          ...security,
          ...(demoOnly || (appPages.has(page) && page !== '/') || page === '/b/estudio-nx' ? { 'x-robots-tag':'noindex' } : {}),
          ...(adminPage || accountPage || confirmationPage ? { 'content-security-policy':security['content-security-policy'] + "; frame-ancestors 'none'" } : {}),
          ...(confirmationPage ? { 'referrer-policy':'no-referrer' } : {}),
          'content-type': asset.type,
          'cache-control': adminPage || confirmationPage ? 'no-store' : isPage || demoOnly || env?.local ? 'no-cache' : 'public, max-age=300'
        }
      });
    }
  };
}
