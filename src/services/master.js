// Proses 2.0 Kelola Data Master: 2.1 Siswa, 2.2 Guru, 2.3 Mata Pelajaran. Admin saja.
// Sesuai matriks CRUD blueprint: hanya Create/Read/Update. Siswa dinonaktifkan (aktif=false), tidak dihapus.
import { bad, notFound, conflict, isUnique, isFk, wajibTeks, opsiTeks, wajibPilihan, wajibId, boolean } from '../util.js';

const adaKunci = (b, k) => Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined;

// ---------------- 2.1 Siswa ----------------
export async function daftarSiswa(ctx) {
  const r = await ctx.db.query(`SELECT s.id_siswa, s.nis, s.nama_siswa, s.jenis_kelamin, s.aktif, p.username
      FROM siswa s LEFT JOIN pengguna p ON p.id_siswa = s.id_siswa ORDER BY s.nama_siswa`);
  return r.map((x) => ({ ...x, aktif: !!x.aktif, username: x.username ?? null }));
}
export async function ambilSiswa(ctx, id) {
  const r = await ctx.db.query('SELECT id_siswa, nis, nama_siswa, jenis_kelamin, aktif FROM siswa WHERE id_siswa = $1', [id]);
  if (!r.length) throw notFound('Siswa tidak ditemukan');
  return { ...r[0], aktif: !!r[0].aktif };
}
export async function buatSiswa(ctx, b) {
  const nis = wajibTeks(b.nis, 'NIS', { max: 20 });
  const nama = wajibTeks(b.nama_siswa, 'Nama siswa', { max: 100 });
  const jk = wajibPilihan(b.jenis_kelamin, 'Jenis kelamin', ['L', 'P']);
  try {
    const r = await ctx.db.query('INSERT INTO siswa (nis, nama_siswa, jenis_kelamin) VALUES ($1,$2,$3) RETURNING id_siswa, nis, nama_siswa, jenis_kelamin, aktif', [nis, nama, jk]);
    return { ...r[0], aktif: !!r[0].aktif };
  } catch (e) {
    if (isUnique(e)) throw conflict('NIS sudah terdaftar');
    throw e;
  }
}
export async function ubahSiswa(ctx, id, b) {
  const ada = await ambilSiswa(ctx, id);
  const n = {
    nis: adaKunci(b, 'nis') ? wajibTeks(b.nis, 'NIS', { max: 20 }) : ada.nis,
    nama_siswa: adaKunci(b, 'nama_siswa') ? wajibTeks(b.nama_siswa, 'Nama siswa', { max: 100 }) : ada.nama_siswa,
    jenis_kelamin: adaKunci(b, 'jenis_kelamin') ? wajibPilihan(b.jenis_kelamin, 'Jenis kelamin', ['L', 'P']) : ada.jenis_kelamin,
    aktif: adaKunci(b, 'aktif') ? boolean(b.aktif, 'Status aktif') : ada.aktif,
  };
  try {
    const r = await ctx.db.query('UPDATE siswa SET nis=$1, nama_siswa=$2, jenis_kelamin=$3, aktif=$4 WHERE id_siswa=$5 RETURNING id_siswa, nis, nama_siswa, jenis_kelamin, aktif', [n.nis, n.nama_siswa, n.jenis_kelamin, n.aktif, id]);
    return { ...r[0], aktif: !!r[0].aktif };
  } catch (e) {
    if (isUnique(e)) throw conflict('NIS sudah dipakai siswa lain');
    throw e;
  }
}

