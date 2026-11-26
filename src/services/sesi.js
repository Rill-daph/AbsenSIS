// Proses 3.0 Kelola Sesi Pertemuan: 3.1 Buat, 3.2 Ubah/Hapus, 3.3 Lihat Jadwal. Guru (mapel miliknya) dan admin (semua).
import { bad, notFound, forbidden, conflict, isUnique, wajibId, opsiId, wajibTanggal, wajibBulan, opsiTeks, normJam, jam, rentangBulan } from '../util.js';

const KOLOM = `sp.id_sesi, sp.id_mapel, sp.tanggal, sp.jam_mulai, sp.jam_selesai, sp.topik, m.nama_mapel, m.id_guru, g.nama_guru,
  (SELECT COUNT(*) FROM absensi a WHERE a.id_sesi = sp.id_sesi) AS jumlah_absensi`;
const DARI = `FROM sesi_pertemuan sp JOIN mata_pelajaran m ON m.id_mapel = sp.id_mapel JOIN guru g ON g.id_guru = m.id_guru`;
const adaKunci = (b, k) => Object.prototype.hasOwnProperty.call(b, k) && b[k] !== undefined;

export const milikGuru = (user, idGuruMapel) => user.peran === 'admin' || (user.peran === 'guru' && user.id_guru === idGuruMapel);
/** Guru hanya boleh bertindak pada sesi/mapel miliknya; admin pada semuanya. */
export function wajibMilik(user, idGuruMapel) {
  if (!milikGuru(user, idGuruMapel)) throw forbidden('Anda hanya dapat mengelola sesi pada mata pelajaran yang Anda ampu');
}

const bentuk = (r, user) => ({
  id_sesi: r.id_sesi, id_mapel: r.id_mapel, nama_mapel: r.nama_mapel, id_guru: r.id_guru, nama_guru: r.nama_guru,
  tanggal: r.tanggal, jam_mulai: jam(r.jam_mulai), jam_selesai: jam(r.jam_selesai), topik: r.topik ?? null,
  jumlah_absensi: r.jumlah_absensi, bisa_ubah: milikGuru(user, r.id_guru),
});

/** Ambil sesi apa adanya (404 bila tidak ada). Pemeriksaan hak akses dilakukan pemanggil dengan wajibMilik. */
export async function ambilSesi(ctx, id, user) {
  const r = await ctx.db.query(`SELECT ${KOLOM} ${DARI} WHERE sp.id_sesi = $1`, [id]);
  if (!r.length) throw notFound('Sesi pertemuan tidak ditemukan');
  return bentuk(r[0], user ?? { peran: 'admin' });
}

export async function mapelUntuk(ctx, user) {
  if (user.peran === 'admin') return ctx.db.query('SELECT m.id_mapel, m.nama_mapel, m.id_guru, g.nama_guru FROM mata_pelajaran m JOIN guru g ON g.id_guru = m.id_guru ORDER BY m.nama_mapel');
  return ctx.db.query('SELECT m.id_mapel, m.nama_mapel, m.id_guru, g.nama_guru FROM mata_pelajaran m JOIN guru g ON g.id_guru = m.id_guru WHERE m.id_guru = $1 ORDER BY m.nama_mapel', [user.id_guru]);
}

/** 3.3 Lihat Jadwal: filter tanggal / dari-sampai / bulan / mapel. Guru hanya melihat mapel miliknya. */
export async function daftarSesi(ctx, user, f = {}) {
  const where = [], p = [];
  const tambah = (sql, v) => { p.push(v); where.push(sql.replace('?', `$${p.length}`)); };
  if (user.peran === 'guru') tambah('m.id_guru = ?', user.id_guru);
  if (f.tanggal) tambah('sp.tanggal = ?', wajibTanggal(f.tanggal, 'Tanggal'));
  if (f.dari) tambah('sp.tanggal >= ?', wajibTanggal(f.dari, 'Tanggal awal'));
  if (f.sampai) tambah('sp.tanggal <= ?', wajibTanggal(f.sampai, 'Tanggal akhir'));
  if (f.bulan) { const [a, b] = rentangBulan(wajibBulan(f.bulan)); tambah('sp.tanggal >= ?', a); tambah('sp.tanggal < ?', b); }
  const idMapel = opsiId(f.id_mapel, 'Mata pelajaran');
  if (idMapel) tambah('sp.id_mapel = ?', idMapel);
  const r = await ctx.db.query(`SELECT ${KOLOM} ${DARI} ${where.length ? 'WHERE ' + where.join(' AND ') : ''} ORDER BY sp.tanggal DESC, sp.jam_mulai, m.nama_mapel`, p);
  return r.map((x) => bentuk(x, user));
}

