// Proses 5.0 Ajukan Surat Izin (siswa) dan 6.0 Verifikasi Surat Izin (admin).
// Berkas disimpan di storage privat (D9); database hanya menyimpan metadata dan path.
import crypto from 'node:crypto';
import { AppError, bad, notFound, conflict, forbidden, wajibTeks, wajibPilihan, wajibTanggal, opsiTeks, hariIni, tambahHari, keISO } from '../util.js';
import { daftarStatus } from './absensi.js';

export const BATAS_BERLAKU_SURUT_HARI = 7;
const TIPE = {
  pdf: { mime: 'application/pdf', magic: [0x25, 0x50, 0x44, 0x46] },
  jpg: { mime: 'image/jpeg', magic: [0xff, 0xd8, 0xff] },
  png: { mime: 'image/png', magic: [0x89, 0x50, 0x4e, 0x47] },
};
export const STATUS_SURAT = ['menunggu', 'disetujui', 'ditolak'];

const KOLOM = `si.id_surat, si.id_siswa, si.jenis_izin, si.tanggal_mulai, si.tanggal_selesai, si.alasan, si.nama_file_asli, si.path_file,
  si.tipe_mime, si.ukuran_byte, si.diunggah_pada, si.status_verifikasi, si.diverifikasi_oleh, si.diverifikasi_pada, si.catatan_verifikasi`;

/** path_file adalah detail internal storage dan tidak dikirim ke klien. */
export function bentukSurat(r) {
  return {
    id_surat: r.id_surat, id_siswa: r.id_siswa, jenis_izin: r.jenis_izin, tanggal_mulai: r.tanggal_mulai, tanggal_selesai: r.tanggal_selesai,
    alasan: r.alasan, nama_file_asli: r.nama_file_asli, tipe_mime: r.tipe_mime, ukuran_byte: r.ukuran_byte,
    diunggah_pada: keISO(r.diunggah_pada), status_verifikasi: r.status_verifikasi, diverifikasi_pada: keISO(r.diverifikasi_pada),
    catatan_verifikasi: r.catatan_verifikasi ?? null,
    ...(r.nama_siswa !== undefined ? { nama_siswa: r.nama_siswa, nis: r.nis } : {}),
  };
}

// ---------------- 5.2 Validasi berkas ----------------
/** Periksa ekstensi, Content-Type, ukuran, DAN magic bytes. Nama file dari klien tidak dipercaya. */
export function validasiBerkas(file, maksByte) {
  if (!file || !file.data || !file.data.length) throw bad('Berkas surat wajib diunggah');
  if (file.data.length > maksByte) throw new AppError(413, `Ukuran berkas melebihi batas ${Math.round(maksByte / 1048576)} MB`);
  const ext = (String(file.filename || '').split('.').pop() || '').toLowerCase();
  const kunci = ext === 'jpeg' ? 'jpg' : ext;
  const t = TIPE[kunci];
  if (!t) throw bad('Jenis berkas tidak diizinkan. Gunakan PDF, JPG, atau PNG');
  if (file.contentType !== t.mime) throw bad('Tipe konten berkas tidak sesuai dengan ekstensinya');
  if (!t.magic.every((b, i) => file.data[i] === b)) throw bad('Isi berkas tidak sesuai dengan tipenya (berkas rusak atau disamarkan)');
  return { ext: kunci, mime: t.mime };
}
function namaAsli(nama, ext) {
  const dasar = String(nama || '').split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, 255);
  return dasar || `surat.${ext}`;
}

// ---------------- 5.1 - 5.3 Ajukan ----------------
export async function ajukanSurat(ctx, user, input, file) {
  // 5.1 Isi formulir
  const jenis = wajibPilihan(input.jenis_izin, 'Jenis surat', ['izin', 'sakit']);
  const mulai = wajibTanggal(input.tanggal_mulai, 'Tanggal mulai');
  const selesai = wajibTanggal(input.tanggal_selesai, 'Tanggal selesai');
  const alasan = wajibTeks(input.alasan, 'Alasan', { max: 500 });
  if (selesai < mulai) throw bad('Tanggal selesai tidak boleh lebih awal dari tanggal mulai');
  const hari = hariIni(ctx);
  if (mulai < tambahHari(hari, -BATAS_BERLAKU_SURUT_HARI)) throw bad(`Surat hanya boleh berlaku surut maksimal ${BATAS_BERLAKU_SURUT_HARI} hari dari hari ini`);
  const tumpang = await ctx.db.query(
    "SELECT id_surat, tanggal_mulai, tanggal_selesai, status_verifikasi FROM surat_izin WHERE id_siswa = $1 AND status_verifikasi IN ('menunggu','disetujui') AND tanggal_mulai <= $2 AND tanggal_selesai >= $3 LIMIT 1",
    [user.id_siswa, selesai, mulai]);
  if (tumpang.length) throw conflict(`Rentang tanggal tumpang tindih dengan pengajuan lain (${tumpang[0].tanggal_mulai} s.d. ${tumpang[0].tanggal_selesai}, status ${tumpang[0].status_verifikasi})`);

  // 5.2 Validasi dan unggah berkas -> D9
  const v = validasiBerkas(file, ctx.config.maxUploadBytes);
  const path = `surat/${hari.slice(0, 4)}/${hari.slice(5, 7)}/${crypto.randomUUID()}.${v.ext}`;
  await ctx.storage.put(path, file.data);

  // 5.3 Simpan pengajuan -> D8; bila gagal, hapus berkas agar tidak menjadi yatim
  try {
    const r = await ctx.db.query(
      `INSERT INTO surat_izin (id_siswa, jenis_izin, tanggal_mulai, tanggal_selesai, alasan, nama_file_asli, path_file, tipe_mime, ukuran_byte, diunggah_pada, status_verifikasi)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'menunggu')
       RETURNING id_surat, id_siswa, jenis_izin, tanggal_mulai, tanggal_selesai, alasan, nama_file_asli, tipe_mime, ukuran_byte, diunggah_pada, status_verifikasi, diverifikasi_pada, catatan_verifikasi`,
      [user.id_siswa, jenis, mulai, selesai, alasan, namaAsli(file.filename, v.ext), path, v.mime, file.data.length, ctx.now().toISOString()]);
    return bentukSurat(r[0]);
  } catch (e) {
    await ctx.storage.remove(path).catch(() => {});
    throw e;
  }
}

