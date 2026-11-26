import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buatEnv, isiDasar, SANDI } from './helpers.js';
import { mulaiServer, buatPendaftar } from './http.js';
import { semuaRute } from '../src/routes/index.js';

describe('tahap 2: autentikasi + middleware peran (proses 1.0)', () => {
  let env, srv, d;
  before(async () => {
    env = await buatEnv();
    d = await isiDasar(env);
    const r = buatPendaftar();
    r.get('/uji/admin', ['admin'], (c) => c.json(200, { ok: true }));
    r.get('/api/uji/guru', ['guru', 'admin'], (c) => c.json(200, { ok: true }));
    srv = await mulaiServer(env, { rute: [...semuaRute(), ...r.daftar] });
  });
  after(async () => { await srv.tutup(); await env.tutup(); });

  test('1.1 tanpa login: API 401, halaman diarahkan ke /login?next=', async () => {
    const k = srv.buatKlien();
    const api = await k.get('/api/uji/guru');
    assert.equal(api.status, 401);
    assert.match(api.data.pesan, /login/i);
    const hal = await k.get('/uji/admin');
    assert.equal(hal.status, 303);
    assert.equal(hal.lokasi, '/login?next=%2Fuji%2Fadmin');
  });

  test('1.1 login berhasil: cookie HttpOnly+SameSite, tujuan sesuai peran, tanpa password_hash', async () => {
    const k = srv.buatKlien();
    await k.segarkanCsrf();
    const r = await k.post('/api/auth/login', { json: { username: 'budi', password: SANDI } });
    assert.equal(r.status, 200);
    assert.equal(r.data.tujuan, '/guru');
    const sc = r.headers.getSetCookie().find((c) => c.startsWith('sesi='));
    assert.match(sc, /HttpOnly/);
    assert.match(sc, /SameSite=Lax/);
    assert.doesNotMatch(JSON.stringify(r.data), /scrypt|password_hash/);
    const tujuanSiswa = await srv.buatKlien().login('2026001');
    assert.equal(tujuanSiswa.data.tujuan, '/siswa');
    const tujuanAdmin = await srv.buatKlien().login('admin');
    assert.equal(tujuanAdmin.data.tujuan, '/admin');
  });

  test('1.1 salah sandi dan username tak dikenal menghasilkan pesan yang sama (anti enumerasi)', async () => {
    const a = srv.buatKlien(); await a.segarkanCsrf();
    const b = srv.buatKlien(); await b.segarkanCsrf();
    const r1 = await a.post('/api/auth/login', { json: { username: 'budi', password: 'salah-salah' } });
    const r2 = await b.post('/api/auth/login', { json: { username: 'tidak-ada', password: 'salah-salah' } });
    assert.equal(r1.status, 401); assert.equal(r2.status, 401);
    assert.equal(r1.data.pesan, r2.data.pesan);
  });

  test('1.1 akun siswa nonaktif ditolak login (403) dan sesi yang sedang berjalan langsung tidak berlaku', async () => {
    const k = srv.buatKlien();
    assert.equal((await k.login('2026003')).status, 200);
    assert.equal((await k.get('/api/uji/guru')).status, 403, 'siswa bukan guru/admin');
    await env.db.query('UPDATE siswa SET aktif = $1 WHERE id_siswa = $2', [false, d.siswa[2]]);
    const lagi = await k.get('/akun/sandi');
    assert.equal(lagi.status, 303, 'sesi lama ditolak setelah dinonaktifkan');
    const baru = srv.buatKlien(); await baru.segarkanCsrf();
    const r = await baru.post('/api/auth/login', { json: { username: '2026003', password: SANDI } });
    assert.equal(r.status, 403);
    assert.match(r.data.pesan, /dinonaktifkan/);
    await env.db.query('UPDATE siswa SET aktif = $1 WHERE id_siswa = $2', [true, d.siswa[2]]);
  });

  test('pembatas laju: 5 kegagalan memblokir (429) walau sandi benar', async () => {
    const k = srv.buatKlien(); await k.segarkanCsrf();
    for (let i = 0; i < 5; i++) assert.equal((await k.post('/api/auth/login', { json: { username: 'sari', password: 'salah-salah' } })).status, 401);
    const r = await k.post('/api/auth/login', { json: { username: 'sari', password: SANDI } });
    assert.equal(r.status, 429);
    assert.match(r.data.pesan, /Terlalu banyak/);
    const lain = srv.buatKlien();
    assert.equal((await lain.login('budi')).status, 200, 'pengguna lain tidak terdampak');
  });

  test('CSRF: tanpa token, token salah, dan Origin lintas situs ditolak', async () => {
    const k = srv.buatKlien();
    await k.login('budi');
    const tanpa = await k.post('/api/akun/sandi', { csrf: false, json: { sandi_lama: SANDI, sandi_baru: 'baru12345' } });
    assert.equal(tanpa.status, 403);
    const salah = await k.post('/api/akun/sandi', { headers: { 'x-csrf-token': 'palsu' }, json: { sandi_lama: SANDI, sandi_baru: 'baru12345' } });
    assert.equal(salah.status, 403);
    const lintas = await k.post('/api/akun/sandi', { headers: { origin: 'https://jahat.example' }, json: { sandi_lama: SANDI, sandi_baru: 'baru12345' } });
    assert.equal(lintas.status, 403);
    const anon = srv.buatKlien();
    assert.equal((await anon.post('/api/auth/login', { csrf: false, json: { username: 'budi', password: SANDI } })).status, 403, 'login juga dilindungi CSRF');
  });

  test('peran: guru dilarang ke rute admin (403), admin boleh ke rute guru+admin', async () => {
    const g = srv.buatKlien(); await g.login('budi');
    assert.equal((await g.get('/uji/admin')).status, 403);
    const a = srv.buatKlien(); await a.login('admin');
    assert.equal((await a.get('/uji/admin')).status, 200);
    assert.equal((await a.get('/api/uji/guru')).status, 200);
  });

  test('1.3 ubah sandi: validasi, sesi lama tidak berlaku, sandi baru bisa dipakai', async () => {
    const lama = srv.buatKlien(); await lama.login('2026002');
    const k = srv.buatKlien(); await k.login('2026002');
    assert.equal((await k.post('/api/akun/sandi', { json: { sandi_lama: 'bukan-sandi', sandi_baru: 'baru12345' } })).status, 400);
    assert.equal((await k.post('/api/akun/sandi', { json: { sandi_lama: SANDI, sandi_baru: 'pendek' } })).status, 400);
    assert.equal((await k.post('/api/akun/sandi', { json: { sandi_lama: SANDI, sandi_baru: SANDI } })).status, 400);
    assert.equal((await k.post('/api/akun/sandi', { json: { sandi_lama: SANDI, sandi_baru: 'baru12345', konfirmasi: 'beda' } })).status, 400);
    const ok = await k.post('/api/akun/sandi', { json: { sandi_lama: SANDI, sandi_baru: 'baru12345', konfirmasi: 'baru12345' } });
    assert.equal(ok.status, 200);
    assert.equal((await k.get('/akun/sandi')).status, 200, 'sesi yang mengubah sandi tetap login');
    assert.equal((await lama.get('/akun/sandi')).status, 303, 'sesi lain dicabut');
    assert.equal((await srv.buatKlien().login('2026002', SANDI)).status, 401);
    assert.equal((await srv.buatKlien().login('2026002', 'baru12345')).status, 200);
    await env.db.query("UPDATE pengguna SET password_hash=(SELECT password_hash FROM pengguna WHERE username='2026001') WHERE username='2026002'");
  });

  test('1.4 logout menghapus sesi (JSON dan form), form login mengalihkan dan menolak open redirect', async () => {
    const k = srv.buatKlien(); await k.login('admin');
    const out = await k.post('/api/auth/logout', { json: {} });
    assert.equal(out.status, 200);
    assert.equal((await k.get('/uji/admin')).status, 303);

    const f = srv.buatKlien(); await f.segarkanCsrf();
    const ok = await f.post('/api/auth/login', { form: { username: 'admin', password: SANDI, _csrf: f.token, next: '/admin/surat' } });
    assert.equal(ok.status, 303); assert.equal(ok.lokasi, '/admin/surat');
    const f2 = srv.buatKlien(); await f2.segarkanCsrf();
    const jahat = await f2.post('/api/auth/login', { form: { username: 'admin', password: SANDI, _csrf: f2.token, next: '//jahat.example' } });
    assert.equal(jahat.lokasi, '/admin');
    const f3 = srv.buatKlien(); await f3.segarkanCsrf();
    const salah = await f3.post('/api/auth/login', { form: { username: 'admin', password: 'x', _csrf: f3.token } });
    assert.equal(salah.lokasi, '/login?e=salah');
    const hal = await f3.get('/login?e=salah');
    assert.match(hal.teks, /Username atau kata sandi salah/);
    const keluar = await f.post('/api/auth/logout', { form: { _csrf: (await f.segarkanCsrf()) } });
    assert.equal(keluar.lokasi, '/login');
  });

  test('header keamanan, 404/405, body JSON rusak', async () => {
    const k = srv.buatKlien(); await k.segarkanCsrf();
    const r = await k.get('/login');
    assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
    assert.match(r.headers.get('content-security-policy'), /default-src 'self'/);
    assert.equal(r.headers.get('x-frame-options'), 'DENY');
    assert.equal((await k.get('/tidak-ada')).status, 404);
    assert.equal((await k.get('/api/auth/login')).status, 405);
    const rusak = await k.post('/api/auth/login', { rawBody: '{bukan json', tipe: 'application/json' });
    assert.equal(rusak.status, 400);
    const css = await k.get('/static/app.css');
    assert.equal(css.status, 200);
    assert.equal((await k.get('/static/..%2Fsrc%2Fconfig.js')).status, 404);
  });
});
