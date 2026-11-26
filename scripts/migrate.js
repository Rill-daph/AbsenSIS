// Menjalankan db/schema_postgresql_neon.sql ke database. Gunakan koneksi DIRECT Neon bila ada.
//   node scripts/migrate.js                 -> skema + data awal + data contoh bawaan berkas SQL
//   node scripts/migrate.js --tanpa-contoh  -> skema + status_kehadiran + view saja (disarankan)
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { muatDotEnv } from '../src/config.js';
import { buatDbPg } from '../src/db.js';
import { siapkanSql } from '../src/sql-util.js';

muatDotEnv();
const url = process.env.DATABASE_URL_DIRECT || process.env.DATABASE_URL;
if (!url) { console.error('DATABASE_URL belum diisi (lihat .env.example).'); process.exit(1); }

const tanpaContoh = process.argv.includes('--tanpa-contoh');
const berkas = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../db/schema_postgresql_neon.sql');
const sql = siapkanSql(fs.readFileSync(berkas, 'utf8'), { tanpaContoh });
const db = await buatDbPg(url);
try {
  await db.query(sql);
  console.log('Skema berhasil dipasang.' + (tanpaContoh ? '' : ' (termasuk data contoh bawaan berkas SQL)'));
} catch (e) {
  if (e.code === '42P07') console.error('Tabel sudah ada. Skema tampaknya sudah terpasang sebelumnya; lewati langkah ini.');
  else console.error('Gagal memasang skema:', e.message);
  process.exitCode = 1;
} finally {
  await db.close();
}