// ---------------- 5.4 Riwayat ----------------
export async function riwayatSaya(ctx, user) {
  const r = await ctx.db.query(`SELECT ${KOLOM} FROM surat_izin si WHERE si.id_siswa = $1 ORDER BY si.diunggah_pada DESC, si.id_surat DESC`, [user.id_siswa]);
  return r.map(bentukSurat);
}

/** Hanya surat berstatus menunggu milik sendiri; berkasnya ikut dihapus. */
export async function hapusSurat(ctx, user, id) {
  const r = await ctx.db.query('DELETE FROM surat_izin WHERE id_surat = $1 AND id_siswa = $2 AND status_verifikasi = $3 RETURNING path_file', [id, user.id_siswa, 'menunggu']);
  if (!r.length) {
    const ada = await ctx.db.query('SELECT status_verifikasi FROM surat_izin WHERE id_surat = $1 AND id_siswa = $2', [id, user.id_siswa]);
    if (!ada.length) throw notFound('Surat tidak ditemukan');
    throw conflict('Surat yang sudah diputuskan tidak dapat dihapus atau diubah');
  }
  await ctx.storage.remove(r[0].path_file).catch((e) => console.error('[surat] gagal menghapus berkas', e.message));
}

/** Unduh/tampil berkas: pemilik surat atau admin. Siswa lain mendapat 404 (tidak membocorkan keberadaan). */
export async function ambilBerkas(ctx, user, id) {
  const r = await ctx.db.query('SELECT id_surat, id_siswa, nama_file_asli, path_file, tipe_mime FROM surat_izin WHERE id_surat = $1', [id]);
  if (!r.length || (user.peran === 'siswa' && r[0].id_siswa !== user.id_siswa)) throw notFound('Surat tidak ditemukan');
  if (user.peran !== 'siswa' && user.peran !== 'admin') throw forbidden();
  try {
    return { buffer: await ctx.storage.get(r[0].path_file), nama: r[0].nama_file_asli, mime: r[0].tipe_mime, id_surat: r[0].id_surat };
  } catch (e) {
    if (e.code === 'ENOENT') throw notFound('Berkas fisik surat tidak ditemukan di penyimpanan');
    throw e;
  }
}

// ---------------- 6.1 - 6.2 Admin ----------------
export async function daftarAdmin(ctx, { status } = {}) {
  const p = [];
  let where = '';
  if (status) { p.push(wajibPilihan(status, 'Status', STATUS_SURAT)); where = 'WHERE si.status_verifikasi = $1'; }
  const urut = status === 'menunggu' ? 'ASC' : 'DESC';
  const r = await ctx.db.query(`SELECT ${KOLOM}, s.nama_siswa, s.nis FROM surat_izin si JOIN siswa s ON s.id_siswa = si.id_siswa ${where} ORDER BY si.diunggah_pada ${urut}, si.id_surat ${urut}`, p);
  return r.map(bentukSurat);
}
export async function detailAdmin(ctx, id) {
  const r = await ctx.db.query(`SELECT ${KOLOM}, s.nama_siswa, s.nis FROM surat_izin si JOIN siswa s ON s.id_siswa = si.id_siswa WHERE si.id_surat = $1`, [id]);
  if (!r.length) throw notFound('Surat tidak ditemukan');
  return bentukSurat(r[0]);
}
export async function jumlahMenunggu(ctx) {
  return (await ctx.db.query("SELECT COUNT(*) AS n FROM surat_izin WHERE status_verifikasi = 'menunggu'"))[0].n;
}

