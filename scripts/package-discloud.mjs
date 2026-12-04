import { readFile, readdir, lstat, mkdir, writeFile } from 'node:fs/promises';
import { crc32, deflateRawSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const demoOnly = process.argv.includes('--demo');
const config = await readFile(join(projectRoot, 'discloud.config'), 'utf8');
const subdomain = config.match(/^ID=([a-z0-9]+(?:-[a-z0-9]+)*)\r?$/m)?.[1];
if (!subdomain) throw new Error('Defina ID no discloud.config com o identificador do subdomínio.');

const files = [];
async function collect(relative) {
  const absolute = join(projectRoot, relative);
  const metadata = await lstat(absolute);
  if (metadata.isSymbolicLink()) throw new Error('Link simbólico no pacote: ' + relative);
  if (metadata.isDirectory()) {
    for (const name of (await readdir(absolute)).sort()) await collect(relative + '/' + name);
  } else if (metadata.isFile()) {
    let body = await readFile(absolute);
    if (relative === 'package.json') {
      const manifest = JSON.parse(body);
      manifest.scripts = {start:demoOnly ? 'node server/demo.mjs' : manifest.scripts.start};
      delete manifest.devDependencies;
      if (demoOnly) delete manifest.dependencies;
      body = Buffer.from(JSON.stringify(manifest,null,2) + '\n');
    } else if (demoOnly && relative === 'discloud.config') {
      body = Buffer.from(config.replace(/^NAME=.*$/m,'NAME=NxBarber Demo')
        .replace(/^ID=.*$/m,'ID=nxbarber').replace(/^MAIN=.*$/m,'MAIN=server/demo.mjs'));
    } else if (demoOnly && relative === 'public/index.html') {
      body = Buffer.from(body.toString('utf8').replace('<html lang="pt-BR">','<html lang="pt-BR" data-demo-only>'));
    }
    files.push({ name:relative, body, modified:metadata.mtime });
  }
}
const serverFiles = demoOnly ? ['server/demo.mjs','server/site.mjs'] : ['server','drizzle'];
for (const entry of ['public',...serverFiles,'package.json',...(demoOnly ? [] : ['package-lock.json']),'discloud.config']) await collect(entry);

const entries = [];
const directory = [];
let offset = 0;
for (const file of files) {
  const name = Buffer.from(file.name,'utf8');
  const compressed = deflateRawSync(file.body);
  const date = file.modified;
  const header = Buffer.alloc(30);
  header.writeUInt32LE(0x04034b50,0);
  header.writeUInt16LE(20,4);
  header.writeUInt16LE(0x0800,6);
  header.writeUInt16LE(8,8);
  header.writeUInt16LE((date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),10);
  header.writeUInt16LE(((date.getFullYear()-1980) << 9) | ((date.getMonth()+1) << 5) | date.getDate(),12);
  header.writeUInt32LE(crc32(file.body),14);
  header.writeUInt32LE(compressed.length,18);
  header.writeUInt32LE(file.body.length,22);
  header.writeUInt16LE(name.length,26);
  entries.push(header,name,compressed);

  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50,0);
  central.writeUInt16LE(20,4);
  header.copy(central,6,4);
  central.writeUInt32LE(offset,42);
  directory.push(central,name);
  offset += header.length + name.length + compressed.length;
}

const centralDirectory = Buffer.concat(directory);
const end = Buffer.alloc(22);
end.writeUInt32LE(0x06054b50,0);
end.writeUInt16LE(files.length,8);
end.writeUInt16LE(files.length,10);
end.writeUInt32LE(centralDirectory.length,12);
end.writeUInt32LE(offset,16);
const releases = join(projectRoot,'releases');
const output = join(releases,demoOnly ? 'nxbarber-demo-discloud.zip' : 'nxbarber-discloud.zip');
await mkdir(releases,{recursive:true});
await writeFile(output,Buffer.concat([...entries,centralDirectory,end]));
console.log('ZIP gerado: ' + output);
