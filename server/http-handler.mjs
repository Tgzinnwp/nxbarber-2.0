import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createSite, readPublicAsset } from './site.mjs';
import { ApiError, send } from './responses.mjs';
import { createClientSource } from './client-source.mjs';

export function createRequestHandler({local,port,publicUrl,getServices}) {
  const clientSource = createClientSource(local ? undefined : process.env.NXBARBER_TRUSTED_PROXIES);

  const site = createSite(readPublicAsset,{handleApi:(request,env) => env.handleApi(request,env)});
  return async function handleRequest(req,res) {
    const headers = new Headers(req.headers);
    const devHost = headers.get('host');
    if (local && devHost !== '127.0.0.1:' + port && devHost !== 'localhost:' + port) {
      res.writeHead(403).end();
      return;
    }
    const options = {method:req.method,headers};
    try {
      const origin = local ? 'http://' + devHost : publicUrl.origin;
      const url = new URL(origin + req.url);
      const limit = url.pathname === '/api/gallery/upload' ? 4200000 : url.pathname === '/api/stripe/webhook' ? 1048576 : 32768;
      let response;
      if (Number(headers.get('content-length')) > limit) {
        response = send({error:'O conteúdo enviado excede o tamanho permitido.'},413);
      } else {
        if (!['GET','HEAD'].includes(req.method)) {
          let size = 0;
          options.body = Readable.toWeb(req).pipeThrough(new TransformStream({
            transform(chunk, controller) {
              size += chunk.byteLength;
              if (size > limit) throw new ApiError('O conteúdo enviado excede o tamanho permitido.',413);
              controller.enqueue(chunk);
            }
          }));
          options.duplex = 'half';
        }
        const source = clientSource(req.socket.remoteAddress,headers.get('x-forwarded-for'));
        const services = getServices();
        response = await site.fetch(new Request(url,options),{...services,starting:!services,local,source});
      }
      res.writeHead(response.status,Object.fromEntries(response.headers));
      if (response.body) await pipeline(Readable.fromWeb(response.body),res);
      else res.end();
    } catch (error) {
      console.error('Falha ao processar a requisição',error?.name,error?.code);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  };
}
