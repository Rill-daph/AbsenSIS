import { test, before, after, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { buatEnv, isiDasar, sisipSurat } from './helpers.js';
import { mulaiServer } from './http.js';

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(200, 0x20)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);
const form = (o = {}, { nama = 'surat.pdf', tipe = 'application/pdf', data = PDF } = {}) => {
  const f = new FormData();
  for (const [k, v] of Object.entries({ jenis_izin: 'sakit', tanggal_mulai: '2026-09-15', tanggal_selesai: '2026-09-16', alasan: 'Demam', ...o })) f.append(k, v);
  f.append('berkas', new Blob([data], { type: tipe }), nama);
  return f;
};

describe('tahap 7: verifikasi surat + sinkronisasi absensi (6.0)', () => {
  let env, srv, d, bunga, adi, budi, admin;
  const mulai = async () => {
    env = await buatEnv(); d = await isiDasar(env); srv = await mulaiServer(env);
    bunga = srv.buatKlien(); await bunga.login('2026002');
    adi = srv.buatKlien(); await adi.login('2026001');
    budi = srv.buatKlien(); await budi.login('budi');
    admin = srv.buatKlien(); await admin.login('admin');
  };
  before(mulai);
  after(async () => { await srv.tutup(); await env.tutup(); });
  const absensiSiswa = async (idSiswa) => env.db.query('SELECT sp.tanggal, a.id_status, a.id_surat FROM absensi a JOIN sesi_pertemuan sp ON sp.id_sesi=a.id_sesi WHERE a.id_siswa=$1 ORDER BY sp.tanggal', [idSiswa]);
  const bersih = async () => {
    await env.db.query('DELETE FROM absensi'); await env.db.query('DELETE FROM surat_izin');
    await env.db.query(`DELETE FROM sesi_pertemuan WHERE id_sesi NOT IN (${d.sesi.join(',')})`); // sesi tambahan dari tes lain
  };
  beforeEach(bersih);

  test('6.1 daftar menunggu urut diunggah_pada; filter status valid; hanya admin', async () => {
    const s1 = await sisipSurat(env.db, { idSiswa: d.siswa[0], mulai: '2026-09-11', selesai: '2026-09-11' });
    await env.db.query("UPDATE surat_izin SET diunggah_pada='2026-09-12T01:00:00.000Z' WHERE id_surat=$1", [s1]);
    const s2 = await sisipSurat(env.db, { idSiswa: d.siswa[1], mulai: '2026-09-12', selesai: '2026-09-12' });
    await env.db.query("UPDATE surat_izin SET diunggah_pada='2026-09-11T01:00:00.000Z' WHERE id_surat=$1", [s2]);
    await sisipSurat(env.db, { idSiswa: d.siswa[2], mulai: '2026-09-13', selesai: '2026-09-13', status: 'ditolak', idVerif: d.idAdmin });
    const r = await admin.get('/api/admin/surat?status=menunggu');
    assert.deepEqual(r.data.data.map((s) => s.id_surat), [s2, s1], 'yang paling lama menunggu di atas');
    assert.equal(r.data.data[0].nama_siswa, 'Bunga Lestari');
    assert.ok(r.data.data.every((s) => !('path_file' in s)));
    assert.equal((await admin.get('/api/admin/surat?status=ditolak')).data.data.length, 1);
    assert.equal((await admin.get('/api/admin/surat')).data.data.length, 3);
    assert.equal((await admin.get('/api/admin/surat?status=selesai')).status, 400);
    assert.equal((await budi.get('/api/admin/surat')).status, 403);
    assert.equal((await bunga.get('/api/admin/surat')).status, 403);
  });

  test('6.3 keputusan: validasi, ditolak wajib catatan (aturan 6), tidak mengubah absensi, tidak bisa diputuskan dua kali', async () => {
    const id = (await bunga.post('/api/surat', { multipart: form() })).data.data.id_surat;
    const keputusan = (o, c = admin) => c.post(`/api/admin/surat/${id}/keputusan`, { json: o });
    assert.equal((await keputusan({ keputusan: 'mungkin' })).status, 400);
    assert.equal((await keputusan({})).status, 400);
    const tanpa = await keputusan({ keputusan: 'ditolak' });
    assert.equal(tanpa.status, 400); assert.match(tanpa.data.pesan, /Catatan wajib/);
    assert.equal((await keputusan({ keputusan: 'ditolak', catatan: '   ' })).status, 400);
    assert.equal((await keputusan({ keputusan: 'ditolak', catatan: 'x'.repeat(301) })).status, 400);
    assert.equal((await keputusan({ keputusan: 'disetujui' }, budi)).status, 403);
    assert.equal((await keputusan({ keputusan: 'disetujui' }, bunga)).status, 403, 'siswa tidak bisa menyetujui suratnya sendiri');
    assert.equal((await admin.post('/api/admin/surat/999999/keputusan', { json: { keputusan: 'disetujui' } })).status, 404);
    assert.equal((await env.db.query('SELECT status_verifikasi FROM surat_izin WHERE id_surat=$1', [id]))[0].status_verifikasi, 'menunggu');
    const ok = await keputusan({ keputusan: 'ditolak', catatan: 'Tanda tangan dokter tidak terbaca' });
    assert.equal(ok.status, 200);
    const baris = (await env.db.query('SELECT status_verifikasi, diverifikasi_oleh, diverifikasi_pada, catatan_verifikasi FROM surat_izin WHERE id_surat=$1', [id]))[0];
    assert.equal(baris.status_verifikasi, 'ditolak'); assert.equal(baris.diverifikasi_oleh, d.idAdmin);
    assert.ok(baris.diverifikasi_pada); assert.equal(baris.catatan_verifikasi, 'Tanda tangan dokter tidak terbaca');
    assert.equal((await absensiSiswa(d.siswa[1])).length, 0, 'penolakan tidak menyentuh absensi');
    assert.equal((await keputusan({ keputusan: 'disetujui' })).status, 409, 'sudah diputuskan');
  });

  test('6.4 sinkronisasi: Hadir tidak ditimpa, Alpa ditimpa, sesi kosong dibuat, id_surat terisi', async () => {
    await env.db.query('INSERT INTO absensi (id_sesi, id_siswa, id_status) VALUES ($1,$2,4),($3,$2,1)', [d.sesi[1], d.siswa[1], d.sesi[2]]); // 15 Sep: Alpa, 16 Sep: Hadir
    const id = (await bunga.post('/api/surat', { multipart: form({ tanggal_mulai: '2026-09-14', tanggal_selesai: '2026-09-16' }) })).data.data.id_surat;
    const r = await admin.post(`/api/admin/surat/${id}/keputusan`, { json: { keputusan: 'disetujui', catatan: 'OK' } });
    assert.equal(r.status, 200);
    assert.deepEqual(r.data.sinkron, { dibuat: 1, ditimpa: 1, dilewati_hadir: 1 });
    const a = await absensiSiswa(d.siswa[1]);
    assert.deepEqual(a.map((x) => [x.tanggal, x.id_status, x.id_surat]), [['2026-09-14', 3, id], ['2026-09-15', 3, id], ['2026-09-16', 1, null]]);
    assert.equal((await absensiSiswa(d.siswa[0])).length, 0, 'siswa lain tidak tersentuh');
  });

  test('6.4 jenis izin -> status Izin(2); sesi masa depan dilewati; sesi di luar rentang tidak tersentuh', async () => {
    const depan = (await env.db.query("INSERT INTO sesi_pertemuan (id_mapel, tanggal, jam_mulai, jam_selesai) VALUES ($1,'2026-09-18','07:00:00','08:00:00') RETURNING id_sesi", [d.m1]))[0].id_sesi;
    const id = (await adi.post('/api/surat', { multipart: form({ jenis_izin: 'izin', tanggal_mulai: '2026-09-16', tanggal_selesai: '2026-09-19' }) })).data.data.id_surat;
    const r = await admin.post(`/api/admin/surat/${id}/keputusan`, { json: { keputusan: 'disetujui' } });
    assert.equal(r.data.sinkron.dibuat, 1, 'hanya sesi 16 Sep (sudah berlangsung)');
    const a = await absensiSiswa(d.siswa[0]);
    assert.deepEqual(a.map((x) => [x.tanggal, x.id_status]), [['2026-09-16', 2]]);
    const lihat = (await budi.get(`/api/sesi/${depan}/absensi`)).data.data.siswa.find((s) => s.id_siswa === d.siswa[0]);
    assert.equal(lihat.kode, 'I'); assert.equal(lihat.otomatis, true, 'sesi mendatang terisi saat dibuka (aturan 8)');
  });

  test('aturan 7: sinkronisasi gagal -> status surat ikut dibatalkan (satu transaksi)', async () => {
    const id = (await bunga.post('/api/surat', { multipart: form() })).data.data.id_surat;
    const asli = env.ctx.db;
    env.ctx.db = { ...asli, tx: (fn) => asli.tx((q) => fn(async (sql, p) => { if (/INSERT INTO absensi/.test(sql)) throw new Error('simulasi gagal'); return q(sql, p); })) };
    try {
      const r = await admin.post(`/api/admin/surat/${id}/keputusan`, { json: { keputusan: 'disetujui' } });
      assert.equal(r.status, 500);
    } finally { env.ctx.db = asli; }
    const s = (await env.db.query('SELECT status_verifikasi, diverifikasi_oleh, diverifikasi_pada FROM surat_izin WHERE id_surat=$1', [id]))[0];
    assert.equal(s.status_verifikasi, 'menunggu'); assert.equal(s.diverifikasi_oleh, null); assert.equal(s.diverifikasi_pada, null);
    assert.equal((await absensiSiswa(d.siswa[1])).length, 0);
    assert.equal((await admin.post(`/api/admin/surat/${id}/keputusan`, { json: { keputusan: 'disetujui' } })).status, 200, 'dapat diulang setelah gangguan');
    assert.equal((await absensiSiswa(d.siswa[1])).length, 2);
  });

  test('dua admin menyetujui bersamaan: satu berhasil, satu 409, sinkronisasi hanya sekali', async () => {
    const id = (await bunga.post('/api/surat', { multipart: form() })).data.data.id_surat;
    const admin2 = srv.buatKlien(); await admin2.login('admin');
    const [a, b] = await Promise.all([admin, admin2].map((c) => c.post(`/api/admin/surat/${id}/keputusan`, { json: { keputusan: 'disetujui' } })));
    assert.deepEqual([a.status, b.status].sort(), [200, 409]);
    assert.equal((await absensiSiswa(d.siswa[1])).length, 2);
  });

  test('skema: FK komposit mencegah absensi memakai surat milik siswa lain', async () => {
    const suratBunga = await sisipSurat(env.db, { idSiswa: d.siswa[1], mulai: '2026-09-15', selesai: '2026-09-15', status: 'disetujui', idVerif: d.idAdmin });
    await assert.rejects(env.db.query('INSERT INTO absensi (id_sesi, id_siswa, id_status, id_surat) VALUES ($1,$2,3,$3)', [d.sesi[1], d.siswa[0], suratBunga]), (e) => e.code === '23503');
  });

  test('SKENARIO KRITERIA SELESAI: guru catat -> siswa ajukan sakit 2 hari -> admin setuju -> absensi 2 sesi jadi Sakit -> rekap benar', async () => {
    const guruCatat = await budi.put(`/api/sesi/${d.sesi[0]}/absensi`, { json: { items: d.siswa.map((id) => ({ id_siswa: id, id_status: 1 })) } });
    assert.equal(guruCatat.status, 200);
    const ajukan = await bunga.post('/api/surat', { multipart: form({ jenis_izin: 'sakit', tanggal_mulai: '2026-09-15', tanggal_selesai: '2026-09-16', alasan: 'Demam, istirahat sesuai anjuran dokter' }) });
    assert.equal(ajukan.status, 201);
    const idSurat = ajukan.data.data.id_surat;
    const antrean = await admin.get('/api/admin/surat?status=menunggu');
    assert.equal(antrean.data.data.length, 1);
    const berkas = await admin.get(`/api/surat/${idSurat}/berkas`);
    assert.equal(berkas.status, 200);
    const setuju = await admin.post(`/api/admin/surat/${idSurat}/keputusan`, { json: { keputusan: 'disetujui' } });
    assert.equal(setuju.status, 200);
    const a = await absensiSiswa(d.siswa[1]);
    assert.deepEqual(a.map((x) => [x.tanggal, x.id_status, x.id_surat]), [['2026-09-14', 1, null], ['2026-09-15', 3, idSurat], ['2026-09-16', 3, idSurat]]);
    // Rekap belum ada (tahap 8) -> verifikasi angka lewat query setara Query B langsung ke DB:
    const rekap = await env.db.query(`SELECT s.nama_siswa,
        COUNT(CASE WHEN st.kode='H' THEN 1 END) AS hadir, COUNT(CASE WHEN st.kode='S' THEN 1 END) AS sakit, COUNT(*) AS total
      FROM siswa s CROSS JOIN sesi_pertemuan sp LEFT JOIN absensi ab ON ab.id_siswa=s.id_siswa AND ab.id_sesi=sp.id_sesi
      LEFT JOIN status_kehadiran st ON st.id_status=ab.id_status
      WHERE s.id_siswa=$1 AND sp.tanggal >= '2026-09-01' AND sp.tanggal < '2026-10-01' GROUP BY s.id_siswa, s.nama_siswa`, [d.siswa[1]]);
    assert.deepEqual([rekap[0].hadir, rekap[0].sakit, rekap[0].total], [1, 2, 3]);
  });

  test('halaman admin: daftar surat (default menunggu), tinjau (gambar vs PDF, pratinjau dampak), siswa/guru 403', async () => {
    const png = (await bunga.post('/api/surat', { multipart: form({ tanggal_mulai: '2026-09-14', tanggal_selesai: '2026-09-15' }, { nama: 'f.png', tipe: 'image/png', data: PNG }) })).data.data.id_surat;
    const pdf = (await adi.post('/api/surat', { multipart: form({ tanggal_mulai: '2026-09-16', tanggal_selesai: '2026-09-16' }) })).data.data.id_surat;
    const daftar = await admin.get('/admin/surat');
    assert.equal(daftar.status, 200);
    assert.match(daftar.teks, /Bunga Lestari/); assert.match(daftar.teks, /Adi Pratama/);
    const gambar = await admin.get(`/admin/surat/${png}`);
    assert.match(gambar.teks, new RegExp(`<img class="pratinjau" src="/api/surat/${png}/berkas"`));
    assert.match(gambar.teks, /sesi yang sudah berlangsung akan diisi Sakit/);
    const dok = await admin.get(`/admin/surat/${pdf}`);
    assert.doesNotMatch(dok.teks, /<img class="pratinjau"/);
    assert.match(dok.teks, /Berkas PDF dibuka di tab baru/);
    await admin.post(`/api/admin/surat/${pdf}/keputusan`, { json: { keputusan: 'disetujui' } });
    const selesai = await admin.get(`/admin/surat/${pdf}`);
    assert.doesNotMatch(selesai.teks, /Simpan keputusan/, 'form keputusan hilang setelah diputuskan');
    assert.equal((await admin.get('/admin/surat?status=disetujui')).status, 200);
    assert.equal((await admin.get('/admin/surat/999999')).status, 404);
    assert.equal((await budi.get('/admin/surat')).status, 403);
    assert.equal((await bunga.get(`/admin/surat/${png}`)).status, 403);
  });
});
