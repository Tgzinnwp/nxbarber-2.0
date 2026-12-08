import { openDatabase } from '../server/database.mjs';

const db = await openDatabase({...process.env,NXBARBER_RUN_MIGRATIONS:'1',NXBARBER_TENANT_RLS:'0'});
await db.close();
console.log('Migrações NxBarber aplicadas.');
