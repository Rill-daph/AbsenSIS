// Proses 1.2 Kelola Akun Pengguna (admin): buat/ubah/reset sandi, tautkan ke siswa/guru sesuai ck_pengguna_peran.
import { bad, notFound, conflict, isUnique, wajibTeks, wajibPilihan, opsiId } from '../util.js';
import { hashSandi } from '../security.js';

const POLA_USERNAME = /^[A-Za-z0-9._-]{3,50}$/;
const adaKunci = (b, k) => Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined;
const KOLOM = `p.id_pengguna, p.username, p.peran, p.id_siswa, p.id_guru, s.nis, s.nama_siswa, g.nama_guru`;
const DARI = `FROM pengguna p LEFT JOIN siswa s ON s.id_siswa = p.id_siswa LEFT JOIN guru g ON g.id_guru = p.id_guru`;

export async function daftarAkun(ctx) {
  return ctx.db.query(`SELECT ${KOLOM} ${DARI} ORDER BY p.peran, p.username`); // tanpa password_hash
}
export async function ambilAkun(ctx, id) {
  const r = await ctx.db.query(`SELECT ${KOLOM} ${DARI} WHERE p.id_pengguna = $1`, [id]);
  if (!r.length) throw notFound('Akun tidak ditemukan');
  return r[0];
}
export async function siswaTanpaAkun(ctx) {
  return ctx.db.query('SELECT s.id_siswa, s.nis, s.nama_siswa FROM siswa s WHERE NOT EXISTS (SELECT 1 FROM pengguna p WHERE p.id_siswa = s.id_siswa) ORDER BY s.nama_siswa');
}
export async function guruTanpaAkun(ctx) {
  return ctx.db.query('SELECT g.id_guru, g.nama_guru FROM guru g WHERE NOT EXISTS (SELECT 1 FROM pengguna p WHERE p.id_guru = g.id_guru) ORDER BY g.nama_guru');
}

async function validasiTautan(ctx, peran, idSiswa, idGuru) {
  if (peran === 'siswa') {
    if (!idSiswa) throw bad('Pilih siswa untuk akun berperan siswa');
    if (idGuru) throw bad('Akun siswa tidak boleh tertaut ke guru');
    if (!(await ctx.db.query('SELECT 1 FROM siswa WHERE id_siswa = $1', [idSiswa])).length) throw bad('Siswa tidak ditemukan');
  } else if (peran === 'guru') {
    if (!idGuru) throw bad('Pilih guru untuk akun berperan guru');
    if (idSiswa) throw bad('Akun guru tidak boleh tertaut ke siswa');
    if (!(await ctx.db.query('SELECT 1 FROM guru WHERE id_guru = $1', [idGuru])).length) throw bad('Guru tidak ditemukan');
  } else if (idSiswa || idGuru) throw bad('Akun admin tidak boleh tertaut ke siswa atau guru');
}
const username = (v) => {
  const u = wajibTeks(v, 'Username', { max: 50 });
  if (!POLA_USERNAME.test(u)) throw bad('Username 3–50 karakter, hanya huruf, angka, titik, garis bawah, dan strip');
  return u;
};
const sandi = (v) => wajibTeks(v, 'Kata sandi', { min: 8, max: 100 });

export async function buatAkun(ctx, b) {
  const u = username(b.username);
  const pw = sandi(b.password);
  const peran = wajibPilihan(b.peran, 'Peran', ['siswa', 'guru', 'admin']);
  const idSiswa = opsiId(b.id_siswa, 'Siswa');
  const idGuru = opsiId(b.id_guru, 'Guru');
  await validasiTautan(ctx, peran, idSiswa, idGuru);
  try {
    const r = await ctx.db.query('INSERT INTO pengguna (username, password_hash, peran, id_siswa, id_guru) VALUES ($1,$2,$3,$4,$5) RETURNING id_pengguna',
      [u, await hashSandi(pw), peran, idSiswa, idGuru]);
    return ambilAkun(ctx, r[0].id_pengguna);
  } catch (e) {
    if (isUnique(e)) throw conflict(/username/i.test(e.message) ? 'Username sudah dipakai' : 'Siswa/guru tersebut sudah memiliki akun');
    throw e;
  }
}

export async function ubahAkun(ctx, admin, id, b) {
  const ada = await ambilAkun(ctx, id);
  const peran = adaKunci(b, 'peran') ? wajibPilihan(b.peran, 'Peran', ['siswa', 'guru', 'admin']) : ada.peran;
  if (ada.id_pengguna === admin.id_pengguna && peran !== ada.peran) throw bad('Anda tidak dapat mengubah peran akun Anda sendiri');
  const peranBerubah = peran !== ada.peran;
  const idSiswa = adaKunci(b, 'id_siswa') ? opsiId(b.id_siswa, 'Siswa') : (peranBerubah ? null : ada.id_siswa);
  const idGuru = adaKunci(b, 'id_guru') ? opsiId(b.id_guru, 'Guru') : (peranBerubah ? null : ada.id_guru);
  await validasiTautan(ctx, peran, idSiswa, idGuru);
  const u = adaKunci(b, 'username') ? username(b.username) : ada.username;
  const sets = ['username=$1', 'peran=$2', 'id_siswa=$3', 'id_guru=$4'];
  const vals = [u, peran, idSiswa, idGuru];
  if (adaKunci(b, 'password') && b.password !== '') { sets.push(`password_hash=$${vals.length + 1}`); vals.push(await hashSandi(sandi(b.password))); }
  vals.push(id);
  try {
    await ctx.db.query(`UPDATE pengguna SET ${sets.join(', ')} WHERE id_pengguna=$${vals.length}`, vals);
  } catch (e) {
    if (isUnique(e)) throw conflict(/username/i.test(e.message) ? 'Username sudah dipakai' : 'Siswa/guru tersebut sudah memiliki akun');
    throw e;
  }
  return ambilAkun(ctx, id);
}
