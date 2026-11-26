import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buatEnv, isiDasar } from './helpers.js';
import { mulaiServer } from './http.js';
import { semuaRute } from '../src/routes/index.js';

// Daftar rute dan endpoint PERSIS seperti blueprint (bagian 7 dan 9). [metode, path, peran]; null = publik, '*' = semua yang login.
const S = ['siswa'], G = ['guru'], A = ['admin'], GA = ['guru', 'admin'], SA = ['siswa', 'admin'];
const BLUEPRINT = [
  // --- Halaman (bagian 7) ---
  ['GET', '/login', null], ['GET', '/akun/sandi', '*'],
  ['GET', '/siswa', S], ['GET', '/siswa/rekap', S], ['GET', '/siswa/surat', S], ['GET', '/siswa/surat/baru', S],
  ['GET', '/guru', G], ['GET', '/guru/sesi', G], ['GET', '/guru/sesi/:id/absensi', G], ['GET', '/guru/rekap', G],
  ['GET', '/admin', A], ['GET', '/admin/siswa', A], ['GET', '/admin/guru', A], ['GET', '/admin/mapel', A], ['GET', '/admin/akun', A],
  ['GET', '/admin/sesi', A], ['GET', '/admin/surat', A], ['GET', '/admin/surat/:id', A], ['GET', '/admin/absensi/:sesiId', A], ['GET', '/admin/laporan', A],
  // --- API (bagian 9) ---
  ['POST', '/api/auth/login', null], ['POST', '/api/auth/logout', '*'], ['POST', '/api/akun/sandi', '*'],
  ['GET', '/api/admin/akun', A], ['POST', '/api/admin/akun', A], ['PATCH', '/api/admin/akun/:id', A],
  ['GET', '/api/admin/siswa', A], ['POST', '/api/admin/siswa', A], ['PATCH', '/api/admin/siswa/:id', A],
  ['GET', '/api/admin/guru', A], ['POST', '/api/admin/guru', A], ['PATCH', '/api/admin/guru/:id', A],
  ['GET', '/api/admin/mapel', A], ['POST', '/api/admin/mapel', A], ['PATCH', '/api/admin/mapel/:id', A],
  ['GET', '/api/sesi', GA], ['POST', '/api/sesi', GA], ['PATCH', '/api/sesi/:id', GA], ['DELETE', '/api/sesi/:id', GA],
  ['GET', '/api/sesi/:id/absensi', GA], ['PUT', '/api/sesi/:id/absensi', GA], ['PATCH', '/api/absensi/:id', GA],
  ['GET', '/api/surat', S], ['POST', '/api/surat', S], ['DELETE', '/api/surat/:id', S], ['GET', '/api/surat/:id/berkas', SA],
  ['GET', '/api/admin/surat', A], ['POST', '/api/admin/surat/:id/keputusan', A],
  ['GET', '/api/rekap/saya', S], ['GET', '/api/rekap/sesi/:id', GA], ['GET', '/api/rekap/kelas', GA], ['GET', '/api/rekap/kelas/export', A],
];

describe('tahap 9: kelengkapan rute dan matriks hak akses (bagian 2, 7, 9)', () => {
  let env, srv, klien;
  const rute = semuaRute();
  before(async () => {
    env = await buatEnv(); await isiDasar(env); srv = await mulaiServer(env);
    klien = { anon: srv.buatKlien() };
    for (const [k, u] of [['siswa', '2026001'], ['guru', 'budi'], ['admin', 'admin']]) { klien[k] = srv.buatKlien(); await klien[k].login(u); }
    await klien.anon.segarkanCsrf();
  });
  after(async () => { await srv.tutup(); await env.tutup(); });

  test('semua rute dan endpoint blueprint terdaftar dengan pembatasan peran yang sama', () => {
    for (const [metode, path, peran] of BLUEPRINT) {
      const r = rute.find((x) => x.metode === metode && x.path === path);
      assert.ok(r, `rute hilang: ${metode} ${path}`);
      assert.deepEqual(r.peran, peran, `peran berbeda untuk ${metode} ${path}`);
    }
  });

  test('setiap rute non-publik: tanpa login ditolak (401 API / alihkan ke /login), peran yang tidak berhak 403', async () => {
    const semuaPeran = ['siswa', 'guru', 'admin'];
    for (const [metode, path, peran] of BLUEPRINT) {
      if (!peran) continue;
      const url = path.replace(/:\w+/g, '1');
      const opsi = metode === 'GET' || metode === 'DELETE' ? {} : { json: {} };
      const a = await klien.anon.req(metode, url, { ...opsi, headers: { 'x-csrf-token': klien.anon.token } });
      assert.ok(path.startsWith('/api/') ? a.status === 401 : a.status === 303 && a.lokasi.startsWith('/login'), `anon ${metode} ${url} -> ${a.status}`);
      if (path === '/api/auth/logout') continue; // logout sungguhan mengakhiri sesi klien uji; sudah diuji di auth.test.js
      for (const p of semuaPeran) {
        const izin = peran === '*' || peran.includes(p);
        const r = await klien[p].req(metode, url, opsi);
        if (izin) assert.ok(![401, 403].includes(r.status), `${p} seharusnya boleh ${metode} ${url}, dapat ${r.status}`);
        else assert.equal(r.status, 403, `${p} seharusnya 403 pada ${metode} ${url}, dapat ${r.status}`);
      }
    }
  });

  test('semua galat API berbentuk JSON berbahasa Indonesia dengan kode HTTP tepat', async () => {
    const kasus = [
      [klien.admin.get('/api/admin/siswa/abc'), 405],
      [klien.admin.patch('/api/admin/siswa/0', { json: {} }), 400],
      [klien.admin.patch('/api/admin/siswa/777777', { json: { aktif: true } }), 404],
      [klien.admin.post('/api/admin/siswa', { json: { nis: '', nama_siswa: '', jenis_kelamin: 'L' } }), 400],
      [klien.guru.get('/api/admin/siswa'), 403],
      [klien.anon.get('/api/sesi'), 401],
    ];
    for (const [p, status] of kasus) {
      const r = await p;
      assert.equal(r.status, status);
      assert.ok(typeof r.data?.pesan === 'string' && r.data.pesan.length > 5, 'pesan galat harus ada');
    }
  });

  test('semua halaman memakai bahasa Indonesia, viewport responsif, dan tidak membocorkan password_hash', async () => {
    const halaman = { siswa: ['/siswa', '/siswa/rekap', '/siswa/surat', '/siswa/surat/baru', '/akun/sandi'], guru: ['/guru', '/guru/sesi', '/guru/rekap', '/akun/sandi'], admin: ['/admin', '/admin/siswa', '/admin/guru', '/admin/mapel', '/admin/akun', '/admin/sesi', '/admin/surat', '/admin/laporan'] };
    for (const [p, daftar] of Object.entries(halaman)) for (const url of daftar) {
      const r = await klien[p].get(url);
      assert.equal(r.status, 200, `${p} ${url}`);
      assert.match(r.teks, /<html lang="id">/);
      assert.match(r.teks, /name="viewport" content="width=device-width, initial-scale=1"/);
      assert.doesNotMatch(r.teks, /scrypt\$|password_hash/);
      assert.doesNotMatch(r.teks, /<script(?![^>]*\bsrc=)[^>]*>/, 'tidak ada skrip inline (CSP)');
      assert.doesNotMatch(r.teks, /\sstyle="/, 'tidak ada style inline (CSP)');
    }
    assert.equal((await klien.anon.get('/login')).status, 200);
  });
});
