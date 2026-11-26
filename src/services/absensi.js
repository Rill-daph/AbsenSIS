// Proses 4.0 Catat Absensi: 4.1 Tampilkan Daftar Siswa Sesi, 4.2 Simpan Absensi (upsert massal), 4.3 Koreksi Absensi.
import { bad, notFound, forbidden, wajibId, wajibTeks, opsiTeks, hariIni, selisihHari, keISO } from '../util.js';
import { ambilSesi, wajibMilik } from './sesi.js';

export const BATAS_KOREKSI_GURU_HARI = 7;
const adaKunci = (o, k) => Object.prototype.hasOwnProperty.call(o, k) && o[k] !== undefined;

export async function daftarStatus(q) {
  const r = await q('SELECT id_status, kode, nama_status FROM status_kehadiran ORDER BY id_status');
  return { daftar: r, byId: new Map(r.map((s) => [s.id_status, s])), byKode: new Map(r.map((s) => [s.kode, s])) };
}

/** Surat berstatus disetujui yang mencakup tanggal tertentu, dipetakan per siswa. (D8 -> 4.1 dan 4.2) */
export async function suratDisetujuiPada(q, tanggal) {
  const r = await q("SELECT id_surat, id_siswa, jenis_izin FROM surat_izin WHERE status_verifikasi = 'disetujui' AND tanggal_mulai <= $1 AND tanggal_selesai >= $1 ORDER BY id_surat", [tanggal]);
  const peta = new Map();
  for (const s of r) if (!peta.has(s.id_siswa)) peta.set(s.id_siswa, s);
  return peta;
}
const kodeDariJenis = (jenis) => (jenis === 'sakit' ? 'S' : 'I');

/**
 * id_surat hanya relevan untuk status Izin/Sakit. Dipertahankan bila status tidak berubah;
 * selain itu diisi dari surat disetujui yang jenisnya cocok dengan status; jika tidak ada, NULL.
 */
function pilihIdSurat(status, idStatusBaru, existing, surat) {
  const kode = status.byId.get(idStatusBaru).kode;
  if (kode !== 'I' && kode !== 'S') return null;
  if (existing?.id_surat && existing.id_status === idStatusBaru) return existing.id_surat;
  return surat && kodeDariJenis(surat.jenis_izin) === kode ? surat.id_surat : null;
}

/** 4.1 Tampilkan Daftar Siswa Sesi. */
export async function daftarAbsensiSesi(ctx, user, idSesi) {
  const sesi = await ambilSesi(ctx, idSesi, user);
  wajibMilik(user, sesi.id_guru);
  const hari = hariIni(ctx);
  const status = await daftarStatus(ctx.db.query);
  const rows = await ctx.db.query(`SELECT s.id_siswa, s.nis, s.nama_siswa, a.id_absensi, a.id_status, a.id_surat, a.catatan
      FROM siswa s LEFT JOIN absensi a ON a.id_siswa = s.id_siswa AND a.id_sesi = $1 WHERE s.aktif ORDER BY s.nama_siswa`, [idSesi]);
  const surat = await suratDisetujuiPada(ctx.db.query, sesi.tanggal);
  const lewatBatas = user.peran === 'guru' && selisihHari(sesi.tanggal, hari) > BATAS_KOREKSI_GURU_HARI;
  const siswa = rows.map((r) => {
    let idStatus = r.id_status ?? null, idSurat = r.id_surat ?? null, otomatis = false;
    if (!r.id_absensi) {
      const sr = surat.get(r.id_siswa);
      if (sr) { idStatus = status.byKode.get(kodeDariJenis(sr.jenis_izin)).id_status; idSurat = sr.id_surat; otomatis = true; } // aturan 8
    }
    return {
      id_siswa: r.id_siswa, nis: r.nis, nama_siswa: r.nama_siswa, id_absensi: r.id_absensi ?? null,
      id_status: idStatus, kode: idStatus ? status.byId.get(idStatus).kode : null, id_surat: idSurat,
      catatan: r.catatan ?? null, otomatis, tersimpan: !!r.id_absensi, terkunci: lewatBatas && !!r.id_absensi,
    };
  });
  return { sesi, status: status.daftar, siswa, sesi_mendatang: sesi.tanggal > hari, koreksi_guru_terkunci: lewatBatas };
}

