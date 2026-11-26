// Proses 7.0 Rekap dan Laporan Kehadiran (hanya membaca). 7.1 pribadi, 7.2 per sesi, 7.3 kelas per bulan, 7.4 ekspor CSV.
// Persentase hadir = Hadir / total sesi pada periode x 100; Izin dan Sakit TIDAK dihitung hadir (aturan 10).
import { wajibBulan, rentangBulan, bad, opsiId, keISO } from '../util.js';
import { ambilSesi, wajibMilik } from './sesi.js';

const num = (v) => (v == null ? 0 : Number(v));

/** Query B pada skrip SQL: semua siswa x semua sesi pada bulan, termasuk sesi yang belum diabsen (belum_dicatat). */
async function queryKelas(ctx, bulan, { semua = false, idSiswa = null } = {}) {
  const [awal, akhir] = rentangBulan(bulan);
  const p = [awal, akhir];
  const where = ['sp.tanggal >= $1', 'sp.tanggal < $2'];
  if (!semua && !idSiswa) where.unshift('s.aktif');
  if (idSiswa) { p.push(idSiswa); where.push(`s.id_siswa = $${p.length}`); }
  const r = await ctx.db.query(`SELECT s.id_siswa, s.nis, s.nama_siswa, s.aktif,
       COUNT(*) FILTER (WHERE st.kode = 'H')        AS hadir,
       COUNT(*) FILTER (WHERE st.kode = 'I')        AS izin,
       COUNT(*) FILTER (WHERE st.kode = 'S')        AS sakit,
       COUNT(*) FILTER (WHERE st.kode = 'A')        AS alpa,
       COUNT(*) FILTER (WHERE a.id_absensi IS NULL) AS belum_dicatat,
       COUNT(*)                                     AS total_sesi,
       ROUND(100.0 * COUNT(*) FILTER (WHERE st.kode = 'H') / NULLIF(COUNT(*), 0), 1) AS persen_hadir
    FROM siswa s
    CROSS JOIN sesi_pertemuan sp
    LEFT JOIN absensi a           ON a.id_siswa = s.id_siswa AND a.id_sesi = sp.id_sesi
    LEFT JOIN status_kehadiran st ON st.id_status = a.id_status
    WHERE ${where.join(' AND ')}
    GROUP BY s.id_siswa, s.nis, s.nama_siswa
    ORDER BY s.nama_siswa`, p);
  return r.map((x) => ({ id_siswa: x.id_siswa, nis: x.nis, nama_siswa: x.nama_siswa, aktif: !!x.aktif, hadir: num(x.hadir), izin: num(x.izin), sakit: num(x.sakit), alpa: num(x.alpa),
    belum_dicatat: num(x.belum_dicatat), total_sesi: num(x.total_sesi), persen_hadir: x.persen_hadir == null ? null : Number(x.persen_hadir) }));
}

export const totalKelas = (baris) => {
  const t = baris.reduce((a, r) => ({ hadir: a.hadir + r.hadir, izin: a.izin + r.izin, sakit: a.sakit + r.sakit, alpa: a.alpa + r.alpa, belum_dicatat: a.belum_dicatat + r.belum_dicatat, total_sesi: a.total_sesi + r.total_sesi }), { hadir: 0, izin: 0, sakit: 0, alpa: 0, belum_dicatat: 0, total_sesi: 0 });
  return { ...t, persen_hadir: t.total_sesi ? Math.round((1000 * t.hadir) / t.total_sesi) / 10 : null };
};

/** 7.3 Rekap Kelas per Bulan (guru: lihat; admin: lihat + ekspor). */
export async function rekapKelas(ctx, bulan, { semua = false } = {}) {
  wajibBulan(bulan);
  const baris = await queryKelas(ctx, bulan, { semua });
  return { bulan, semua, baris, total: totalKelas(baris) };
}

/** 7.1 Rekap Pribadi Siswa: ringkasan bulan + riwayat tiap sesi + surat izin terkait. id_siswa selalu dari sesi login. */
export async function rekapSaya(ctx, user, bulan) {
  wajibBulan(bulan);
  if (!user.id_siswa) throw bad('Rekap pribadi hanya untuk akun siswa');
  const [ringkasan] = await queryKelas(ctx, bulan, { idSiswa: user.id_siswa });
  const [awal, akhir] = rentangBulan(bulan);
  const riwayat = await ctx.db.query(`SELECT sp.id_sesi, sp.tanggal, sp.jam_mulai, sp.jam_selesai, sp.topik, m.nama_mapel, a.id_absensi, st.kode, st.nama_status, a.catatan, a.id_surat
      FROM sesi_pertemuan sp JOIN mata_pelajaran m ON m.id_mapel = sp.id_mapel
      LEFT JOIN absensi a ON a.id_sesi = sp.id_sesi AND a.id_siswa = $1
      LEFT JOIN status_kehadiran st ON st.id_status = a.id_status
      WHERE sp.tanggal >= $2 AND sp.tanggal < $3 ORDER BY sp.tanggal, sp.jam_mulai, m.nama_mapel`, [user.id_siswa, awal, akhir]);
  const surat = await ctx.db.query(`SELECT id_surat, jenis_izin, tanggal_mulai, tanggal_selesai, status_verifikasi, catatan_verifikasi FROM surat_izin
      WHERE id_siswa = $1 AND tanggal_mulai < $3 AND tanggal_selesai >= $2 ORDER BY tanggal_mulai`, [user.id_siswa, awal, akhir]);
  const kosong = { hadir: 0, izin: 0, sakit: 0, alpa: 0, belum_dicatat: 0, total_sesi: 0, persen_hadir: null };
  const { id_siswa, nis, nama_siswa, aktif, ...angka } = ringkasan ?? kosong; // eslint-disable-line no-unused-vars
  return {
    bulan, ringkasan: angka,
    riwayat: riwayat.map((x) => ({ ...x, jam_mulai: String(x.jam_mulai).slice(0, 5), jam_selesai: String(x.jam_selesai).slice(0, 5), topik: x.topik ?? null, kode: x.kode ?? null, nama_status: x.nama_status ?? null, catatan: x.catatan ?? null, id_surat: x.id_surat ?? null })),
    surat,
  };
}

