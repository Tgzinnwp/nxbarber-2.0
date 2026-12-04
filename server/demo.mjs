import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createSite, readPublicAsset } from './site.mjs';

const port = Number(process.env.PORT || 8080);
if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta HTTP inválida.');

const site = createSite(readPublicAsset,{demoOnly:true});
const server = createServer(async (req,res)=>{
  try {
    const request = new Request(new URL(req.url,'http://localhost'),{method:req.method});
    const response = await site.fetch(request);
    res.writeHead(response.status,Object.fromEntries(response.headers));
    if (response.body) await pipeline(Readable.fromWeb(response.body),res);
    else res.end();
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

server.listen(port,'0.0.0.0',()=>console.log('NxBarber Demo escutando na porta ' + port));