function bacaJam(b, kunci, label, bawaan) {
  const v = adaKunci(b, kunci) ? normJam(b[kunci]) : bawaan;
  if (!v) throw bad(`${label} harus berformat JJ:MM (contoh 07:30)`);
  return v;
}

/** 3.1 Buat Sesi (cek bentrok lewat UNIQUE id_mapel, tanggal, jam_mulai). */
export async function buatSesi(ctx, user, b) {
  const idMapel = wajibId(b.id_mapel, 'Mata pelajaran');
  const mapel = await ctx.db.query('SELECT id_mapel, id_guru FROM mata_pelajaran WHERE id_mapel = $1', [idMapel]);
  if (!mapel.length) throw bad('Mata pelajaran tidak ditemukan');
  wajibMilik(user, mapel[0].id_guru);
  const tanggal = wajibTanggal(b.tanggal, 'Tanggal');
  const mulai = bacaJam(b, 'jam_mulai', 'Jam mulai');
  const selesai = bacaJam(b, 'jam_selesai', 'Jam selesai');
  if (selesai <= mulai) throw bad('Jam selesai harus lebih besar dari jam mulai');
  const topik = opsiTeks(b.topik, 'Topik', { max: 200 });
  try {
    const r = await ctx.db.query('INSERT INTO sesi_pertemuan (id_mapel, tanggal, jam_mulai, jam_selesai, topik) VALUES ($1,$2,$3,$4,$5) RETURNING id_sesi', [idMapel, tanggal, mulai, selesai, topik]);
    return ambilSesi(ctx, r[0].id_sesi, user);
  } catch (e) {
    if (isUnique(e)) throw conflict('Sesi untuk mata pelajaran, tanggal, dan jam mulai tersebut sudah ada');
    throw e;
  }
}

/** 3.2 Ubah Sesi. Bila sudah ada absensi, mapel dan tanggal dikunci agar data absensi tidak menjadi tidak konsisten. */
export async function ubahSesi(ctx, user, id, b) {
  const ada = await ambilSesi(ctx, id, user);
  wajibMilik(user, ada.id_guru);
  const idMapel = adaKunci(b, 'id_mapel') ? wajibId(b.id_mapel, 'Mata pelajaran') : ada.id_mapel;
  const tanggal = adaKunci(b, 'tanggal') ? wajibTanggal(b.tanggal, 'Tanggal') : ada.tanggal;
  if (ada.jumlah_absensi > 0 && (idMapel !== ada.id_mapel || tanggal !== ada.tanggal)) {
    throw conflict(`Mata pelajaran dan tanggal tidak dapat diubah karena sesi sudah memiliki ${ada.jumlah_absensi} data absensi. Hapus sesi lalu buat ulang bila memang perlu.`);
  }
  if (idMapel !== ada.id_mapel) {
    const m = await ctx.db.query('SELECT id_guru FROM mata_pelajaran WHERE id_mapel = $1', [idMapel]);
    if (!m.length) throw bad('Mata pelajaran tidak ditemukan');
    wajibMilik(user, m[0].id_guru);
  }
  const mulai = bacaJam(b, 'jam_mulai', 'Jam mulai', normJam(ada.jam_mulai));
  const selesai = bacaJam(b, 'jam_selesai', 'Jam selesai', normJam(ada.jam_selesai));
  if (selesai <= mulai) throw bad('Jam selesai harus lebih besar dari jam mulai');
  const topik = adaKunci(b, 'topik') ? opsiTeks(b.topik, 'Topik', { max: 200 }) : ada.topik;
  try {
    await ctx.db.query('UPDATE sesi_pertemuan SET id_mapel=$1, tanggal=$2, jam_mulai=$3, jam_selesai=$4, topik=$5 WHERE id_sesi=$6', [idMapel, tanggal, mulai, selesai, topik, id]);
  } catch (e) {
    if (isUnique(e)) throw conflict('Sesi untuk mata pelajaran, tanggal, dan jam mulai tersebut sudah ada');
    throw e;
  }
  return ambilSesi(ctx, id, user);
}

/** 3.2 Hapus Sesi: absensinya ikut terhapus (ON DELETE CASCADE) sehingga butuh konfirmasi bila sudah ada absensi. */
export async function hapusSesi(ctx, user, id, { konfirmasi = false } = {}) {
  const ada = await ambilSesi(ctx, id, user);
  wajibMilik(user, ada.id_guru);
  if (ada.jumlah_absensi > 0 && !konfirmasi) {
    throw conflict(`Sesi ini sudah memiliki ${ada.jumlah_absensi} data absensi yang akan ikut terhapus permanen.`, { perlu_konfirmasi: true, jumlah_absensi: ada.jumlah_absensi });
  }
  await ctx.db.query('DELETE FROM sesi_pertemuan WHERE id_sesi = $1', [id]);
  return { jumlah_absensi_terhapus: ada.jumlah_absensi };
}
