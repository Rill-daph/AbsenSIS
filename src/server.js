import http from 'node:http';
import { muatDotEnv, muatKonfigurasi, validasiKonfigurasi } from './config.js';
import { buatDbPg } from './db.js';
import { buatStorageLokal } from './storage.js';
import { buatHandler } from './app.js';
import { semuaRute } from './routes/index.js';

muatDotEnv();
const config = muatKonfigurasi();
try { validasiKonfigurasi(config); } catch (e) { console.error(e.message); process.exit(1); }

const db = await buatDbPg(config.databaseUrl);
const ctx = { db, config, storage: buatStorageLokal(config.storageDir), now: () => new Date() };
const server = http.createServer(buatHandler(ctx, semuaRute()));
server.requestTimeout = 60_000;
server.listen(config.port, () => console.log(`Absensi Kelas berjalan di http://localhost:${config.port}`));

const berhenti = () => server.close(async () => { await db.close(); process.exit(0); });
process.on('SIGTERM', berhenti);
process.on('SIGINT', berhenti);
