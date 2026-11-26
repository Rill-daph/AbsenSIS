// Proses 1.0 (1.1 Validasi Login, 1.3 Ubah Kata Sandi). Membaca D1 (pengguna), D2 (siswa), D3 (guru); menulis D1.
import crypto from 'node:crypto';
import { AppError, bad, forbidden, wajibTeks } from '../util.js';
import { hashSandi, cocokSandi, hashPalsu } from '../security.js';

const SELECT_PENGGUNA = `SELECT p.id_pengguna, p.username, p.password_hash, p.peran, p.id_siswa, p.id_guru,
       s.nama_siswa, s.aktif, g.nama_guru
  FROM pengguna p
  LEFT JOIN siswa s ON s.id_siswa = p.id_siswa
  LEFT JOIN guru  g ON g.id_guru  = p.id_guru`;

/** Bentuk objek pengguna untuk aplikasi. password_hash TIDAK pernah ikut keluar. */
function bentukPengguna(r) {
  return {
    id_pengguna: r.id_pengguna,
    username: r.username,
    peran: r.peran,
    id_siswa: r.id_siswa ?? null,
    id_guru: r.id_guru ?? null,
    nama: r.nama_siswa ?? r.nama_guru ?? 'Administrator',
    // Skema tidak punya kolom aktif pada pengguna; akun siswa dianggap nonaktif bila siswa.aktif = false.
    aktif: r.peran === 'siswa' ? !!r.aktif : true,
    // Sidik jari hash sandi: sesi lama otomatis tidak berlaku setelah sandi diganti/direset.
    pv: crypto.createHash('sha256').update(r.password_hash).digest('base64url').slice(0, 16),
  };
}

export async function ambilPengguna(ctx, id) {
  const r = await ctx.db.query(`${SELECT_PENGGUNA} WHERE p.id_pengguna = $1`, [id]);
  return r.length ? bentukPengguna(r[0]) : null;
}

/** 1.1 Validasi Login: cocokkan hash di D1, tolak jika akun nonaktif. */
export async function login(ctx, username, sandi) {
  const u = wajibTeks(username, 'Username', { max: 50 });
  if (typeof sandi !== 'string' || !sandi) throw bad('Kata sandi wajib diisi');
  const r = await ctx.db.query(`${SELECT_PENGGUNA} WHERE p.username = $1`, [u]);
  const row = r[0];
  const cocok = await cocokSandi(sandi.slice(0, 200), row ? row.password_hash : await hashPalsu());
  if (!row || !cocok) throw new AppError(401, 'Username atau kata sandi salah');
  const user = bentukPengguna(row);
  if (!user.aktif) throw forbidden('Akun Anda dinonaktifkan. Hubungi admin kelas.');
  return user;
}

/** 1.3 Ubah Kata Sandi: sandi lama + baru, simpan hash baru. */
export async function ubahSandi(ctx, user, { sandi_lama, sandi_baru, konfirmasi } = {}) {
  if (typeof sandi_lama !== 'string' || !sandi_lama) throw bad('Kata sandi lama wajib diisi');
  const baru = wajibTeks(sandi_baru, 'Kata sandi baru', { min: 8, max: 100 });
  if (konfirmasi !== undefined && konfirmasi !== baru) throw bad('Konfirmasi kata sandi tidak sama');
  const r = await ctx.db.query('SELECT password_hash FROM pengguna WHERE id_pengguna = $1', [user.id_pengguna]);
  if (!r.length || !(await cocokSandi(sandi_lama, r[0].password_hash))) throw bad('Kata sandi lama salah');
  if (baru === sandi_lama) throw bad('Kata sandi baru harus berbeda dari yang lama');
  await ctx.db.query('UPDATE pengguna SET password_hash = $1 WHERE id_pengguna = $2', [await hashSandi(baru), user.id_pengguna]);
}

export const beranda = (peran) => ({ siswa: '/siswa', guru: '/guru', admin: '/admin' }[peran] || '/login');
