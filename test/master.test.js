import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buatEnv, isiDasar, SANDI } from './helpers.js';
import { mulaiServer } from './http.js';

describe('tahap 3: data master (2.0) dan akun (1.2)', () => {
  let env, srv, d, admin;
  before(async () => {
    env = await buatEnv();
    d = await isiDasar(env);
    srv = await mulaiServer(env);
    admin = srv.buatKlien();
    await admin.login('admin');
  });
  after(async () => { await srv.tutup(); await env.tutup(); });

  test('semua endpoint admin: tanpa login 401, siswa/guru 403', async () => {
    const anon = srv.buatKlien();
    const siswa = srv.buatKlien(); await siswa.login('2026001');
    const guru = srv.buatKlien(); await guru.login('budi');
    for (const p of ['/api/admin/siswa', '/api/admin/guru', '/api/admin/mapel', '/api/admin/akun']) {
      assert.equal((await anon.get(p)).status, 401, p);
      assert.equal((await siswa.get(p)).status, 403, p);
      assert.equal((await guru.get(p)).status, 403, p);
      assert.equal((await siswa.post(p, { json: {} })).status, 403, p);
    }
    assert.equal((await siswa.patch('/api/admin/siswa/1', { json: { aktif: false } })).status, 403);
    for (const p of ['/admin/siswa', '/admin/guru', '/admin/mapel', '/admin/akun']) assert.equal((await guru.get(p)).status, 403, p);
  });

  test('2.1 siswa: tambah, validasi, NIS ganda 409, ubah sebagian, nonaktifkan; tidak ada DELETE', async () => {
    const baru = await admin.post('/api/admin/siswa', { json: { nis: '2026099', nama_siswa: '  Dewi Anggraini ', jenis_kelamin: 'P' } });
    assert.equal(baru.status, 201);
    assert.equal(baru.data.data.nama_siswa, 'Dewi Anggraini', 'spasi dipangkas');
    assert.equal(baru.data.data.aktif, true);
    const id = baru.data.data.id_siswa;
    assert.equal((await admin.post('/api/admin/siswa', { json: { nis: '2026099', nama_siswa: 'Lain', jenis_kelamin: 'L' } })).status, 409);
    assert.equal((await admin.post('/api/admin/siswa', { json: { nis: '', nama_siswa: 'X', jenis_kelamin: 'L' } })).status, 400);
    assert.equal((await admin.post('/api/admin/siswa', { json: { nis: '1', nama_siswa: 'X', jenis_kelamin: 'Z' } })).status, 400);
    assert.equal((await admin.post('/api/admin/siswa', { json: { nis: 'x'.repeat(21), nama_siswa: 'X', jenis_kelamin: 'L' } })).status, 400);
    assert.equal((await admin.post('/api/admin/siswa', { json: [1, 2] })).status, 400);
    const ubah = await admin.patch(`/api/admin/siswa/${id}`, { json: { nama_siswa: 'Dewi A.' } });
    assert.equal(ubah.data.data.nis, '2026099', 'field lain tidak berubah');
    const non = await admin.patch(`/api/admin/siswa/${id}`, { json: { aktif: 'false' } });
    assert.equal(non.data.data.aktif, false);
    assert.equal((await admin.patch(`/api/admin/siswa/${id}`, { json: { aktif: 'mungkin' } })).status, 400);
    assert.equal((await admin.patch(`/api/admin/siswa/${id}`, { json: { nis: '2026001' } })).status, 409);
    assert.equal((await admin.patch('/api/admin/siswa/999999', { json: { aktif: true } })).status, 404);
    assert.equal((await admin.patch('/api/admin/siswa/abc', { json: {} })).status, 400);
    assert.equal((await admin.patch('/api/admin/siswa/99999999999', { json: {} })).status, 400);
    assert.equal((await admin.delete(`/api/admin/siswa/${id}`)).status, 405, 'siswa tidak dihapus, hanya dinonaktifkan');
    const daftar = await admin.get('/api/admin/siswa');
    assert.ok(daftar.data.data.some((s) => s.nis === '2026099' && s.aktif === false));
  });

  test('2.1 injeksi SQL pada input hanya tersimpan sebagai teks', async () => {
    const r = await admin.post('/api/admin/siswa', { json: { nis: "1');--", nama_siswa: "Robert'); DROP TABLE absensi;--", jenis_kelamin: 'L' } });
    assert.equal(r.status, 201);
    assert.equal((await env.db.query('SELECT COUNT(*) AS n FROM absensi'))[0].n >= 0, true);
    assert.ok((await env.db.query("SELECT 1 FROM siswa WHERE nama_siswa LIKE 'Robert%'")).length === 1);
  });

  test('2.2 guru: NIP opsional (boleh banyak yang kosong), NIP ganda 409', async () => {
    const a = await admin.post('/api/admin/guru', { json: { nama_guru: 'Guru Tanpa NIP A' } });
    const b = await admin.post('/api/admin/guru', { json: { nip: '', nama_guru: 'Guru Tanpa NIP B' } });
    assert.equal(a.status, 201); assert.equal(b.status, 201);
    assert.equal(a.data.data.nip, null);
    assert.equal((await admin.post('/api/admin/guru', { json: { nip: '198001012005011001', nama_guru: 'Ganda' } })).status, 409);
    const u = await admin.patch(`/api/admin/guru/${a.data.data.id_guru}`, { json: { nip: '777' } });
    assert.equal(u.data.data.nip, '777');
    const daftar = await admin.get('/api/admin/guru');
    assert.deepEqual(daftar.data.data.find((g) => g.id_guru === d.g1).mapel, ['Matematika']);
  });

  test('2.3 mapel: wajib guru pengampu yang ada, nama unik, bisa ganti guru', async () => {
    assert.equal((await admin.post('/api/admin/mapel', { json: { nama_mapel: 'IPS' } })).status, 400);
    assert.equal((await admin.post('/api/admin/mapel', { json: { nama_mapel: 'IPS', id_guru: 9999 } })).status, 400);
    const ok = await admin.post('/api/admin/mapel', { json: { nama_mapel: 'IPS', id_guru: d.g1 } });
    assert.equal(ok.status, 201); assert.equal(ok.data.data.nama_guru, 'Budi Santoso');
    assert.equal((await admin.post('/api/admin/mapel', { json: { nama_mapel: 'IPS', id_guru: d.g2 } })).status, 409);
    const u = await admin.patch(`/api/admin/mapel/${ok.data.data.id_mapel}`, { json: { id_guru: d.g2 } });
    assert.equal(u.data.data.nama_guru, 'Sari Wulandari');
    assert.equal((await admin.patch(`/api/admin/mapel/${ok.data.data.id_mapel}`, { json: { id_guru: 424242 } })).status, 400);
    assert.equal((await admin.patch(`/api/admin/mapel/${ok.data.data.id_mapel}`, { json: { nama_mapel: 'Matematika' } })).status, 409);
  });

  test('1.2 akun: buat sesuai peran, aturan tautan, tanpa password_hash, reset sandi', async () => {
    const sw = (await admin.post('/api/admin/siswa', { json: { nis: '3001', nama_siswa: 'Siswa Akun', jenis_kelamin: 'L' } })).data.data;
    const gr = (await admin.post('/api/admin/guru', { json: { nama_guru: 'Guru Akun' } })).data.data;
    const bentuk = (o) => ({ json: { password: 'sandi-awal-1', ...o } });
    assert.equal((await admin.post('/api/admin/akun', bentuk({ username: 'ab', peran: 'admin' }))).status, 400, 'username terlalu pendek');
    assert.equal((await admin.post('/api/admin/akun', bentuk({ username: 'spasi salah', peran: 'admin' }))).status, 400);
    assert.equal((await admin.post('/api/admin/akun', { json: { username: 'siswa.akun', password: 'pendek', peran: 'siswa', id_siswa: sw.id_siswa } })).status, 400);
    assert.equal((await admin.post('/api/admin/akun', bentuk({ username: 'siswa.akun', peran: 'siswa' }))).status, 400, 'siswa wajib tertaut');
    assert.equal((await admin.post('/api/admin/akun', bentuk({ username: 'siswa.akun', peran: 'siswa', id_siswa: sw.id_siswa, id_guru: gr.id_guru }))).status, 400);
    assert.equal((await admin.post('/api/admin/akun', bentuk({ username: 'admin2', peran: 'admin', id_guru: gr.id_guru }))).status, 400);
    assert.equal((await admin.post('/api/admin/akun', bentuk({ username: 'guru.akun', peran: 'guru', id_guru: 9999 }))).status, 400);
    const ok = await admin.post('/api/admin/akun', bentuk({ username: 'siswa.akun', peran: 'siswa', id_siswa: sw.id_siswa }));
    assert.equal(ok.status, 201);
    assert.doesNotMatch(JSON.stringify(ok.data), /password|scrypt/);
    assert.equal((await admin.post('/api/admin/akun', bentuk({ username: 'siswa.akun', peran: 'admin' }))).status, 409, 'username ganda');
    assert.equal((await admin.post('/api/admin/akun', bentuk({ username: 'siswa.dua', peran: 'siswa', id_siswa: sw.id_siswa }))).status, 409, 'siswa sudah punya akun');
    const lis = await admin.get('/api/admin/akun');
    assert.doesNotMatch(JSON.stringify(lis.data), /password_hash|scrypt/);
    assert.equal((await srv.buatKlien().login('siswa.akun', 'sandi-awal-1')).status, 200);
    const reset = await admin.patch(`/api/admin/akun/${ok.data.data.id_pengguna}`, { json: { password: 'sandi-reset-2' } });
    assert.equal(reset.status, 200);
    assert.equal((await srv.buatKlien().login('siswa.akun', 'sandi-awal-1')).status, 401);
    assert.equal((await srv.buatKlien().login('siswa.akun', 'sandi-reset-2')).status, 200);
    const ganti = await admin.patch(`/api/admin/akun/${ok.data.data.id_pengguna}`, { json: { peran: 'guru', id_guru: gr.id_guru } });
    assert.equal(ganti.data.data.peran, 'guru');
    assert.equal(ganti.data.data.id_siswa, null, 'tautan lama dilepas saat peran berubah');
    const diriSendiri = (await env.db.query("SELECT id_pengguna FROM pengguna WHERE username='admin'"))[0].id_pengguna;
    assert.equal((await admin.patch(`/api/admin/akun/${diriSendiri}`, { json: { peran: 'guru', id_guru: d.g1 } })).status, 400);
  });

  test('halaman master admin dirender (Bahasa Indonesia) termasuk mode ubah, dan input di-escape', async () => {
    await admin.post('/api/admin/siswa', { json: { nis: '4001', nama_siswa: '<img src=x onerror=alert(1)>', jenis_kelamin: 'L' } });
    for (const p of ['/admin/siswa', '/admin/guru', '/admin/mapel', '/admin/akun', `/admin/siswa?ubah=${d.siswa[0]}`, `/admin/guru?ubah=${d.g1}`, `/admin/mapel?ubah=${d.m1}`, '/admin/akun?ubah=1']) {
      const r = await admin.get(p);
      assert.equal(r.status, 200, p);
      assert.match(r.teks, /lang="id"/);
    }
    const hal = await admin.get('/admin/siswa');
    assert.match(hal.teks, /Data Siswa/);
    assert.doesNotMatch(hal.teks, /<img src=x/);
    assert.match(hal.teks, /&lt;img src=x/);
    assert.equal((await admin.get('/admin/siswa?ubah=99999')).status, 404);
    assert.equal((await admin.get('/admin/siswa?ubah=abc')).status, 400);
  });
});
