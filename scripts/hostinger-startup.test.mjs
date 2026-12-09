import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rmdir } from 'node:fs/promises';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { test } from 'node:test';

const moduleUrl = source => 'data:text/javascript,' + encodeURIComponent(source);

test('a entrada do hPanel atende HTTP enquanto o banco inicia e libera a aplicação quando pronta', {timeout:30000}, async t => {
  const probe = createServer();
  probe.listen(0,'127.0.0.1');
  await once(probe,'listening');
  const {port} = probe.address();
  await new Promise(resolve => probe.close(resolve));
  const directory = await mkdtemp(join(tmpdir(),'nxbarber-startup-'));
  const databaseModule = moduleUrl(`
    import { testDatabase } from ${JSON.stringify(new URL('./test-database.mjs',import.meta.url).href)};
    export async function openDatabase() {
      const resume = new Promise(resolve => process.once('message',resolve));
      process.send({state:'database-pending',listenMs:globalThis.listenMs});
      await resume;
      return testDatabase();
    }`);
  const preload = moduleUrl(`
    import { registerHooks } from 'node:module';
    import { Server } from 'node:http';
    const started = performance.now();
    const listen = Server.prototype.listen;
    Server.prototype.listen = function (...args) {
      globalThis.listenMs = performance.now() - started;
      return listen.apply(this,args);
    };
    registerHooks({resolve(id,context,next) {
      if (id === './database.mjs' && context.parentURL?.endsWith('/server/application.mjs'))
        return {shortCircuit:true,url:${JSON.stringify(databaseModule)}};
      return next(id,context);
    }});`);
  const child = fork(new URL('../hostinger.cjs',import.meta.url),[],{
    execArgv:['--import',preload],silent:true,
    env:{SystemRoot:process.env.SystemRoot || '',PATH:process.env.PATH,PORT:String(port),
      NXBARBER_PUBLIC_URL:'https://nxbarber.example',NXBARBER_DATA_DIR:directory}
  });
  const exited = once(child,'exit');
  t.after(async () => {
    child.kill();
    await exited;
    await rmdir(join(directory,'photos')).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rmdir(directory);
  });
  const [message] = await Promise.race([once(child,'message'),exited]);
  assert.equal(message?.state,'database-pending');
  assert.ok(message.listenMs < 3000,'A entrada deve chamar listen() dentro de três segundos.');
  const request = (path,timeout=2000) => fetch('http://127.0.0.1:' + port + path,{signal:AbortSignal.timeout(timeout)});
  const pending = await request('/healthz');
  assert.equal(pending.status,503);
  assert.equal(pending.headers.get('cache-control'),'no-store');
  assert.equal((await pending.json()).status,'starting');
  const navigation = path => fetch('http://127.0.0.1:' + port + path,{headers:{accept:'text/html'}});
  const home = await navigation('/');
  assert.equal(home.status,200);
  assert.match(await home.text(),/id="hero-heading"/);
  for (const path of ['/demo','/b/estudio-nx','/home.js','/styles.css']) {
    const response = await request(path);
    assert.equal(response.status,200,path);
    await response.arrayBuffer();
  }
  const login = await navigation('/administracao');
  assert.equal(login.status,503);
  assert.match(login.headers.get('content-type'),/text\/html/);
  assert.match(await login.text(),/<meta http-equiv="refresh" content="2">/);
  assert.equal((await (await navigation('/api/admin/session')).json()).status,'starting');
  await delay(3100);
  assert.equal((await request('/api/session')).status,503);
  child.send('resume');
  for (let i=0; i<100; i++) {
    const health = await request('/healthz',10000);
    if (health.status === 200) {
      assert.deepEqual(await health.json(),{status:'ok',app:'nxbarber'});
      assert.equal((await (await request('/api/session')).json()).authenticated,false);
      return;
    }
    assert.equal(health.status,503);
    await health.arrayBuffer();
    await delay(100);
  }
  assert.fail('O servidor não ficou pronto após a liberação do banco.');
});