/** 4.2 Simpan Absensi: upsert massal (satu siswa satu absensi per sesi). Atomik dalam satu transaksi. */
export async function simpanAbsensi(ctx, user, idSesi, body) {
  const sesi = await ambilSesi(ctx, idSesi, user);
  wajibMilik(user, sesi.id_guru);
  const hari = hariIni(ctx);
  if (sesi.tanggal > hari) throw bad('Absensi tidak dapat dicatat untuk sesi yang belum berlangsung'); // aturan 3
  if (!Array.isArray(body?.items) || !body.items.length) throw bad('Daftar absensi (items) wajib diisi');
  if (body.items.length > 500) throw bad('Terlalu banyak data dalam satu permintaan (maksimum 500)');
  const status = await daftarStatus(ctx.db.query);
  const items = [], terlihat = new Set();
  for (const it of body.items) {
    if (!it || typeof it !== 'object') throw bad('Item absensi tidak valid');
    const id_siswa = wajibId(it.id_siswa, 'ID siswa');
    const id_status = wajibId(it.id_status, 'Status kehadiran');
    if (!status.byId.has(id_status)) throw bad('Status kehadiran tidak dikenal');
    if (terlihat.has(id_siswa)) throw bad('Satu siswa tidak boleh muncul lebih dari sekali');
    terlihat.add(id_siswa);
    items.push({ id_siswa, id_status, catatan: adaKunci(it, 'catatan') ? opsiTeks(it.catatan, 'Catatan', { max: 200 }) : undefined });
  }
  const lewatBatas = user.peran === 'guru' && selisihHari(sesi.tanggal, hari) > BATAS_KOREKSI_GURU_HARI;
  const waktu = ctx.now().toISOString();

  return ctx.db.tx(async (q) => {
    const ada = await q('SELECT a.id_absensi, a.id_siswa, a.id_status, a.id_surat, a.catatan, s.nama_siswa FROM absensi a JOIN siswa s ON s.id_siswa = a.id_siswa WHERE a.id_sesi = $1', [idSesi]);
    const petaAda = new Map(ada.map((r) => [r.id_siswa, r]));
    const aktif = new Set((await q('SELECT id_siswa FROM siswa WHERE aktif')).map((r) => r.id_siswa));
    const surat = await suratDisetujuiPada(q, sesi.tanggal);
    const terkunci = [], tanpaCatatan = [], ops = [];
    let baru = 0, ubah = 0;
    for (const it of items) {
      const e = petaAda.get(it.id_siswa);
      if (!e) {
        if (!aktif.has(it.id_siswa)) throw bad(`Siswa dengan ID ${it.id_siswa} tidak ditemukan atau tidak aktif`);
        ops.push({ it, catatan: it.catatan ?? null, idSurat: pilihIdSurat(status, it.id_status, null, surat.get(it.id_siswa)) });
        baru += 1;
        continue;
      }
      const catatan = it.catatan === undefined ? (e.catatan ?? null) : it.catatan;
      const statusBerubah = e.id_status !== it.id_status;
      if (!statusBerubah && catatan === (e.catatan ?? null)) continue; // tidak ada perubahan
      if (lewatBatas) terkunci.push(e.nama_siswa);
      if (statusBerubah && !catatan) tanpaCatatan.push(e.nama_siswa);
      ops.push({ it, catatan, idSurat: pilihIdSurat(status, it.id_status, e, surat.get(it.id_siswa)) });
      ubah += 1;
    }
    if (terkunci.length) throw forbidden(`Batas koreksi untuk guru (${BATAS_KOREKSI_GURU_HARI} hari setelah tanggal sesi) sudah lewat. Minta admin mengoreksi: ${terkunci.join(', ')}`);
    if (tanpaCatatan.length) throw bad(`Alasan koreksi (catatan) wajib diisi untuk siswa yang statusnya diubah: ${tanpaCatatan.join(', ')}`);
    for (const { it, catatan, idSurat } of ops) {
      await q(`INSERT INTO absensi (id_sesi, id_siswa, id_status, id_surat, dicatat_pada, catatan) VALUES ($1,$2,$3,$4,$5,$6)
               ON CONFLICT (id_sesi, id_siswa) DO UPDATE SET id_status = EXCLUDED.id_status, id_surat = EXCLUDED.id_surat, dicatat_pada = EXCLUDED.dicatat_pada, catatan = EXCLUDED.catatan`,
        [idSesi, it.id_siswa, it.id_status, idSurat, waktu, catatan]);
    }
    return { dibuat: baru, diubah: ubah, tidak_berubah: items.length - ops.length };
  });
}

/** 4.3 Koreksi Absensi: ubah status dengan alasan wajib di `catatan`. Guru maks 7 hari; admin tanpa batas. */
export async function koreksiAbsensi(ctx, user, idAbsensi, body) {
  const r = await ctx.db.query(`SELECT a.id_absensi, a.id_sesi, a.id_siswa, a.id_status, a.id_surat, a.catatan, sp.tanggal, m.id_guru
      FROM absensi a JOIN sesi_pertemuan sp ON sp.id_sesi = a.id_sesi JOIN mata_pelajaran m ON m.id_mapel = sp.id_mapel WHERE a.id_absensi = $1`, [idAbsensi]);
  if (!r.length) throw notFound('Data absensi tidak ditemukan');
  const a = r[0];
  wajibMilik(user, a.id_guru);
  if (user.peran === 'guru' && selisihHari(a.tanggal, hariIni(ctx)) > BATAS_KOREKSI_GURU_HARI) {
    throw forbidden(`Batas koreksi untuk guru (${BATAS_KOREKSI_GURU_HARI} hari setelah tanggal sesi) sudah lewat. Hubungi admin.`);
  }
  const status = await daftarStatus(ctx.db.query);
  const idStatus = wajibId(body.id_status, 'Status kehadiran');
  if (!status.byId.has(idStatus)) throw bad('Status kehadiran tidak dikenal');
  const catatan = wajibTeks(body.catatan, 'Alasan koreksi (catatan)', { max: 200 });
  const surat = await suratDisetujuiPada(ctx.db.query, a.tanggal);
  const idSurat = pilihIdSurat(status, idStatus, a, surat.get(a.id_siswa)); // Hadir/Alpa -> id_surat dikosongkan
  const hasil = await ctx.db.query('UPDATE absensi SET id_status=$1, id_surat=$2, catatan=$3, dicatat_pada=$4 WHERE id_absensi=$5 RETURNING id_absensi, id_sesi, id_siswa, id_status, id_surat, catatan, dicatat_pada',
    [idStatus, idSurat, catatan, ctx.now().toISOString(), idAbsensi]);
  return { ...hasil[0], kode: status.byId.get(idStatus).kode, dicatat_pada: keISO(hasil[0].dicatat_pada) };
}
