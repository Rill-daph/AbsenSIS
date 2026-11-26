import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buatEnv, isiDasar, SANDI } from './helpers.js';
import { hashSandi, cocokSandi, tandatangani, periksaToken, PembatasLaju, tokenCsrf, csrfValid } from '../src/security.js';
import { seedDasar, seedDemo } from '../src/seed.js';
import { siapkanSql } from '../src/sql-util.js';
import { parseMultipart } from '../src/multipart.js';
import * as U from '../src/util.js';

test('tahap 1: skema memuat 8 tabel dan status_kehadiran 1..4', async () => {
  const env = await buatEnv();
  const tabel = (await env.db.query("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).map((r) => r.name).sort();
  assert.deepEqual(tabel, ['absensi', 'guru', 'mata_pelajaran', 'pengguna', 'sesi_pertemuan', 'siswa', 'status_kehadiran', 'surat_izin']);
  const st = await env.db.query('SELECT id_status, kode FROM status_kehadiran ORDER BY id_status');
  assert.deepEqual(st.map((s) => s.kode), ['H', 'I', 'S', 'A']);
  await env.tutup();
});

test('tahap 1: seed dasar idempoten, hash sandi tidak polos', async () => {
  const env = await buatEnv();
  await env.db.query('DELETE FROM status_kehadiran');
  const a = await seedDasar(env.db, { adminPassword: 'sandiadmin1' });
  const b = await seedDasar(env.db, { adminPassword: 'sandiadmin1' });
  assert.equal(a.adminDibuat, true);
  assert.equal(b.adminDibuat, false);
  const p = await env.db.query("SELECT * FROM pengguna WHERE peran='admin'");
  assert.equal(p.length, 1);
  assert.notEqual(p[0].password_hash, 'sandiadmin1');
  assert.ok(await cocokSandi('sandiadmin1', p[0].password_hash));
  await assert.rejects(seedDasar(env.db, { adminUsername: 'x', adminPassword: 'pendek' }), /minimal 8/);
  await env.tutup();
});

test('tahap 1: seed demo idempoten dan konsisten dengan constraint', async () => {
  const env = await buatEnv();
  await seedDasar(env.db, { adminPassword: SANDI }).catch(() => {});
  const a = await seedDemo(env, { sandi: SANDI, hariIni: '2026-09-17' });
  const hitung = async () => (await env.db.query('SELECT (SELECT COUNT(*) FROM sesi_pertemuan) sesi, (SELECT COUNT(*) FROM absensi) abs, (SELECT COUNT(*) FROM pengguna) peng, (SELECT COUNT(*) FROM surat_izin) surat'))[0];
  const h1 = await hitung();
  await seedDemo(env, { sandi: SANDI, hariIni: '2026-09-17' });
  const h2 = await hitung();
  assert.deepEqual(h1, h2, 'seed kedua tidak boleh menambah data');
  assert.ok(h1.sesi > 20 && h1.abs > 100 && h1.surat === 1);
  assert.equal(a.guru, 3);
  const berkas = (await env.db.query('SELECT path_file FROM surat_izin'))[0].path_file;
  assert.ok(await env.storage.exists(berkas));
  await env.tutup();
});

test('tahap 1: migrate --tanpa-contoh membuang data contoh tetapi mempertahankan skema, status, dan view', () => {
  const sql = fs.readFileSync(new URL('../db/schema_postgresql_neon.sql', import.meta.url), 'utf8');
  const bersih = siapkanSql(sql, { tanpaContoh: true });
  assert.match(bersih, /CREATE TABLE absensi/);
  assert.match(bersih, /INSERT INTO status_kehadiran/);
  assert.match(bersih, /CREATE OR REPLACE VIEW v_rekap_kehadiran_bulanan/);
  assert.doesNotMatch(bersih, /Budi Santoso|Adi Pratama|surat_dokter\.pdf/);
  assert.match(bersih.trim(), /COMMIT;$/);
  const penuh = siapkanSql(sql, { tanpaContoh: false });
  assert.match(penuh, /Budi Santoso/);
  assert.doesNotMatch(penuh, /SELECT \* FROM v_rekap/);
});

test('keamanan: hash scrypt, token bertanda tangan, CSRF, pembatas laju', async () => {
  const h = await hashSandi('abc12345');
  assert.ok(h.length < 255 && h.startsWith('scrypt$'));
  assert.ok(await cocokSandi('abc12345', h));
  assert.equal(await cocokSandi('salah', h), false);
  assert.equal(await cocokSandi('x', 'bukan-hash'), false);
  const t = tandatangani('rahasia', { u: 1, exp: 2000 });
  assert.equal(periksaToken('rahasia', t, 1000).u, 1);
  assert.equal(periksaToken('rahasia', t, 3000), null, 'kedaluwarsa');
  assert.equal(periksaToken('lain', t, 1000), null, 'rahasia berbeda');
  assert.equal(periksaToken('rahasia', t.replace(/^./, 'X'), 1000), null, 'dimodifikasi');
  assert.ok(csrfValid('s', 'nonce', tokenCsrf('s', 'nonce')));
  assert.equal(csrfValid('s', 'nonce2', tokenCsrf('s', 'nonce')), false);
  const p = new PembatasLaju({ maks: 2, jendelaMs: 1000 });
  p.gagal('k', 0); p.gagal('k', 1);
  assert.ok(p.diblokir('k', 2) > 0);
  assert.equal(p.diblokir('k', 2000), 0, 'terbuka lagi setelah jendela');
});

test('util: tanggal WIB, rentang bulan, validasi', () => {
  assert.equal(U.tanggalWIB(new Date('2026-09-16T20:00:00Z')), '2026-09-17', 'UTC 20:00 sudah hari berikutnya di WIB');
  assert.equal(U.tambahHari('2026-09-30', 1), '2026-10-01');
  assert.equal(U.selisihHari('2026-09-10', '2026-09-17'), 7);
  assert.deepEqual(U.rentangBulan('2026-12'), ['2026-12-01', '2027-01-01']);
  assert.equal(U.isTanggal('2026-02-30'), false);
  assert.equal(U.normJam('7:00'), null);
  assert.equal(U.normJam('07:05'), '07:05:00');
  assert.equal(U.keISO('2026-09-17 03:00:00'), '2026-09-17T03:00:00.000Z');
  assert.throws(() => U.wajibId('1; DROP TABLE'), /tidak valid/);
  assert.throws(() => U.wajibId('99999999999'), /tidak valid/);
  assert.equal(U.html`<b>${'<script>'}</b>`.toString(), '<b>&lt;script&gt;</b>');
});

test('multipart: field teks dan berkas biner dibaca utuh', () => {
  const b = '----x123';
  const bin = Buffer.from([0x25, 0x50, 0x44, 0x46, 0x0d, 0x0a, 0xff, 0x00]);
  const body = Buffer.concat([
    Buffer.from(`--${b}\r\nContent-Disposition: form-data; name="alasan"\r\n\r\nDemam\r\n--${b}\r\nContent-Disposition: form-data; name="berkas"; filename="s.pdf"\r\nContent-Type: application/pdf\r\n\r\n`),
    bin, Buffer.from(`\r\n--${b}--\r\n`),
  ]);
  const r = parseMultipart(body, `multipart/form-data; boundary=${b}`);
  assert.equal(r.fields.alasan, 'Demam');
  assert.equal(r.files.berkas.filename, 's.pdf');
  assert.equal(r.files.berkas.contentType, 'application/pdf');
  assert.ok(r.files.berkas.data.equals(bin));
});

test('isiDasar menghasilkan data konsisten', async () => {
  const env = await buatEnv();
  const d = await isiDasar(env);
  assert.equal(d.sesi.length, 3);
  await env.tutup();
});