/** 7.2 Rekap per Sesi: kehadiran semua siswa pada satu sesi. Guru: mapel miliknya; admin: semua. */
export async function rekapSesi(ctx, user, idSesi) {
  const sesi = await ambilSesi(ctx, idSesi, user);
  wajibMilik(user, sesi.id_guru);
  const r = await ctx.db.query(`SELECT s.id_siswa, s.nis, s.nama_siswa, s.aktif, a.id_absensi, st.kode, st.nama_status, a.catatan, a.id_surat, a.dicatat_pada
      FROM siswa s LEFT JOIN absensi a ON a.id_siswa = s.id_siswa AND a.id_sesi = $1
      LEFT JOIN status_kehadiran st ON st.id_status = a.id_status
      WHERE s.aktif OR a.id_absensi IS NOT NULL ORDER BY s.nama_siswa`, [idSesi]);
  const siswa = r.map((x) => ({ id_siswa: x.id_siswa, nis: x.nis, nama_siswa: x.nama_siswa, aktif: !!x.aktif, id_absensi: x.id_absensi ?? null, kode: x.kode ?? null, nama_status: x.nama_status ?? null, catatan: x.catatan ?? null, id_surat: x.id_surat ?? null, dicatat_pada: keISO(x.dicatat_pada) }));
  const hitung = (k) => siswa.filter((s) => s.kode === k).length;
  return { sesi, siswa, ringkasan: { hadir: hitung('H'), izin: hitung('I'), sakit: hitung('S'), alpa: hitung('A'), belum_dicatat: siswa.filter((s) => !s.kode).length, total_siswa: siswa.length } };
}

/** 7.2 (pilih sesi atau mapel): ringkasan tiap sesi pada satu bulan. */
export async function ringkasanPerSesi(ctx, user, { bulan, idMapel } = {}) {
  wajibBulan(bulan);
  const [awal, akhir] = rentangBulan(bulan);
  const p = [awal, akhir];
  const where = ['sp.tanggal >= $1', 'sp.tanggal < $2'];
  if (user.peran === 'guru') { p.push(user.id_guru); where.push(`m.id_guru = $${p.length}`); }
  const mapel = opsiId(idMapel, 'Mata pelajaran');
  if (mapel) { p.push(mapel); where.push(`sp.id_mapel = $${p.length}`); }
  const aktif = (await ctx.db.query('SELECT COUNT(*) AS n FROM siswa WHERE aktif'))[0].n;
  const r = await ctx.db.query(`SELECT sp.id_sesi, sp.tanggal, sp.jam_mulai, sp.jam_selesai, sp.topik, m.nama_mapel,
       COUNT(CASE WHEN st.kode = 'H' THEN 1 END) AS hadir, COUNT(CASE WHEN st.kode = 'I' THEN 1 END) AS izin,
       COUNT(CASE WHEN st.kode = 'S' THEN 1 END) AS sakit, COUNT(CASE WHEN st.kode = 'A' THEN 1 END) AS alpa, COUNT(a.id_absensi) AS tercatat
    FROM sesi_pertemuan sp JOIN mata_pelajaran m ON m.id_mapel = sp.id_mapel
    LEFT JOIN absensi a ON a.id_sesi = sp.id_sesi LEFT JOIN status_kehadiran st ON st.id_status = a.id_status
    WHERE ${where.join(' AND ')} GROUP BY sp.id_sesi, m.id_mapel ORDER BY sp.tanggal DESC, sp.jam_mulai`, p);
  return r.map((x) => ({ id_sesi: x.id_sesi, tanggal: x.tanggal, jam_mulai: String(x.jam_mulai).slice(0, 5), jam_selesai: String(x.jam_selesai).slice(0, 5), topik: x.topik ?? null, nama_mapel: x.nama_mapel,
    hadir: num(x.hadir), izin: num(x.izin), sakit: num(x.sakit), alpa: num(x.alpa), belum_dicatat: Math.max(0, aktif - num(x.tercatat)) }));
}

// ---------------- 7.4 Ekspor CSV ----------------
const KOLOM_CSV = ['NIS', 'Nama', 'Hadir', 'Izin', 'Sakit', 'Alpa', 'Belum Dicatat', 'Total Sesi', 'Persen Hadir'];
/** Mencegah CSV/formula injection di Excel dan menutup tanda kutip dengan benar. */
export function selCsv(v) {
  let s = v == null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
export function buatCsvKelas(rekap) {
  const baris = [KOLOM_CSV, ...rekap.baris.map((r) => [r.nis, r.nama_siswa, r.hadir, r.izin, r.sakit, r.alpa, r.belum_dicatat, r.total_sesi, r.persen_hadir ?? ''])];
  return '\uFEFF' + baris.map((b) => b.map(selCsv).join(',')).join('\r\n') + '\r\n';
}
export async function ekspor(ctx, bulan, format, opsi) {
  if (format !== 'csv') throw bad('Format ekspor belum didukung. Gunakan format=csv');
  const rekap = await rekapKelas(ctx, bulan, opsi);
  return { nama: `rekap-kelas-${bulan}.csv`, isi: buatCsvKelas(rekap) };
}
