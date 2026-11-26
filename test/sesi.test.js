import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buatEnv, isiDasar } from './helpers.js';
import { mulaiServer } from './http.js';

describe('tahap 4: sesi pertemuan (3.0)', () => {
  let env, srv, d, budi, sari, admin, siswa;
  before(async () => {
    env = await buatEnv();
    d = await isiDasar(env);
    srv = await mulaiServer(env);
    budi = srv.buatKlien(); await budi.login('budi');
    sari = srv.buatKlien(); await sari.login('sari');
    admin = srv.buatKlien(); await admin.login('admin');
    siswa = srv.buatKlien(); await siswa.login('2026001');
  });
  after(async () => { await srv.tutup(); await env.tutup(); });
  const sesiBaru = (o = {}) => ({ id_mapel: d.m1, tanggal: '2026-09-18', jam_mulai: '09:00', jam_selesai: '10:30', topik: 'Statistika', ...o });

  test('3.1 guru membuat sesi untuk mapel miliknya; mapel guru lain ditolak 403; admin boleh semua; siswa 403', async () => {
    const ok = await budi.post('/api/sesi', { json: sesiBaru() });
    assert.equal(ok.status, 201);
    assert.equal(ok.data.data.jam_mulai, '09:00');
    assert.equal(ok.data.data.nama_mapel, 'Matematika');
    assert.equal((await budi.post('/api/sesi', { json: sesiBaru({ id_mapel: d.m2 }) })).status, 403);
    assert.equal((await admin.post('/api/sesi', { json: sesiBaru({ id_mapel: d.m2 }) })).status, 201);
    assert.equal((await siswa.post('/api/sesi', { json: sesiBaru() })).status, 403);
    assert.equal((await siswa.get('/api/sesi')).status, 403);
  });

  test('3.1 cek bentrok (mapel+tanggal+jam mulai) dan validasi input', async () => {
    assert.equal((await budi.post('/api/sesi', { json: sesiBaru() })).status, 409);
    assert.equal((await budi.post('/api/sesi', { json: sesiBaru({ jam_mulai: '11:00', jam_selesai: '12:00' }) })).status, 201, 'jam mulai berbeda tidak bentrok');
    assert.equal((await budi.post('/api/sesi', { json: sesiBaru({ tanggal: '2026-02-30', jam_mulai: '13:00', jam_selesai: '14:00' }) })).status, 400);
    assert.equal((await budi.post('/api/sesi', { json: sesiBaru({ jam_mulai: '25:00' }) })).status, 400);
    assert.equal((await budi.post('/api/sesi', { json: sesiBaru({ jam_mulai: '10:00', jam_selesai: '10:00' }) })).status, 400);
    assert.equal((await budi.post('/api/sesi', { json: sesiBaru({ jam_mulai: '10:00', jam_selesai: '09:00' }) })).status, 400);
    assert.equal((await budi.post('/api/sesi', { json: sesiBaru({ id_mapel: 99999 }) })).status, 400);
    assert.equal((await budi.post('/api/sesi', { json: sesiBaru({ topik: 'x'.repeat(201), jam_mulai: '15:00', jam_selesai: '16:00' }) })).status, 400);
  });

  test('3.3 jadwal: guru hanya melihat mapel miliknya, admin semua; filter bulan/tanggal/mapel', async () => {
    const g = await budi.get('/api/sesi?bulan=2026-09');
    assert.ok(g.data.data.length >= 5);
    assert.ok(g.data.data.every((s) => s.id_guru === d.g1 && s.bisa_ubah));
    const a = await admin.get('/api/sesi?bulan=2026-09');
    assert.ok(a.data.data.some((s) => s.id_guru === d.g2));
    assert.equal((await admin.get('/api/sesi?tanggal=2026-09-14')).data.data.length, 1);
    assert.equal((await admin.get(`/api/sesi?id_mapel=${d.m2}`)).data.data.every((s) => s.id_mapel === d.m2), true);
    assert.equal((await admin.get('/api/sesi?dari=2026-09-15&sampai=2026-09-16&id_mapel=' + d.m1)).data.data.length, 2);
    assert.equal((await admin.get('/api/sesi?bulan=2026-13')).status, 400);
    assert.equal((await admin.get('/api/sesi?tanggal=kemarin')).status, 400);
    assert.equal((await admin.get('/api/sesi?id_mapel=abc')).status, 400);
    const urut = a.data.data.map((s) => s.tanggal);
    assert.deepEqual(urut, [...urut].sort().reverse(), 'terbaru lebih dulu');
  });

  test('3.2 ubah: hanya pemilik mapel; konflik 409; jam divalidasi', async () => {
    const s = (await budi.post('/api/sesi', { json: sesiBaru({ tanggal: '2026-09-21' }) })).data.data;
    assert.equal((await sari.patch(`/api/sesi/${s.id_sesi}`, { json: { topik: 'x' } })).status, 403);
    const u = await budi.patch(`/api/sesi/${s.id_sesi}`, { json: { topik: 'Peluang', jam_selesai: '10:45' } });
    assert.equal(u.data.data.topik, 'Peluang'); assert.equal(u.data.data.jam_selesai, '10:45'); assert.equal(u.data.data.jam_mulai, '09:00');
    assert.equal((await budi.patch(`/api/sesi/${s.id_sesi}`, { json: { jam_selesai: '08:00' } })).status, 400);
    assert.equal((await budi.patch(`/api/sesi/${s.id_sesi}`, { json: { tanggal: '2026-09-18' } })).status, 409, 'bentrok dengan sesi 18 Sep 09:00');
    assert.equal((await budi.patch(`/api/sesi/${s.id_sesi}`, { json: { id_mapel: d.m2 } })).status, 403, 'tidak boleh memindahkan ke mapel guru lain');
    assert.equal((await budi.patch('/api/sesi/999999', { json: {} })).status, 404);
    assert.equal((await admin.patch(`/api/sesi/${s.id_sesi}`, { json: { topik: null } })).data.data.topik, null);
  });

  test('3.2 sesi yang sudah berabsensi: tanggal/mapel terkunci, topik/jam boleh; hapus butuh konfirmasi; cascade', async () => {
    const s = (await budi.post('/api/sesi', { json: sesiBaru({ tanggal: '2026-09-17', jam_mulai: '07:00', jam_selesai: '08:00' }) })).data.data;
    await env.db.query('INSERT INTO absensi (id_sesi, id_siswa, id_status) VALUES ($1,$2,1),($1,$3,1)', [s.id_sesi, d.siswa[0], d.siswa[1]]);
    assert.equal((await budi.patch(`/api/sesi/${s.id_sesi}`, { json: { tanggal: '2026-09-10' } })).status, 409);
    assert.equal((await budi.patch(`/api/sesi/${s.id_sesi}`, { json: { topik: 'Revisi' } })).status, 200);
    const tanpa = await budi.delete(`/api/sesi/${s.id_sesi}`);
    assert.equal(tanpa.status, 409);
    assert.equal(tanpa.data.rincian.perlu_konfirmasi, true);
    assert.equal(tanpa.data.rincian.jumlah_absensi, 2);
    assert.equal((await sari.delete(`/api/sesi/${s.id_sesi}?konfirmasi=1`)).status, 403);
    assert.equal((await env.db.query('SELECT COUNT(*) AS n FROM absensi WHERE id_sesi=$1', [s.id_sesi]))[0].n, 2, 'belum terhapus');
    const ya = await budi.delete(`/api/sesi/${s.id_sesi}?konfirmasi=1`);
    assert.equal(ya.status, 200);
    assert.equal((await env.db.query('SELECT COUNT(*) AS n FROM absensi WHERE id_sesi=$1', [s.id_sesi]))[0].n, 0, 'absensi ikut terhapus');
    const kosong = (await budi.post('/api/sesi', { json: sesiBaru({ tanggal: '2026-10-01' }) })).data.data;
    assert.equal((await budi.delete(`/api/sesi/${kosong.id_sesi}`)).status, 200, 'tanpa absensi langsung terhapus');
    assert.equal((await budi.delete(`/api/sesi/${kosong.id_sesi}`)).status, 404);
  });

  test('halaman /guru/sesi dan /admin/sesi: dirender, mode ubah, pembatasan peran dan kepemilikan', async () => {
    const g = await budi.get('/guru/sesi?bulan=2026-09');
    assert.equal(g.status, 200);
    assert.match(g.teks, /Sesi Pertemuan/);
    assert.match(g.teks, /Aljabar dasar/);
    assert.equal((await admin.get('/admin/sesi?bulan=2026-09')).status, 200);
    assert.equal((await admin.get('/guru/sesi')).status, 403);
    assert.equal((await budi.get('/admin/sesi')).status, 403);
    assert.equal((await siswa.get('/guru/sesi')).status, 403);
    assert.equal((await budi.get(`/guru/sesi?ubah=${d.sesi[0]}&bulan=2026-09`)).status, 200);
    const sesiSari = (await admin.post('/api/sesi', { json: sesiBaru({ id_mapel: d.m2, tanggal: '2026-09-22' }) })).data.data;
    assert.equal((await budi.get(`/guru/sesi?ubah=${sesiSari.id_sesi}`)).status, 403, 'guru tidak bisa membuka form ubah sesi guru lain');
    assert.equal((await budi.get('/guru/sesi?bulan=salah')).status, 400);
  });
});
