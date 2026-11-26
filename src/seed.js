// Seed data. Semua fungsi IDEMPOTEN (aman dijalankan berulang) dan hanya memakai nama tabel/kolom dari skema.
import crypto from 'node:crypto';
import { hashSandi } from './security.js';
import { addDays } from './seed-util.js';

const STATUS = [[1, 'H', 'Hadir'], [2, 'I', 'Izin'], [3, 'S', 'Sakit'], [4, 'A', 'Alpa']];

/** Langkah 1 blueprint: status_kehadiran + satu akun admin. */
export async function seedDasar(db, { adminUsername = 'admin', adminPassword }) {
  if (!adminPassword || adminPassword.length < 8) throw new Error('SEED_ADMIN_PASSWORD wajib diisi, minimal 8 karakter');
  for (const [id, kode, nama] of STATUS) {
    await db.query('INSERT INTO status_kehadiran (id_status, kode, nama_status) VALUES ($1,$2,$3) ON CONFLICT (id_status) DO NOTHING', [id, kode, nama]);
  }
  const ada = await db.query('SELECT id_pengguna FROM pengguna WHERE username=$1', [adminUsername]);
  if (ada.length) return { adminDibuat: false, adminUsername };
  await db.query("INSERT INTO pengguna (username, password_hash, peran) VALUES ($1,$2,'admin')", [adminUsername, await hashSandi(adminPassword)]);
  return { adminDibuat: true, adminUsername };
}

const GURU = [
  ['198001012005011001', 'Budi Santoso'],
  ['198505152010012002', 'Sari Wulandari'],
  ['199002202015031003', 'Agus Hermawan'],
];
const MAPEL = [['Matematika', 0, '07:00:00', '08:30:00'], ['Bahasa Indonesia', 1, '08:30:00', '10:00:00'], ['IPA', 2, '10:15:00', '11:45:00']];
const SISWA = [
  ['2026001', 'Adi Pratama', 'L'], ['2026002', 'Bunga Lestari', 'P'], ['2026003', 'Citra Dewi', 'P'],
  ['2026004', 'Dimas Saputra', 'L'], ['2026005', 'Eka Putri', 'P'], ['2026006', 'Fajar Nugroho', 'L'],
  ['2026007', 'Gita Permata', 'P'], ['2026008', 'Hendra Wijaya', 'L'], ['2026009', 'Indah Sari', 'P'],
  ['2026010', 'Joko Susilo', 'L'],
];
// PDF minimal yang valid secara magic bytes (%PDF) untuk contoh surat izin.
const PDF_CONTOH = Buffer.from('%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 144]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n');

