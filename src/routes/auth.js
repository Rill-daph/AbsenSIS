import { bad, AppError } from '../util.js';
import * as auth from '../services/auth.js';
import { halamanLogin, halamanSandi } from '../views/auth.js';

const nextAman = (n) => (typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') && !n.includes('\\') && !n.startsWith('/api/') ? n : null);
const KODE_GALAT = { 401: 'salah', 403: 'nonaktif', 429: 'laju', 400: 'input' };

export function daftar(r) {
  // ---- Halaman ----
  r.get('/', null, (c) => c.redirect(c.user ? auth.beranda(c.user.peran) : '/login'));
  r.get('/login', null, (c) => {
    if (c.user) return c.redirect(auth.beranda(c.user.peran));
    c.html(200, halamanLogin(c, { galat: c.query.e, next: nextAman(c.query.next) }));
  });
  r.get('/akun/sandi', '*', (c) => c.html(200, halamanSandi(c)));

  // ---- API 1.1 Validasi Login ----
  r.post('/api/auth/login', null, async (c) => {
    const { ctx } = c;
    const username = typeof c.input.username === 'string' ? c.input.username.trim() : '';
    const kunci = `${c.ip}|${username.toLowerCase()}`;
    const now = ctx.now().getTime();
    try {
      const tunggu = ctx.pembatasLogin.diblokir(kunci, now);
      if (tunggu) throw new AppError(429, `Terlalu banyak percobaan login. Coba lagi dalam ${Math.ceil(tunggu / 60)} menit.`);
      let user;
      try { user = await auth.login(ctx, c.input.username, c.input.password); } catch (e) {
        if (e.status === 401) ctx.pembatasLogin.gagal(kunci, now);
        throw e;
      }
      ctx.pembatasLogin.reset(kunci);
      c.mulaiSesi(user);
      const tujuan = nextAman(c.input.next) || auth.beranda(user.peran);
      if (c.isForm) return c.redirect(tujuan);
      return c.json(200, { pesan: 'Login berhasil', peran: user.peran, tujuan, nama: user.nama });
    } catch (e) {
      if (c.isForm && e instanceof AppError) return c.redirect(`/login?e=${KODE_GALAT[e.status] || 'salah'}`);
      throw e;
    }
  });

  // ---- API 1.4 Akhiri Sesi ----
  r.post('/api/auth/logout', '*', (c) => {
    c.akhiriSesi();
    if (c.isForm) return c.redirect('/login');
    c.json(200, { pesan: 'Anda telah keluar' });
  });

  // ---- API 1.3 Ubah Kata Sandi ----
  r.post('/api/akun/sandi', '*', async (c) => {
    if (c.input._bukanObjek) throw bad('Isi permintaan tidak valid');
    await auth.ubahSandi(c.ctx, c.user, c.input);
    const baru = await auth.ambilPengguna(c.ctx, c.user.id_pengguna);
    c.mulaiSesi(baru); // sesi lama tidak berlaku lagi karena sidik jari sandi berubah
    c.json(200, { pesan: 'Kata sandi berhasil diubah' });
  });
}
