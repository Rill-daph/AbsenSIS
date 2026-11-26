import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { buatEnv, isiDasar, sisipSurat } from './helpers.js';
import { mulaiServer } from './http.js';
import { selCsv } from '../src/services/rekap.js';

const skemaSql = fs.readFileSync(new URL('../db/schema_postgresql_neon.sql', import.meta.url), 'utf8');
/** Ambil teks "Query B" dari berkas SQL apa adanya (untuk PostgreSQL asli) atau disesuaikan dialek SQLite. */
function queryB(bulanAwal, bulanAkhir, sqlite) {
  let q = skemaSql.slice(skemaSql.indexOf('SELECT s.nis,\n       s.nama_siswa,\n       COUNT(*) FILTER (WHERE st.kode = \'H\')       AS hadir'));
  q = q.slice(0, q.indexOf(';'));
  if (sqlite) q = q.replace("DATE '2026-09-01' + INTERVAL '1 month'", `'${bulanAkhir}'`).replace(/DATE '2026-09-01'/g, `'${bulanAwal}'`);
  return q;
}

describe('tahap 8: rekap, laporan, ekspor (7.0)', () => {
  let env, srv, d, budi, sari, admin, adi, bunga, citra, idSurat;
  before(async () => {
    env = await buatEnv(); d = await isiDasar(env); srv = await mulaiServer(env);
    // Data persis seperti contoh pada berkas SQL: sesi1 semua H; sesi2 H/S(surat)/A; sesi3 H/S(surat)/H
    idSurat = await sisipSurat(env.db, { idSiswa: d.siswa[1], jenis: 'sakit', mulai: '2026-09-15', selesai: '2026-09-16', status: 'disetujui', idVerif: d.idAdmin });
    const baris = [[0, 0, 1, null], [0, 1, 1, null], [0, 2, 1, null], [1, 0, 1, null], [1, 1, 3, idSurat], [1, 2, 4, null], [2, 0, 1, null], [2, 1, 3, idSurat], [2, 2, 1, null]];
    for (const [s, w, st, su] of baris) await env.db.query('INSERT INTO absensi (id_sesi, id_siswa, id_status, id_surat) VALUES ($1,$2,$3,$4)', [d.sesi[s], d.siswa[w], st, su]);
    const masuk = async (u) => { const c = srv.buatKlien(); await c.login(u); return c; };
    [budi, sari, admin, adi, bunga, citra] = [await masuk('budi'), await masuk('sari'), await masuk('admin'), await masuk('2026001'), await masuk('2026002'), await masuk('2026003')];
  });
  after(async () => { await srv.tutup(); await env.tutup(); });
  const kelas = async (c = admin, q = '?bulan=2026-09') => (await c.get('/api/rekap/kelas' + q)).data.data;

  test('7.3 rekap kelas = Query B pada skrip SQL (angka identik) dan aturan 10 (Izin/Sakit bukan hadir)', async () => {
    const hasil = await kelas();
    assert.deepEqual(hasil.baris.map((b) => [b.nama_siswa, b.hadir, b.izin, b.sakit, b.alpa, b.belum_dicatat, b.total_sesi, b.persen_hadir]), [
      ['Adi Pratama', 3, 0, 0, 0, 0, 3, 100], ['Bunga Lestari', 1, 0, 2, 0, 0, 3, 33.3], ['Citra Dewi', 2, 0, 0, 1, 0, 3, 66.7]]);
    const mentah = await env.db.query(queryB('2026-09-01', '2026-10-01', env.db.driver !== 'pg'));
    assert.equal(mentah.length, 3);
    for (const m of mentah) {
      const b = hasil.baris.find((x) => x.nis === m.nis);
      assert.deepEqual([b.hadir, b.izin, b.sakit, b.alpa, b.belum_dicatat, b.total_sesi, Number(m.persen_hadir)], [Number(m.hadir), Number(m.izin), Number(m.sakit), Number(m.alpa), Number(m.belum_dicatat), Number(m.total_sesi), b.persen_hadir], m.nama_siswa);
    }
    assert.deepEqual([hasil.total.hadir, hasil.total.sakit, hasil.total.alpa, hasil.total.total_sesi, hasil.total.persen_hadir], [6, 2, 1, 9, 66.7]);
  });

  test('7.3 belum_dicatat menghitung sesi yang belum diabsen; bulan tanpa sesi kosong; siswa nonaktif disembunyikan kecuali semua=1', async () => {
    const baru = (await env.db.query("INSERT INTO sesi_pertemuan (id_mapel, tanggal, jam_mulai, jam_selesai) VALUES ($1,'2026-09-17','07:00:00','08:00:00') RETURNING id_sesi", [d.m1]))[0].id_sesi;
    let h = await kelas();
    assert.ok(h.baris.every((b) => b.total_sesi === 4 && b.belum_dicatat === 1));
    assert.equal(h.baris[0].persen_hadir, 75);
    await env.db.query('DELETE FROM sesi_pertemuan WHERE id_sesi=$1', [baru]);
    const kosong = await kelas(admin, '?bulan=2027-01');
    assert.deepEqual(kosong.baris, []); assert.equal(kosong.total.persen_hadir, null);
    await env.db.query('UPDATE siswa SET aktif=$1 WHERE id_siswa=$2', [false, d.siswa[2]]);
    assert.equal((await kelas()).baris.length, 2);
    const semua = await kelas(admin, '?bulan=2026-09&semua=1');
    assert.equal(semua.baris.length, 3); assert.equal(semua.baris.find((b) => b.nis === '2026003').aktif, false);
    await env.db.query('UPDATE siswa SET aktif=$1 WHERE id_siswa=$2', [true, d.siswa[2]]);
    assert.equal((await admin.get('/api/rekap/kelas?bulan=2026-9')).status, 400);
  });

  test('7.3 izin akses: guru dan admin boleh; siswa 403; tanpa login 401', async () => {
    assert.equal((await budi.get('/api/rekap/kelas?bulan=2026-09')).status, 200);
    assert.equal((await sari.get('/api/rekap/kelas?bulan=2026-09')).status, 200);
    assert.equal((await adi.get('/api/rekap/kelas?bulan=2026-09')).status, 403);
    assert.equal((await srv.buatKlien().get('/api/rekap/kelas')).status, 401);
  });

  test('7.1 rekap pribadi: hanya miliknya (id_siswa dari sesi login, parameter diabaikan), riwayat, surat terkait', async () => {
    const r = await bunga.get(`/api/rekap/saya?bulan=2026-09&id_siswa=${d.siswa[0]}`);
    assert.equal(r.status, 200);
    const { ringkasan, riwayat, surat } = r.data.data;
    assert.deepEqual([ringkasan.hadir, ringkasan.sakit, ringkasan.total_sesi, ringkasan.persen_hadir], [1, 2, 3, 33.3]);
    assert.deepEqual(riwayat.map((x) => [x.tanggal, x.kode, x.id_surat]), [['2026-09-14', 'H', null], ['2026-09-15', 'S', idSurat], ['2026-09-16', 'S', idSurat]]);
    assert.equal(surat.length, 1); assert.equal(surat[0].status_verifikasi, 'disetujui');
    assert.doesNotMatch(JSON.stringify(r.data), /Adi Pratama|2026001/);
    const adiData = (await adi.get('/api/rekap/saya?bulan=2026-09')).data.data;
    assert.equal(adiData.ringkasan.persen_hadir, 100); assert.equal(adiData.surat.length, 0);
    const kosong = (await adi.get('/api/rekap/saya?bulan=2027-02')).data.data;
    assert.deepEqual(kosong.ringkasan, { hadir: 0, izin: 0, sakit: 0, alpa: 0, belum_dicatat: 0, total_sesi: 0, persen_hadir: null });
    assert.equal((await adi.get('/api/rekap/saya?bulan=september')).status, 400);
    assert.equal((await budi.get('/api/rekap/saya')).status, 403);
    assert.equal((await admin.get('/api/rekap/saya')).status, 403);
  });

  test('7.2 rekap per sesi: guru mapel miliknya dan admin; guru lain 403; hitungan benar', async () => {
    const r = await budi.get(`/api/rekap/sesi/${d.sesi[1]}`);
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.data.ringkasan, { hadir: 1, izin: 0, sakit: 1, alpa: 1, belum_dicatat: 0, total_siswa: 3 });
    assert.deepEqual(r.data.data.siswa.map((s) => s.kode), ['H', 'S', 'A']);
    assert.equal((await sari.get(`/api/rekap/sesi/${d.sesi[1]}`)).status, 403);
    assert.equal((await admin.get(`/api/rekap/sesi/${d.sesi[1]}`)).status, 200);
    assert.equal((await citra.get(`/api/rekap/sesi/${d.sesi[1]}`)).status, 403);
    assert.equal((await budi.get('/api/rekap/sesi/424242')).status, 404);
    await env.db.query('UPDATE siswa SET aktif=$1 WHERE id_siswa=$2', [false, d.siswa[2]]);
    assert.equal((await budi.get(`/api/rekap/sesi/${d.sesi[1]}`)).data.data.siswa.find((s) => s.id_siswa === d.siswa[2]).aktif, false, 'riwayat siswa nonaktif tetap terlihat');
    await env.db.query('UPDATE siswa SET aktif=$1 WHERE id_siswa=$2', [true, d.siswa[2]]);
  });

  test('7.4 ekspor CSV: hanya admin, format wajib csv, BOM + CRLF, isi sama dengan rekap, aman dari formula injection', async () => {
    const r = await admin.get('/api/rekap/kelas/export?bulan=2026-09&format=csv');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^text\/csv; charset=utf-8/);
    assert.match(r.headers.get('content-disposition'), /attachment; filename="rekap-kelas-2026-09\.csv"/);
    const teks = r.buf.toString('utf8');
    assert.ok(teks.startsWith('\uFEFFNIS,Nama,Hadir,Izin,Sakit,Alpa,Belum Dicatat,Total Sesi,Persen Hadir\r\n'));
    assert.match(teks, /2026002,Bunga Lestari,1,0,2,0,0,3,33\.3\r\n/);
    assert.equal(teks.trim().split('\r\n').length, 4);
    assert.equal((await budi.get('/api/rekap/kelas/export?bulan=2026-09&format=csv')).status, 403, 'guru tidak boleh ekspor');
    assert.equal((await adi.get('/api/rekap/kelas/export?bulan=2026-09&format=csv')).status, 403);
    assert.equal((await admin.get('/api/rekap/kelas/export?bulan=2026-09&format=pdf')).status, 400);
    assert.equal((await admin.get('/api/rekap/kelas/export?format=csv')).status, 400);
    assert.equal((await admin.get('/api/rekap/kelas/export?bulan=2026-09')).status, 200, 'format default csv');
    assert.equal(selCsv('=HYPERLINK("http://x")'), `"'=HYPERLINK(""http://x"")"`);
    assert.equal(selCsv('+62812'), "'+62812");
    assert.equal(selCsv('Budi, S.Pd'), '"Budi, S.Pd"');
    assert.equal(selCsv('-5'), '-5', 'angka negatif murni tidak diubah');
    await env.db.query("UPDATE siswa SET nama_siswa='=cmd|calc' WHERE id_siswa=$1", [d.siswa[0]]);
    assert.match((await admin.get('/api/rekap/kelas/export?bulan=2026-09&format=csv')).buf.toString('utf8'), /2026001,'=cmd\|calc,/);
    await env.db.query("UPDATE siswa SET nama_siswa='Adi Pratama' WHERE id_siswa=$1", [d.siswa[0]]);
  });

  test('halaman: dashboard tiap peran, rekap siswa/guru, laporan admin, detail sesi', async () => {
    const hs = await bunga.get('/siswa'); assert.equal(hs.status, 200); assert.match(hs.teks, /Halo, Bunga Lestari/);
    assert.equal((await bunga.get('/siswa/rekap?bulan=2026-09')).status, 200);
    const rs = await bunga.get('/siswa/rekap?bulan=2026-09'); assert.match(rs.teks, /33\.3%/); assert.match(rs.teks, /<b>S<\/b> Sakit/);
    const hg = await budi.get('/guru'); assert.equal(hg.status, 200);
    assert.equal((await budi.get('/guru/rekap?bulan=2026-09')).status, 200);
    const dg = await budi.get(`/guru/rekap?bulan=2026-09&sesi=${d.sesi[1]}`); assert.match(dg.teks, /Rekap sesi: Matematika/);
    assert.equal((await budi.get(`/guru/rekap?bulan=2026-09&sesi=${(await env.db.query("INSERT INTO sesi_pertemuan (id_mapel,tanggal,jam_mulai,jam_selesai) VALUES ($1,'2026-09-20','07:00:00','08:00:00') RETURNING id_sesi", [d.m2]))[0].id_sesi}`)).status, 403);
    const ha = await admin.get('/admin'); assert.equal(ha.status, 200); assert.match(ha.teks, /Beranda Admin/);
    const lap = await admin.get('/admin/laporan?bulan=2026-09'); assert.equal(lap.status, 200);
    assert.match(lap.teks, /Ekspor CSV/); assert.match(lap.teks, /Bunga Lestari/);
    assert.match((await admin.get(`/admin/laporan?bulan=2026-09&sesi=${d.sesi[0]}`)).teks, /Rekap sesi: Matematika/);
    assert.equal((await admin.get('/admin/laporan?bulan=bukan')).status, 400);
    assert.equal((await adi.get('/admin/laporan')).status, 403);
    assert.equal((await budi.get('/admin/laporan')).status, 403);
    assert.equal((await adi.get('/guru/rekap')).status, 403);
  });
});
