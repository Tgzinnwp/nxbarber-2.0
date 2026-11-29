import { handleApi } from './api.mjs';

export const mimeTypes = {
  '.html':'text/html; charset=utf-8', '.js':'text/javascript; charset=utf-8',
  '.css':'text/css; charset=utf-8', '.svg':'image/svg+xml',
  '.webp':'image/webp', '.ttf':'font/ttf', '.woff2':'font/woff2', '.txt':'text/plain; charset=utf-8'
};
const security = {
  'x-content-type-options':'nosniff',
  'referrer-policy':'strict-origin-when-cross-origin',
  'content-security-policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; object-src 'none'; base-uri 'self'; form-action 'self'"
};

export function createSite(getAsset) {
  return {
    async fetch(request, env) {
      const pathname = new URL(request.url).pathname;
      if (pathname === '/healthz' && request.method === 'GET') return Response.json({status:'ok',app:'nxbarber'});
      if (pathname.startsWith('/api/')) return handleApi(request, env);
      if (request.method !== 'GET' && request.method !== 'HEAD') return new Response(null, {status:405});
      const adminPage = pathname === '/administracao' || pathname === '/administracao/';
      if ((adminPage && !env?.admin?.enabled) || pathname === '/admin.html') return new Response('Arquivo não encontrado.', {status:404});
      const isPage = !pathname.split('/').at(-1).includes('.');
      const asset = await getAsset(adminPage ? '/admin.html' : isPage ? '/index.html' : pathname);
      if (!asset) return new Response('Arquivo não encontrado.', {status:404});
      return new Response(request.method === 'HEAD' ? null : asset.body, {
        headers: {
          ...security,
          ...(adminPage ? { 'content-security-policy':security['content-security-policy'] + "; frame-ancestors 'none'" } : {}),
          'content-type': asset.type,
          'cache-control': adminPage ? 'no-store' : isPage || env.local ? 'no-cache' : 'public, max-age=300'
        }
      });
    }
  };
}
