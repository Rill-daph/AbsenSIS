import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { buatDbSqlite, skemaSqliteDariPg } from './sqlite-db.js';
import { buatDbPg } from '../src/db.js';
import { buatStorageLokal } from '../src/storage.js';
import { muatKonfigurasi } from '../src/config.js';
import { seedDasar } from '../src/seed.js';
import { hashSandi } from '../src/security.js';
import { siapkanSql } from '../src/sql-util.js';

const akar = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const skemaPg = fs.readFileSync(path.join(akar, 'db/schema_postgresql_neon.sql'), 'utf8');

export const SANDI = 'rahasia123';
export const WAKTU_UJI = new Date('2026-09-17T03:00:00Z'); // Kamis 17 Sep 2026, 10:00 WIB

/**
 * Membuat lingkungan uji yang bersih.
 *  - Default: SQLite in-memory (skema diturunkan dari berkas SQL PostgreSQL).
 *  - Bila TEST_DATABASE_URL diisi: PostgreSQL/Neon asli pada schema sementara.
 */
export async function buatEnv({ sekarang = WAKTU_UJI, konfig = {} } = {}) {
  let db, bersihkanDb = async () => {};
  if (process.env.TEST_DATABASE_URL) {
    const nama = 'uji_' + crypto.randomBytes(5).toString('hex');
    const admin = await buatDbPg(process.env.TEST_DATABASE_URL);
    await admin.query(`CREATE SCHEMA ${nama}`);
    db = await buatDbPg(process.env.TEST_DATABASE_URL, { schema: nama });
    await db.query(siapkanSql(skemaPg, { tanpaContoh: true }));
    bersihkanDb = async () => { await db.close(); await admin.query(`DROP SCHEMA ${nama} CASCADE`); await admin.close(); };
  } else {
    db = buatDbSqlite(skemaSqliteDariPg(skemaPg));
    bersihkanDb = () => db.close();
  }
  const dirStorage = fs.mkdtempSync(path.join(os.tmpdir(), 'absensi-uji-'));
  const storage = buatStorageLokal(dirStorage);
  const config = { ...muatKonfigurasi({ AUTH_SECRET: 'x'.repeat(48), NODE_ENV: 'test' }), storageDir: dirStorage, ...konfig };
  const env = {
    db, storage, config, dirStorage,
    waktu: sekarang,
    ctx: { db, storage, config, now: () => env.waktu },
    async tutup() { await bersihkanDb(); fs.rmSync(dirStorage, { recursive: true, force: true }); },
  };
  return env;
}

/** Data dasar mirip contoh di berkas SQL: 1 guru, 3 siswa, 1 mapel, 3 sesi (14-16 Sep), admin, dan akun. */
export async function isiDasar(env) {
  const { db } = env;
  await seedDasar(db, { adminUsername: 'admin', adminPassword: SANDI }).catch(() => {});
  const hash = await hashSandi(SANDI);
  const g1 = (await db.query("INSERT INTO guru (nip, nama_guru) VALUES ('198001012005011001','Budi Santoso') RETURNING id_guru"))[0].id_guru;
  const g2 = (await db.query("INSERT INTO guru (nip, nama_guru) VALUES ('198505152010012002','Sari Wulandari') RETURNING id_guru"))[0].id_guru;
  const s = [];
  for (const [nis, nama, jk] of [['2026001', 'Adi Pratama', 'L'], ['2026002', 'Bunga Lestari', 'P'], ['2026003', 'Citra Dewi', 'P']]) {
    s.push((await db.query('INSERT INTO siswa (nis, nama_siswa, jenis_kelamin) VALUES ($1,$2,$3) RETURNING id_siswa', [nis, nama, jk]))[0].id_siswa);
  }
  const m1 = (await db.query("INSERT INTO mata_pelajaran (nama_mapel, id_guru) VALUES ('Matematika',$1) RETURNING id_mapel", [g1]))[0].id_mapel;
  const m2 = (await db.query("INSERT INTO mata_pelajaran (nama_mapel, id_guru) VALUES ('Bahasa Indonesia',$1) RETURNING id_mapel", [g2]))[0].id_mapel;
  const sesi = [];
  for (const [t, topik] of [['2026-09-14', 'Aljabar dasar'], ['2026-09-15', 'Persamaan linear'], ['2026-09-16', 'Pertidaksamaan']]) {
    sesi.push((await db.query("INSERT INTO sesi_pertemuan (id_mapel, tanggal, jam_mulai, jam_selesai, topik) VALUES ($1,$2,'07:00:00','08:30:00',$3) RETURNING id_sesi", [m1, t, topik]))[0].id_sesi);
  }
  await db.query("INSERT INTO pengguna (username, password_hash, peran, id_guru) VALUES ('budi',$1,'guru',$2)", [hash, g1]);
  await db.query("INSERT INTO pengguna (username, password_hash, peran, id_guru) VALUES ('sari',$1,'guru',$2)", [hash, g2]);
  const nis = ['2026001', '2026002', '2026003'];
  for (let i = 0; i < 3; i++) await db.query("INSERT INTO pengguna (username, password_hash, peran, id_siswa) VALUES ($1,$2,'siswa',$3)", [nis[i], hash, s[i]]);
  const admin = (await db.query("SELECT id_pengguna FROM pengguna WHERE username='admin'"))[0];
  return { g1, g2, siswa: s, m1, m2, sesi, idAdmin: admin.id_pengguna };
}

/** Sisipkan surat langsung ke DB (melewati API) untuk menyiapkan skenario uji. */
export async function sisipSurat(db, { idSiswa, jenis = 'sakit', mulai, selesai, status = 'menunggu', idVerif = null, path }) {
  const p = path ?? `surat/uji/${Math.random().toString(16).slice(2)}.pdf`;
  const r = await db.query(
    `INSERT INTO surat_izin (id_siswa, jenis_izin, tanggal_mulai, tanggal_selesai, alasan, nama_file_asli, path_file, tipe_mime, ukuran_byte, status_verifikasi, diverifikasi_oleh, diverifikasi_pada)
     VALUES ($1,$2,$3,$4,'Alasan uji','s.pdf',$5,'application/pdf',1000,$6,$7,$8) RETURNING id_surat`,
    [idSiswa, jenis, mulai, selesai, p, status, status === 'menunggu' ? null : idVerif, status === 'menunggu' ? null : new Date().toISOString()]);
  return r[0].id_surat;
}
