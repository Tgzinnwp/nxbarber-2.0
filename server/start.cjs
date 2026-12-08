const { createServer } = require('node:http');

async function loadApplication(options) {
  const { createRequestHandler } = await import('./application.mjs');
  return createRequestHandler(options);
}

module.exports = function start() {
  const local = process.argv.includes('--dev');
  const port = Number(process.env.NXBARBER_PORT || (local ? 3000 : process.env.PORT || 8080));
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Porta HTTP inválida.');

  let handleRequest;
  const server = createServer((req,res) => {
    if (handleRequest) return handleRequest(req,res);
    res.writeHead(503,{
      'content-type':'application/json; charset=utf-8',
      'cache-control':'no-store',
      'retry-after':'2'
    });
    res.end(JSON.stringify({app:'nxbarber',status:'starting',error:'O NxBarber está iniciando. Tente novamente em instantes.'}));
  });

  server.listen(port,local ? '127.0.0.1' : '0.0.0.0',async () => {
    console.log(local ? 'NxBarber local: http://localhost:' + port : 'NxBarber escutando na porta ' + port);
    try {
      handleRequest = await loadApplication({local,port});
      console.log('NxBarber pronto para receber requisições.');
    } catch (error) {
      console.error('Falha na inicialização do NxBarber:',error.message);
      process.exit(1);
    }
  });
  return server;
};