/** Data contoh untuk mencoba semua fitur. `hariIni` = 'YYYY-MM-DD' (WIB). */
export async function seedDemo({ db, storage }, { sandi, hariIni }) {
  const hash = await hashSandi(sandi);
  const ringkas = { guru: 0, siswa: 0, mapel: 0, sesi: 0, absensi: 0, akun: 0, surat: 0 };

  for (const [nip, nama] of GURU) {
    await db.query('INSERT INTO guru (nip, nama_guru) VALUES ($1,$2) ON CONFLICT (nip) DO NOTHING', [nip, nama]);
  }
  const guruRows = await db.query('SELECT id_guru, nip FROM guru');
  const idGuru = (nip) => guruRows.find((g) => g.nip === nip).id_guru;
  ringkas.guru = GURU.length;

  for (const [nis, nama, jk] of SISWA) {
    await db.query('INSERT INTO siswa (nis, nama_siswa, jenis_kelamin) VALUES ($1,$2,$3) ON CONFLICT (nis) DO NOTHING', [nis, nama, jk]);
  }
  const siswaRows = await db.query('SELECT id_siswa, nis FROM siswa');
  ringkas.siswa = SISWA.length;

  for (const [nama, gi] of MAPEL) {
    await db.query('INSERT INTO mata_pelajaran (nama_mapel, id_guru) VALUES ($1,$2) ON CONFLICT (nama_mapel) DO NOTHING', [nama, idGuru(GURU[gi][0])]);
  }
  const mapelRows = await db.query('SELECT id_mapel, nama_mapel FROM mata_pelajaran');
  ringkas.mapel = MAPEL.length;

  // Akun: guru1..guru3 dan username siswa = NIS.
  const akun = [];
  GURU.forEach(([nip], i) => akun.push([`guru${i + 1}`, 'guru', null, idGuru(nip)]));
  for (const [nis] of SISWA) akun.push([nis, 'siswa', siswaRows.find((s) => s.nis === nis).id_siswa, null]);
  for (const [username, peran, idSiswa, idG] of akun) {
    const ada = await db.query('SELECT id_pengguna FROM pengguna WHERE username=$1 OR (id_siswa IS NOT NULL AND id_siswa=$2) OR (id_guru IS NOT NULL AND id_guru=$3)', [username, idSiswa, idG]);
    if (ada.length) continue;
    await db.query('INSERT INTO pengguna (username, password_hash, peran, id_siswa, id_guru) VALUES ($1,$2,$3,$4,$5)', [username, hash, peran, idSiswa, idG]);
    ringkas.akun += 1;
  }

  // Sesi: tiap hari kerja selama 10 hari terakhir (tidak termasuk hari ini) + 1 sesi hari ini per mapel.
  const hariKerja = [];
  for (let i = 1; hariKerja.length < 10; i++) {
    const t = addDays(hariIni, -i);
    const w = new Date(t + 'T00:00:00Z').getUTCDay();
    if (w !== 0 && w !== 6) hariKerja.push(t);
  }
  const tanggalSesi = [...hariKerja.reverse(), hariIni];
  const status = await db.query('SELECT id_status, kode FROM status_kehadiran');
  const idSt = Object.fromEntries(status.map((s) => [s.kode, s.id_status]));
  const topik = ['Pengantar', 'Latihan soal', 'Diskusi kelompok', 'Praktik', 'Ulangan harian'];
  for (const tgl of tanggalSesi) {
    const w = new Date(tgl + 'T00:00:00Z').getUTCDay();
    if (w === 0 || w === 6) continue;
    for (const [nama, , mulai, selesai] of MAPEL) {
      const idMapel = mapelRows.find((m) => m.nama_mapel === nama).id_mapel;
      const t = topik[(tgl.charCodeAt(9) + nama.length) % topik.length];
      const r = await db.query('INSERT INTO sesi_pertemuan (id_mapel, tanggal, jam_mulai, jam_selesai, topik) VALUES ($1,$2,$3,$4,$5) ON CONFLICT (id_mapel, tanggal, jam_mulai) DO NOTHING RETURNING id_sesi', [idMapel, tgl, mulai, selesai, t]);
      if (!r.length) continue;
      ringkas.sesi += 1;
      if (tgl >= hariIni) continue; // sesi hari ini dibiarkan kosong untuk dicoba guru
      for (const s of siswaRows) {
        const h = crypto.createHash('md5').update(`${tgl}${nama}${s.nis}`).digest()[0] % 20;
        const kode = h === 0 ? 'A' : h === 1 ? 'S' : h === 2 ? 'I' : 'H';
        await db.query('INSERT INTO absensi (id_sesi, id_siswa, id_status) VALUES ($1,$2,$3) ON CONFLICT (id_sesi, id_siswa) DO NOTHING', [r[0].id_sesi, s.id_siswa, idSt[kode]]);
        ringkas.absensi += 1;
      }
    }
  }

  // Satu surat izin berstatus menunggu agar alur verifikasi bisa dicoba (butuh storage).
  if (storage) {
    const siswa5 = siswaRows.find((s) => s.nis === '2026005');
    const adaSurat = await db.query("SELECT 1 FROM surat_izin WHERE id_siswa=$1 AND status_verifikasi='menunggu'", [siswa5.id_siswa]);
    if (!adaSurat.length) {
      const path = `surat/${hariIni.slice(0, 4)}/${hariIni.slice(5, 7)}/${crypto.randomUUID()}.pdf`;
      await storage.put(path, PDF_CONTOH);
      await db.query(
        'INSERT INTO surat_izin (id_siswa, jenis_izin, tanggal_mulai, tanggal_selesai, alasan, nama_file_asli, path_file, tipe_mime, ukuran_byte) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)',
        [siswa5.id_siswa, 'sakit', hariIni, addDays(hariIni, 1), 'Demam dan diminta istirahat oleh dokter (contoh data).', 'surat_dokter_contoh.pdf', path, 'application/pdf', PDF_CONTOH.length],
      );
      ringkas.surat += 1;
    }
  }
  return ringkas;
}