// ---------------- 2.2 Guru ----------------
export async function daftarGuru(ctx) {
  const g = await ctx.db.query('SELECT g.id_guru, g.nip, g.nama_guru, p.username FROM guru g LEFT JOIN pengguna p ON p.id_guru = g.id_guru ORDER BY g.nama_guru');
  const m = await ctx.db.query('SELECT id_guru, nama_mapel FROM mata_pelajaran ORDER BY nama_mapel');
  return g.map((x) => ({ ...x, nip: x.nip ?? null, username: x.username ?? null, mapel: m.filter((y) => y.id_guru === x.id_guru).map((y) => y.nama_mapel) }));
}
export async function ambilGuru(ctx, id) {
  const r = await ctx.db.query('SELECT id_guru, nip, nama_guru FROM guru WHERE id_guru = $1', [id]);
  if (!r.length) throw notFound('Guru tidak ditemukan');
  return r[0];
}
export async function buatGuru(ctx, b) {
  const nip = opsiTeks(b.nip, 'NIP', { max: 25 });
  const nama = wajibTeks(b.nama_guru, 'Nama guru', { max: 100 });
  try {
    return (await ctx.db.query('INSERT INTO guru (nip, nama_guru) VALUES ($1,$2) RETURNING id_guru, nip, nama_guru', [nip, nama]))[0];
  } catch (e) {
    if (isUnique(e)) throw conflict('NIP sudah terdaftar');
    throw e;
  }
}
export async function ubahGuru(ctx, id, b) {
  const ada = await ambilGuru(ctx, id);
  const nip = adaKunci(b, 'nip') ? opsiTeks(b.nip, 'NIP', { max: 25 }) : ada.nip;
  const nama = adaKunci(b, 'nama_guru') ? wajibTeks(b.nama_guru, 'Nama guru', { max: 100 }) : ada.nama_guru;
  try {
    return (await ctx.db.query('UPDATE guru SET nip=$1, nama_guru=$2 WHERE id_guru=$3 RETURNING id_guru, nip, nama_guru', [nip, nama, id]))[0];
  } catch (e) {
    if (isUnique(e)) throw conflict('NIP sudah dipakai guru lain');
    throw e;
  }
}

// ---------------- 2.3 Mata Pelajaran ----------------
export async function daftarMapel(ctx) {
  return ctx.db.query('SELECT m.id_mapel, m.nama_mapel, m.id_guru, g.nama_guru FROM mata_pelajaran m JOIN guru g ON g.id_guru = m.id_guru ORDER BY m.nama_mapel');
}
export async function ambilMapel(ctx, id) {
  const r = await ctx.db.query('SELECT m.id_mapel, m.nama_mapel, m.id_guru, g.nama_guru FROM mata_pelajaran m JOIN guru g ON g.id_guru = m.id_guru WHERE m.id_mapel = $1', [id]);
  if (!r.length) throw notFound('Mata pelajaran tidak ditemukan');
  return r[0];
}
async function pastikanGuru(ctx, idGuru) {
  const r = await ctx.db.query('SELECT 1 FROM guru WHERE id_guru = $1', [idGuru]);
  if (!r.length) throw bad('Guru pengampu tidak ditemukan');
}
export async function buatMapel(ctx, b) {
  const nama = wajibTeks(b.nama_mapel, 'Nama mata pelajaran', { max: 100 });
  const idGuru = wajibId(b.id_guru, 'Guru pengampu');
  await pastikanGuru(ctx, idGuru);
  try {
    const r = await ctx.db.query('INSERT INTO mata_pelajaran (nama_mapel, id_guru) VALUES ($1,$2) RETURNING id_mapel', [nama, idGuru]);
    return ambilMapel(ctx, r[0].id_mapel);
  } catch (e) {
    if (isUnique(e)) throw conflict('Nama mata pelajaran sudah ada');
    if (isFk(e)) throw bad('Guru pengampu tidak ditemukan');
    throw e;
  }
}
export async function ubahMapel(ctx, id, b) {
  const ada = await ambilMapel(ctx, id);
  const nama = adaKunci(b, 'nama_mapel') ? wajibTeks(b.nama_mapel, 'Nama mata pelajaran', { max: 100 }) : ada.nama_mapel;
  const idGuru = adaKunci(b, 'id_guru') ? wajibId(b.id_guru, 'Guru pengampu') : ada.id_guru;
  await pastikanGuru(ctx, idGuru);
  try {
    await ctx.db.query('UPDATE mata_pelajaran SET nama_mapel=$1, id_guru=$2 WHERE id_mapel=$3', [nama, idGuru, id]);
    return ambilMapel(ctx, id);
  } catch (e) {
    if (isUnique(e)) throw conflict('Nama mata pelajaran sudah ada');
    throw e;
  }
}