/** Pratinjau dampak penyetujuan: berapa sesi akan diisi dan berapa yang dilewati karena sudah Hadir. */
export async function pratinjauSinkron(ctx, surat) {
  const hari = hariIni(ctx);
  const akhir = surat.tanggal_selesai < hari ? surat.tanggal_selesai : hari;
  const status = await daftarStatus(ctx.db.query);
  const sesi = surat.tanggal_mulai <= akhir
    ? await ctx.db.query('SELECT sp.id_sesi, a.id_status FROM sesi_pertemuan sp LEFT JOIN absensi a ON a.id_sesi = sp.id_sesi AND a.id_siswa = $1 WHERE sp.tanggal >= $2 AND sp.tanggal <= $3', [surat.id_siswa, surat.tanggal_mulai, akhir])
    : [];
  const dilewati = sesi.filter((s) => s.id_status === status.byKode.get('H').id_status).length;
  const mendatang = (await ctx.db.query('SELECT COUNT(*) AS n FROM sesi_pertemuan WHERE tanggal >= $1 AND tanggal <= $2 AND tanggal > $3', [surat.tanggal_mulai, surat.tanggal_selesai, hari]))[0].n;
  return { sesi_terdampak: sesi.length - dilewati, dilewati_hadir: dilewati, sesi_mendatang: mendatang };
}

// ---------------- 6.4 Sinkronkan ke Absensi ----------------
/**
 * Untuk setiap sesi (yang sudah berlangsung) pada rentang tanggal surat: upsert absensi Izin/Sakit + id_surat.
 * Absensi berstatus Hadir TIDAK ditimpa; Alpa boleh ditimpa. Sesi masa depan dilewati (diisi otomatis saat dibuka, aturan 8).
 * Dipanggil di dalam transaksi yang sama dengan update status surat (aturan 7).
 */
export async function sinkronkanKeAbsensi(q, surat, { hari, waktu }) {
  const status = await daftarStatus(q);
  const idHadir = status.byKode.get('H').id_status;
  const idTarget = status.byKode.get(surat.jenis_izin === 'sakit' ? 'S' : 'I').id_status;
  const akhir = surat.tanggal_selesai < hari ? surat.tanggal_selesai : hari;
  const hasil = { dibuat: 0, ditimpa: 0, dilewati_hadir: 0 };
  if (surat.tanggal_mulai > akhir) return hasil;
  const sesi = await q('SELECT sp.id_sesi, a.id_absensi, a.id_status FROM sesi_pertemuan sp LEFT JOIN absensi a ON a.id_sesi = sp.id_sesi AND a.id_siswa = $1 WHERE sp.tanggal >= $2 AND sp.tanggal <= $3 ORDER BY sp.tanggal, sp.jam_mulai',
    [surat.id_siswa, surat.tanggal_mulai, akhir]);
  for (const s of sesi) {
    if (s.id_status === idHadir) { hasil.dilewati_hadir += 1; continue; }
    await q(`INSERT INTO absensi (id_sesi, id_siswa, id_status, id_surat, dicatat_pada, catatan) VALUES ($1,$2,$3,$4,$5,$6)
             ON CONFLICT (id_sesi, id_siswa) DO UPDATE SET id_status = EXCLUDED.id_status, id_surat = EXCLUDED.id_surat, dicatat_pada = EXCLUDED.dicatat_pada, catatan = EXCLUDED.catatan`,
      [s.id_sesi, surat.id_siswa, idTarget, surat.id_surat, waktu, 'Disinkronkan dari surat izin yang disetujui']);
    if (s.id_absensi) hasil.ditimpa += 1; else hasil.dibuat += 1;
  }
  return hasil;
}

// ---------------- 6.3 Putuskan ----------------
export async function putuskanSurat(ctx, admin, id, input) {
  const keputusan = wajibPilihan(input.keputusan, 'Keputusan', ['disetujui', 'ditolak']);
  const catatan = opsiTeks(input.catatan, 'Catatan', { max: 300 });
  if (keputusan === 'ditolak' && !catatan) throw bad('Catatan wajib diisi jika surat ditolak');
  const waktu = ctx.now().toISOString();
  const hari = hariIni(ctx);

  // Satu transaksi: status surat + sinkronisasi absensi (aturan 7). Gagal di mana pun -> semuanya dibatalkan.
  return ctx.db.tx(async (q) => {
    const r = await q(
      `UPDATE surat_izin SET status_verifikasi = $1, diverifikasi_oleh = $2, diverifikasi_pada = $3, catatan_verifikasi = $4
       WHERE id_surat = $5 AND status_verifikasi = 'menunggu'
       RETURNING id_surat, id_siswa, jenis_izin, tanggal_mulai, tanggal_selesai, alasan, nama_file_asli, tipe_mime, ukuran_byte, diunggah_pada, status_verifikasi, diverifikasi_oleh, diverifikasi_pada, catatan_verifikasi`,
      [keputusan, admin.id_pengguna, waktu, catatan, id]);
    if (!r.length) {
      const ada = await q('SELECT status_verifikasi FROM surat_izin WHERE id_surat = $1', [id]);
      if (!ada.length) throw notFound('Surat tidak ditemukan');
      throw conflict('Surat ini sudah diputuskan sebelumnya');
    }
    const sinkron = keputusan === 'disetujui' ? await sinkronkanKeAbsensi(q, r[0], { hari, waktu }) : null;
    return { surat: bentukSurat(r[0]), sinkron };
  });
}
