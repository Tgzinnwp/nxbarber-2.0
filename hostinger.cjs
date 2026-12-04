const path = require('node:path');
const { homedir } = require('node:os');
const { mkdirSync } = require('node:fs');

if (!process.env.NXBARBER_PUBLIC_URL?.trim()) {
  throw new Error('Defina NXBARBER_PUBLIC_URL com a origem HTTPS do NxBarber no hPanel.');
}

const configured = process.env.NXBARBER_DATA_DIR || '';
const directory = configured.startsWith('~/') ? path.join(homedir(), configured.slice(2)) : configured;
if (!path.isAbsolute(directory)) {
  throw new Error('Defina NXBARBER_DATA_DIR com ~/nxbarber-data ou o caminho absoluto da pasta persistente.');
}
const absolute = path.resolve(directory);
const relative = path.relative(__dirname, absolute);
const outsideProject = relative === '..' || relative.startsWith('..' + path.sep) || path.isAbsolute(relative);
if (!outsideProject || absolute.split(path.sep).some(part => ['hbuilds', 'public_html'].includes(part))) {
  throw new Error('Use uma pasta de dados privada fora do projeto, de hbuilds e de public_html.');
}

mkdirSync(absolute, { recursive: true, mode: 0o700 });
process.env.NXBARBER_DATA_DIR = absolute;
process.env.NXBARBER_PORT = process.env.PORT || '3000';
import('./server/index.mjs').catch(error => {
  console.error(error);
  process.exit(1);
});
