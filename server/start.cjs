const { createServer } = require('node:http');

module.exports = function start() {
  const local = process.argv.includes('--dev');
  const port = Number(process.env.NXBARBER_PORT || (local ? 3000 : process.env.PORT || 8080));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta HTTP inválida.');

  const publicUrl = new URL(local ? 'http://localhost:' + port : process.env.NXBARBER_PUBLIC_URL || 'https://nxbarber.discloud.app');
  if (!local && (publicUrl.protocol !== 'https:' || publicUrl.username || publicUrl.password || publicUrl.pathname !== '/' || publicUrl.search || publicUrl.hash)) {
    throw new Error('NXBARBER_PUBLIC_URL deve ser a origem HTTPS do site.');
  }
  let services;
  const handler = import('./http-handler.mjs').then(({createRequestHandler}) =>
    createRequestHandler({local,port,publicUrl,getServices:() => services}));
  const server = createServer(async (req,res) => {
    try {
      await (await handler)(req,res);
    } catch (error) {
      console.error('Falha no servidor HTTP',error?.code || error?.name);
      if (!res.headersSent) res.writeHead(500);
      res.end();
    }
  });

  server.listen(port,local ? '127.0.0.1' : '0.0.0.0',async () => {
    console.log(local ? 'NxBarber local: http://localhost:' + port : 'NxBarber escutando na porta ' + port);
    try {
      await handler;
      const { initializeServices } = await import('./application.mjs');
      services = await initializeServices({local,publicUrl});
      console.log('NxBarber pronto para receber requisições.');
    } catch (error) {
      console.error('Falha na inicialização do NxBarber:',error.message);
      process.exit(1);
    }
  });
  return server;
};
