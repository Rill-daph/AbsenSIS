// Seed: status_kehadiran + admin (selalu). Tambahkan --demo untuk data contoh lengkap.
import crypto from 'node:crypto';
import { muatDotEnv, muatKonfigurasi } from '../src/config.js';
import { buatDbPg } from '../src/db.js';
import { buatStorageLokal } from '../src/storage.js';
import { seedDasar, seedDemo } from '../src/seed.js';
import { tanggalWIB } from '../src/util.js';

muatDotEnv();
const cfg = muatKonfigurasi();
const url = process.env.DATABASE_URL_DIRECT || cfg.databaseUrl;
if (!url) { console.error('DATABASE_URL belum diisi (lihat .env.example).'); process.exit(1); }

const db = await buatDbPg(url);
try {
  const r = await seedDasar(db, { adminUsername: process.env.SEED_ADMIN_USERNAME || 'admin', adminPassword: process.env.SEED_ADMIN_PASSWORD });
  console.log(`status_kehadiran: OK (H, I, S, A)`);
  console.log(r.adminDibuat ? `Admin dibuat: username "${r.adminUsername}"` : `Admin "${r.adminUsername}" sudah ada (tidak diubah)`);
  if (process.argv.includes('--demo')) {
    const sandi = process.env.SEED_DEMO_PASSWORD || crypto.randomBytes(9).toString('base64url');
    const ringkas = await seedDemo({ db, storage: buatStorageLokal(cfg.storageDir) }, { sandi, hariIni: tanggalWIB(new Date()) });
    console.log('Data demo:', ringkas);
    console.log(`Akun demo (sandi: ${sandi}) -> guru1, guru2, guru3, dan siswa dengan username = NIS (2026001 ... 2026010)`);
    console.log('Catatan: akun yang sudah ada tidak diubah sandinya.');
  }
} catch (e) {
  console.error('Seed gagal:', e.message);
  process.exitCode = 1;
} finally {
  await db.close();
}
