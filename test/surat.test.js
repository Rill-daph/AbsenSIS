import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buatEnv, isiDasar } from './helpers.js';
import { mulaiServer } from './http.js';

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(500, 0x20), Buffer.from('\n%%EOF')]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(300, 1)]);
const JPG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(300, 2)]);
const form = (o = {}, { nama = 'surat.pdf', tipe = 'application/pdf', data = PDF, tanpaBerkas = false } = {}) => {
  const f = new FormData();
  const isi = { jenis_izin: 'sakit', tanggal_mulai: '2026-09-15', tanggal_selesai: '2026-09-16', alasan: 'Demam tinggi', ...o };
  for (const [k, v] of Object.entries(isi)) f.append(k, v);
  if (!tanpaBerkas) f.append('berkas', new Blob([data], { type: tipe }), nama);
  return f;
};
const semuaBerkas = (dir) => { const hasil = []; const jalan = (p) => { for (const e of fs.readdirSync(p, { withFileTypes: true })) e.isDirectory() ? jalan(path.join(p, e.name)) : hasil.push(path.join(p, e.name)); }; jalan(dir); return hasil; };

describe('tahap 6: ajukan surat izin (5.0)', () => {
  let env, srv, d, adi, bunga, citra, budi, admin, anon;
  before(async () => {
    env = await buatEnv(); d = await isiDasar(env); srv = await mulaiServer(env);
    adi = srv.buatKlien(); await adi.login('2026001');
    bunga = srv.buatKlien(); await bunga.login('2026002');
    citra = srv.buatKlien(); await citra.login('2026003');
    budi = srv.buatKlien(); await budi.login('budi');
    admin = srv.buatKlien(); await admin.login('admin');
    anon = srv.buatKlien();
  });
  after(async () => { await srv.tutup(); await env.tutup(); });
  const jumlahSurat = async () => (await env.db.query('SELECT COUNT(*) AS n FROM surat_izin'))[0].n;

  test('5.1 validasi formulir (aturan 4): urutan tanggal, berlaku surut maks 7 hari, jenis, alasan', async () => {
    const kirim = (o, b) => citra.post('/api/surat', { multipart: form(o, b) });
    assert.equal((await kirim({ tanggal_mulai: '2026-09-16', tanggal_selesai: '2026-09-15' })).status, 400);
    const lama = await kirim({ tanggal_mulai: '2026-09-09', tanggal_selesai: '2026-09-09' });
    assert.equal(lama.status, 400); assert.match(lama.data.pesan, /surut/);
    assert.equal((await kirim({ jenis_izin: 'cuti' })).status, 400);
    assert.equal((await kirim({ alasan: '   ' })).status, 400);
    assert.equal((await kirim({ alasan: 'x'.repeat(501) })).status, 400);
    assert.equal((await kirim({ tanggal_mulai: '2026-02-30' })).status, 400);
    assert.equal(await jumlahSurat(), 0);
    assert.equal(semuaBerkas(env.dirStorage).length, 0, 'tidak ada berkas tersimpan untuk formulir tidak valid');
    const batas = await kirim({ tanggal_mulai: '2026-09-10', tanggal_selesai: '2026-09-10' });
    assert.equal(batas.status, 201, 'tepat 7 hari ke belakang masih boleh');
    await citra.delete(`/api/surat/${batas.data.data.id_surat}`);
    const masaDepan = await kirim({ tanggal_mulai: '2026-09-25', tanggal_selesai: '2026-09-26' });
    assert.equal(masaDepan.status, 201, 'izin untuk tanggal mendatang diperbolehkan');
    await citra.delete(`/api/surat/${masaDepan.data.data.id_surat}`);
  });

  test('5.2 validasi berkas: ekstensi, Content-Type, magic bytes, ukuran, wajib ada', async () => {
    const kirim = (b) => adi.post('/api/surat', { multipart: form({ tanggal_mulai: '2026-09-17', tanggal_selesai: '2026-09-17' }, b) });
    assert.equal((await kirim({ nama: 'virus.exe', tipe: 'application/octet-stream', data: Buffer.from('MZ....') })).status, 400);
    assert.equal((await kirim({ nama: 'a.pdf', tipe: 'image/png', data: PDF })).status, 400, 'content-type tidak cocok dengan ekstensi');
    const palsu = await kirim({ nama: 'a.pdf', tipe: 'application/pdf', data: Buffer.from('ini sebenarnya teks biasa') });
    assert.equal(palsu.status, 400); assert.match(palsu.data.pesan, /Isi berkas/);
    assert.equal((await kirim({ nama: 'a.png', tipe: 'image/png', data: JPG })).status, 400, 'magic JPG disamarkan sebagai PNG');
    assert.equal((await kirim({ nama: 'a.html', tipe: 'text/html', data: Buffer.from('<script>1</script>') })).status, 400);
    assert.equal((await kirim({ nama: 'noext', tipe: 'application/pdf', data: PDF })).status, 400);
    assert.equal((await adi.post('/api/surat', { multipart: form({ tanggal_mulai: '2026-09-17', tanggal_selesai: '2026-09-17' }, { tanpaBerkas: true }) })).status, 400);
    const besar = await kirim({ data: Buffer.concat([PDF, Buffer.alloc(2097152 - PDF.length + 1)]) });
    assert.equal(besar.status, 413); assert.match(besar.data.pesan, /2 MB/);
    const sangatBesar = await kirim({ data: Buffer.concat([PDF, Buffer.alloc(3 * 1048576)]) });
    assert.equal(sangatBesar.status, 413);
    assert.equal(await jumlahSurat(), 0);
    assert.equal(semuaBerkas(env.dirStorage).length, 0, 'berkas ditolak tidak boleh meninggalkan jejak di storage');
    const tepat = await kirim({ data: Buffer.concat([PDF, Buffer.alloc(2097152 - PDF.length)]) });
    assert.equal(tepat.status, 201, 'tepat 2 MB diterima');
    await adi.delete(`/api/surat/${tepat.data.data.id_surat}`);
    assert.equal(semuaBerkas(env.dirStorage).length, 0);
  });

  test('5.2/5.3 simpan: nama acak (UUID) di storage privat, nama asli disanitasi, path tidak bocor, jpg/jpeg/png diterima', async () => {
    const r = await bunga.post('/api/surat', { multipart: form({}, { nama: '../../etc/surat\u0000 dokter.pdf' }) });
    assert.equal(r.status, 201);
    assert.equal(r.data.data.status_verifikasi, 'menunggu');
    assert.equal(r.data.data.nama_file_asli, 'surat dokter.pdf');
    assert.ok(!('path_file' in r.data.data));
    const baris = (await env.db.query('SELECT path_file, tipe_mime, ukuran_byte FROM surat_izin WHERE id_surat=$1', [r.data.data.id_surat]))[0];
    assert.match(baris.path_file, /^surat\/2026\/09\/[0-9a-f-]{36}\.pdf$/);
    assert.equal(baris.ukuran_byte, PDF.length);
    assert.ok(fs.readFileSync(path.join(env.dirStorage, baris.path_file)).equals(PDF));
    for (const [nama, tipe, data, hari] of [['x.JPEG', 'image/jpeg', JPG, '2026-09-17'], ['x.png', 'image/png', PNG, '2026-09-18']]) {
      const ok = await adi.post('/api/surat', { multipart: form({ tanggal_mulai: hari, tanggal_selesai: hari }, { nama, tipe, data }) });
      assert.equal(ok.status, 201, nama);
      await adi.delete(`/api/surat/${ok.data.data.id_surat}`);
    }
  });

  test('aturan 4: tumpang tindih dengan menunggu/disetujui ditolak 409; setelah ditolak boleh ajukan ulang; siswa lain tidak terpengaruh', async () => {
    const kirim = (c, mulai, selesai) => c.post('/api/surat', { multipart: form({ tanggal_mulai: mulai, tanggal_selesai: selesai }) });
    const tumpang = await kirim(bunga, '2026-09-16', '2026-09-18');
    assert.equal(tumpang.status, 409); assert.match(tumpang.data.pesan, /tumpang tindih/);
    assert.equal((await kirim(bunga, '2026-09-14', '2026-09-15')).status, 409, 'menyentuh batas awal');
    assert.equal((await kirim(bunga, '2026-09-10', '2026-09-20')).status, 409, 'membungkus rentang lama');
    assert.equal((await kirim(bunga, '2026-09-17', '2026-09-17')).status, 201, 'bersebelahan, tidak tumpang tindih');
    assert.equal((await kirim(citra, '2026-09-15', '2026-09-16')).status, 201, 'siswa lain boleh rentang sama');
    const idBunga = (await env.db.query("SELECT id_surat FROM surat_izin WHERE id_siswa=$1 AND tanggal_mulai='2026-09-15'", [d.siswa[1]]))[0].id_surat;
    assert.equal((await admin.post(`/api/admin/surat/${idBunga}/keputusan`, { json: { keputusan: 'ditolak', catatan: 'Berkas buram' } })).status, 200);
    assert.equal((await kirim(bunga, '2026-09-15', '2026-09-16')).status, 201, 'setelah ditolak boleh diajukan ulang');
    const sah = await env.db.query("SELECT id_surat FROM surat_izin WHERE id_siswa=$1 AND tanggal_mulai='2026-09-15' AND status_verifikasi='menunggu'", [d.siswa[1]]);
    await admin.post(`/api/admin/surat/${sah[0].id_surat}/keputusan`, { json: { keputusan: 'disetujui' } });
    assert.equal((await kirim(bunga, '2026-09-16', '2026-09-16')).status, 409, 'bentrok dengan yang disetujui');
    for (const c of [bunga, citra]) for (const s of (await c.get('/api/surat')).data.data) if (s.status_verifikasi === 'menunggu') await c.delete(`/api/surat/${s.id_surat}`);
  });

  test('berkas gagal disimpan di DB -> berkas fisik dibersihkan (tidak ada yatim)', async () => {
    const asli = env.ctx.db;
    const sebelum = semuaBerkas(env.dirStorage).length;
    env.ctx.db = { ...asli, query: async (sql, p) => { if (/INSERT INTO surat_izin/.test(sql)) throw new Error('DB mati'); return asli.query(sql, p); } };
    try {
      const r = await adi.post('/api/surat', { multipart: form({ tanggal_mulai: '2026-09-17', tanggal_selesai: '2026-09-17' }) });
      assert.equal(r.status, 500);
      assert.equal(r.data.pesan, 'Terjadi kesalahan pada server. Silakan coba lagi.', 'detail galat internal tidak bocor');
    } finally { env.ctx.db = asli; }
    assert.equal(semuaBerkas(env.dirStorage).length, sebelum);
  });

  test('5.4 riwayat hanya milik sendiri, batal hanya untuk menunggu (aturan 5) dan menghapus berkas', async () => {
    const a = await adi.post('/api/surat', { multipart: form({ tanggal_mulai: '2026-09-17', tanggal_selesai: '2026-09-17' }) });
    const id = a.data.data.id_surat;
    const riwayat = await adi.get('/api/surat');
    assert.ok(riwayat.data.data.every((s) => s.id_siswa === d.siswa[0]));
    assert.ok(!(await citra.get('/api/surat')).data.data.some((s) => s.id_surat === id));
    const berkas = (await env.db.query('SELECT path_file FROM surat_izin WHERE id_surat=$1', [id]))[0].path_file;
    assert.equal((await citra.delete(`/api/surat/${id}`)).status, 404, 'surat siswa lain');
    assert.equal((await budi.delete(`/api/surat/${id}`)).status, 403);
    assert.equal((await adi.delete(`/api/surat/${id}`)).status, 200);
    assert.equal(fs.existsSync(path.join(env.dirStorage, berkas)), false, 'berkas ikut terhapus');
    assert.equal((await adi.delete(`/api/surat/${id}`)).status, 404);
    const b = (await adi.post('/api/surat', { multipart: form({ tanggal_mulai: '2026-09-17', tanggal_selesai: '2026-09-17' }) })).data.data.id_surat;
    await admin.post(`/api/admin/surat/${b}/keputusan`, { json: { keputusan: 'ditolak', catatan: 'Tidak jelas' } });
    const tolak = await adi.delete(`/api/surat/${b}`);
    assert.equal(tolak.status, 409); assert.match(tolak.data.pesan, /sudah diputuskan/);
    const lihat = (await adi.get('/api/surat')).data.data.find((s) => s.id_surat === b);
    assert.equal(lihat.status_verifikasi, 'ditolak'); assert.equal(lihat.catatan_verifikasi, 'Tidak jelas');
    assert.equal((await adi.get('/api/surat')).status, 200);
    assert.equal((await anon.get('/api/surat')).status, 401);
    assert.equal((await budi.get('/api/surat')).status, 403);
    assert.equal((await admin.get('/api/surat')).status, 403, 'endpoint riwayat khusus siswa');
  });

  test('berkas lewat endpoint terlindungi: pemilik dan admin saja; header aman; berkas hilang -> 404', async () => {
    const r = await bunga.post('/api/surat', { multipart: form({ tanggal_mulai: '2026-09-12', tanggal_selesai: '2026-09-12' }, { nama: 'dok.png', tipe: 'image/png', data: PNG }) });
    const id = r.data.data.id_surat;
    const own = await bunga.get(`/api/surat/${id}/berkas`);
    assert.equal(own.status, 200);
    assert.equal(own.headers.get('content-type'), 'image/png');
    assert.equal(own.headers.get('x-content-type-options'), 'nosniff');
    assert.match(own.headers.get('cache-control'), /private/);
    assert.match(own.headers.get('content-disposition'), /^inline; filename="surat-\d+\.png"/);
    assert.ok(own.buf.equals(PNG));
    assert.match((await bunga.get(`/api/surat/${id}/berkas?unduh=1`)).headers.get('content-disposition'), /^attachment/);
    assert.equal((await admin.get(`/api/surat/${id}/berkas`)).status, 200);
    assert.equal((await adi.get(`/api/surat/${id}/berkas`)).status, 404, 'siswa lain tidak bisa membuka');
    assert.equal((await budi.get(`/api/surat/${id}/berkas`)).status, 403);
    assert.equal((await anon.get(`/api/surat/${id}/berkas`)).status, 401);
    assert.equal((await bunga.get('/api/surat/999999/berkas')).status, 404);
    assert.equal((await anon.get('/storage/surat/x.pdf')).status, 404, 'storage tidak disajikan publik');
    const p = (await env.db.query('SELECT path_file FROM surat_izin WHERE id_surat=$1', [id]))[0].path_file;
    fs.rmSync(path.join(env.dirStorage, p));
    assert.equal((await bunga.get(`/api/surat/${id}/berkas`)).status, 404);
    await bunga.delete(`/api/surat/${id}`);
  });

  test('halaman siswa: /siswa/surat dan /siswa/surat/baru dirender; peran lain 403', async () => {
    assert.equal((await adi.get('/siswa/surat')).status, 200);
    const baru = await adi.get('/siswa/surat/baru');
    assert.equal(baru.status, 200);
    assert.match(baru.teks, /enctype="multipart\/form-data"/);
    assert.match(baru.teks, /maksimal 2 MB/);
    assert.match(baru.teks, /min="2026-09-10"/);
    assert.equal((await budi.get('/siswa/surat')).status, 403);
    assert.equal((await admin.get('/siswa/surat/baru')).status, 403);
  });
});
