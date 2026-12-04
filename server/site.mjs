import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const mimeTypes = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml',
  '.webp':'image/webp', '.ttf':'font/ttf', '.woff2':'font/woff2', '.txt':'text/plain; charset=utf-8'
};
const publicRoot = resolve(fileURLToPath(new URL('../public/',import.meta.url)));
const demoPages = new Set(['/','/demo','/b/estudio-nx']);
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
      const adminPage = pathname === '/administracao' || pathname === '/administracao/';
      const confirmationPage = pathname === '/confirmar-email' || pathname === '/confirmar-email/';
      if ((adminPage && !env?.admin?.enabled) || pathname === '/admin.html') return notFound();
      const isPage = !pathname.split('/').at(-1).includes('.');
      if (demoOnly && isPage) {
        const page = pathname.replace(/\/+$/,'') || '/';
        if (page === '/painel' || page === '/cadastro') {
          return new Response(null,{status:302,headers:{location:'/demo','cache-control':'no-store'}});
        }
        if (!demoPages.has(page)) return notFound();
      }
      const asset = await getAsset(adminPage ? '/admin.html' : isPage ? '/index.html' : pathname);
      if (!asset) return notFound();
      return new Response(request.method === 'HEAD' ? null : asset.body, {
        headers: {
          ...security,
          ...(adminPage ? { 'content-security-policy':security['content-security-policy'] + "; frame-ancestors 'none'" } : {}),
          ...(confirmationPage ? { 'referrer-policy':'no-referrer' } : {}),
          'content-type': asset.type,
          'cache-control': adminPage || confirmationPage ? 'no-store' : isPage || demoOnly || env?.local ? 'no-cache' : 'public, max-age=300'
        }
      });
    }
  };
}
