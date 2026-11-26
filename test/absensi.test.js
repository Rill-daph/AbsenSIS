import { test, before, after, describe } from 'node:test';
import assert from 'node:assert/strict';
import { buatEnv, isiDasar, sisipSurat } from './helpers.js';
import { mulaiServer } from './http.js';

describe('tahap 5: catat absensi (4.0)', () => {
  let env, srv, d, budi, sari, admin, siswa;
  const mulai = async () => {
    env = await buatEnv(); d = await isiDasar(env); srv = await mulaiServer(env);
    budi = srv.buatKlien(); await budi.login('budi');
    sari = srv.buatKlien(); await sari.login('sari');
    admin = srv.buatKlien(); await admin.login('admin');
    siswa = srv.buatKlien(); await siswa.login('2026001');
  };
  const buatSesi = async (tanggal, jamMulai = '07:00:00') => (await env.db.query("INSERT INTO sesi_pertemuan (id_mapel, tanggal, jam_mulai, jam_selesai) VALUES ($1,$2,$3,'23:00:00') RETURNING id_sesi", [d.m1, tanggal, jamMulai]))[0].id_sesi;
  const semua = (st, o = {}) => ({ json: { items: d.siswa.map((id) => ({ id_siswa: id, id_status: st, ...o })) } });
  const hitung = async (idSesi) => (await env.db.query('SELECT COUNT(*) AS n FROM absensi WHERE id_sesi=$1', [idSesi]))[0].n;
  before(mulai);
  after(async () => { await srv.tutup(); await env.tutup(); });

  test('4.1 daftar siswa aktif; hanya guru pemilik mapel/admin; siswa nonaktif tidak tampil', async () => {
    const r = await budi.get(`/api/sesi/${d.sesi[0]}/absensi`);
    assert.equal(r.status, 200);
    assert.equal(r.data.data.siswa.length, 3);
    assert.ok(r.data.data.siswa.every((s) => s.id_status === null && s.otomatis === false));
    assert.deepEqual(r.data.data.status.map((s) => s.kode), ['H', 'I', 'S', 'A']);
    assert.equal((await sari.get(`/api/sesi/${d.sesi[0]}/absensi`)).status, 403, 'guru mapel lain');
    assert.equal((await siswa.get(`/api/sesi/${d.sesi[0]}/absensi`)).status, 403);
    assert.equal((await admin.get(`/api/sesi/${d.sesi[0]}/absensi`)).status, 200);
    assert.equal((await budi.get('/api/sesi/999999/absensi')).status, 404);
    await env.db.query('UPDATE siswa SET aktif=$1 WHERE id_siswa=$2', [false, d.siswa[2]]);
    assert.equal((await budi.get(`/api/sesi/${d.sesi[0]}/absensi`)).data.data.siswa.length, 2);
    await env.db.query('UPDATE siswa SET aktif=$1 WHERE id_siswa=$2', [true, d.siswa[2]]);
  });

  test('aturan 1: simpan = upsert, satu siswa satu absensi per sesi', async () => {
    const a = await budi.put(`/api/sesi/${d.sesi[0]}/absensi`, semua(1));
    assert.equal(a.status, 200); assert.equal(a.data.dibuat, 3);
    const b = await budi.put(`/api/sesi/${d.sesi[0]}/absensi`, semua(1));
    assert.equal(b.data.tidak_berubah, 3); assert.equal(b.data.dibuat, 0);
    assert.equal(await hitung(d.sesi[0]), 3, 'tidak ada baris ganda');
    const c = await budi.put(`/api/sesi/${d.sesi[0]}/absensi`, { json: { items: [{ id_siswa: d.siswa[2], id_status: 1, catatan: 'Catatan saja' }] } });
    assert.equal(c.data.diubah, 1, 'perubahan catatan saja dihitung diubah');
    const hasil = (await budi.get(`/api/sesi/${d.sesi[0]}/absensi`)).data.data.siswa;
    assert.ok(hasil.every((s) => s.kode === 'H' && s.tersimpan));
    assert.equal(hasil.find((s) => s.id_siswa === d.siswa[2]).catatan, 'Catatan saja');
  });

  test('aturan 2: guru lain 403 (tidak ada yang tersimpan), admin boleh pada semua sesi', async () => {
    const s = await buatSesi('2026-09-13', '08:00:00');
    assert.equal((await sari.put(`/api/sesi/${s}/absensi`, semua(1))).status, 403);
    assert.equal(await hitung(s), 0);
    assert.equal((await siswa.put(`/api/sesi/${s}/absensi`, semua(1))).status, 403);
    assert.equal((await admin.put(`/api/sesi/${s}/absensi`, semua(1))).status, 200);
  });

  test('aturan 3: tidak ada absensi untuk sesi di masa depan; hari ini boleh', async () => {
    const depan = await buatSesi('2026-09-18');
    const r = await budi.put(`/api/sesi/${depan}/absensi`, semua(1));
    assert.equal(r.status, 400); assert.match(r.data.pesan, /belum berlangsung/);
    assert.equal((await admin.put(`/api/sesi/${depan}/absensi`, semua(1))).status, 400, 'admin pun tidak');
    assert.equal(await hitung(depan), 0);
    assert.equal((await budi.get(`/api/sesi/${depan}/absensi`)).data.data.sesi_mendatang, true);
    const hariIni = await buatSesi('2026-09-17');
    assert.equal((await budi.put(`/api/sesi/${hariIni}/absensi`, semua(1))).status, 200);
  });

  test('aturan 2: batas koreksi guru 7 hari (hari ke-7 boleh, ke-8 terkunci); mencatat awal tidak dibatasi; admin tanpa batas', async () => {
    const h7 = await buatSesi('2026-09-10', '07:00:00'); // tepat 7 hari lalu
    await budi.put(`/api/sesi/${h7}/absensi`, semua(1));
    const ok = await budi.put(`/api/sesi/${h7}/absensi`, { json: { items: [{ id_siswa: d.siswa[0], id_status: 4, catatan: 'Salah catat' }] } });
    assert.equal(ok.status, 200, 'selisih 7 hari masih boleh');
    const h8 = await buatSesi('2026-09-09', '07:00:00'); // 8 hari lalu
    const awal = await budi.put(`/api/sesi/${h8}/absensi`, semua(1));
    assert.equal(awal.status, 200, 'pencatatan awal pada sesi lama diperbolehkan');
    const tolak = await budi.put(`/api/sesi/${h8}/absensi`, { json: { items: [{ id_siswa: d.siswa[0], id_status: 4, catatan: 'Koreksi' }] } });
    assert.equal(tolak.status, 403); assert.match(tolak.data.pesan, /Adi Pratama/);
    const dataAman = (await admin.get(`/api/sesi/${h8}/absensi`)).data.data.siswa.find((s) => s.id_siswa === d.siswa[0]);
    assert.equal(dataAman.kode, 'H');
    const lihat = (await budi.get(`/api/sesi/${h8}/absensi`)).data.data;
    assert.equal(lihat.koreksi_guru_terkunci, true);
    assert.ok(lihat.siswa.every((s) => s.terkunci));
    const idAbs = dataAman.id_absensi;
    assert.equal((await budi.patch(`/api/absensi/${idAbs}`, { json: { id_status: 4, catatan: 'x' } })).status, 403);
    const adm = await admin.patch(`/api/absensi/${idAbs}`, { json: { id_status: 4, catatan: 'Koreksi admin' } });
    assert.equal(adm.status, 200); assert.equal(adm.data.data.kode, 'A');
    assert.equal((await admin.put(`/api/sesi/${h8}/absensi`, { json: { items: [{ id_siswa: d.siswa[1], id_status: 3, catatan: 'Surat menyusul' }] } })).status, 200);
  });

  test('4.3 perubahan status wajib beralasan (PUT dan PATCH) dan atomik', async () => {
    const s = await buatSesi('2026-09-16', '09:00:00');
    await budi.put(`/api/sesi/${s}/absensi`, semua(1));
    const tanpa = await budi.put(`/api/sesi/${s}/absensi`, { json: { items: [{ id_siswa: d.siswa[0], id_status: 4 }, { id_siswa: d.siswa[1], id_status: 3 }] } });
    assert.equal(tanpa.status, 400); assert.match(tanpa.data.pesan, /Adi Pratama/);
    assert.match(tanpa.data.pesan, /Bunga Lestari/);
    const abs = (await env.db.query('SELECT id_absensi FROM absensi WHERE id_sesi=$1 AND id_siswa=$2', [s, d.siswa[0]]))[0].id_absensi;
    assert.equal((await budi.patch(`/api/absensi/${abs}`, { json: { id_status: 4 } })).status, 400);
    assert.equal((await budi.patch(`/api/absensi/${abs}`, { json: { id_status: 4, catatan: '   ' } })).status, 400);
    assert.equal((await budi.patch(`/api/absensi/${abs}`, { json: { id_status: 9, catatan: 'x' } })).status, 400);
    assert.equal((await budi.patch(`/api/absensi/${abs}`, { json: { id_status: 4, catatan: 'x'.repeat(201) } })).status, 400);
    assert.equal((await sari.patch(`/api/absensi/${abs}`, { json: { id_status: 4, catatan: 'x' } })).status, 403);
    assert.equal((await siswa.patch(`/api/absensi/${abs}`, { json: { id_status: 4, catatan: 'x' } })).status, 403);
    assert.equal((await budi.patch('/api/absensi/999999', { json: { id_status: 4, catatan: 'x' } })).status, 404);
    const kode = async () => (await env.db.query('SELECT id_status FROM absensi WHERE id_absensi=$1', [abs]))[0].id_status;
    assert.equal(await kode(), 1, 'tidak ada yang berubah setelah semua penolakan');
    const ok = await budi.patch(`/api/absensi/${abs}`, { json: { id_status: 4, catatan: 'Ternyata bolos' } });
    assert.equal(ok.status, 200); assert.equal(ok.data.data.kode, 'A');
    assert.equal(await kode(), 4);
  });

  test('4.3 koreksi ke Hadir/Alpa mengosongkan id_surat; kembali ke Sakit memulihkannya bila surat cocok', async () => {
    const s = d.sesi[1];
    const surat = await sisipSurat(env.db, { idSiswa: d.siswa[1], jenis: 'sakit', mulai: '2026-09-15', selesai: '2026-09-16', status: 'disetujui', idVerif: d.idAdmin });
    await admin.put(`/api/sesi/${s}/absensi`, { json: { items: [{ id_siswa: d.siswa[1], id_status: 3 }] } });
    const abs = (await env.db.query('SELECT id_absensi, id_surat FROM absensi WHERE id_sesi=$1 AND id_siswa=$2', [s, d.siswa[1]]))[0];
    assert.equal(abs.id_surat, surat, 'Sakit + surat sakit disetujui -> id_surat terisi');
    const h = await admin.patch(`/api/absensi/${abs.id_absensi}`, { json: { id_status: 1, catatan: 'Ternyata masuk' } });
    assert.equal(h.data.data.id_surat, null);
    const a = await admin.patch(`/api/absensi/${abs.id_absensi}`, { json: { id_status: 4, catatan: 'Bolos' } });
    assert.equal(a.data.data.id_surat, null);
    const lagi = await admin.patch(`/api/absensi/${abs.id_absensi}`, { json: { id_status: 3, catatan: 'Surat dokter' } });
    assert.equal(lagi.data.data.id_surat, surat);
    const izin = await admin.patch(`/api/absensi/${abs.id_absensi}`, { json: { id_status: 2, catatan: 'Diubah jadi izin' } });
    assert.equal(izin.data.data.id_surat, null, 'jenis surat (sakit) tidak cocok dengan status Izin');
  });

  test('aturan 8 / 4.1: surat disetujui mengisi otomatis; sesi yang dibuat SETELAH surat disetujui tetap terisi', async () => {
    const surat = await sisipSurat(env.db, { idSiswa: d.siswa[0], jenis: 'izin', mulai: '2026-09-22', selesai: '2026-09-23', status: 'disetujui', idVerif: d.idAdmin });
    const baru = await buatSesi('2026-09-22', '12:00:00'); // dibuat setelah surat disetujui
    const r = (await budi.get(`/api/sesi/${baru}/absensi`)).data.data;
    const adi = r.siswa.find((s) => s.id_siswa === d.siswa[0]);
    assert.equal(adi.kode, 'I'); assert.equal(adi.otomatis, true); assert.equal(adi.id_surat, surat); assert.equal(adi.tersimpan, false);
    assert.equal(r.siswa.find((s) => s.id_siswa === d.siswa[1]).kode, null, 'yang lain tetap kosong');
    const diluarRentang = await buatSesi('2026-09-24', '12:00:00');
    assert.equal((await budi.get(`/api/sesi/${diluarRentang}/absensi`)).data.data.siswa.find((s) => s.id_siswa === d.siswa[0]).kode, null);
    // sesi masih di masa depan (22 Sep) -> simpan ditolak; uji simpan dengan sesi lampau
    await env.db.query("UPDATE surat_izin SET tanggal_mulai='2026-09-11', tanggal_selesai='2026-09-12' WHERE id_surat=$1", [surat]);
    const lampau = await buatSesi('2026-09-11', '12:00:00');
    const prefill = (await budi.get(`/api/sesi/${lampau}/absensi`)).data.data.siswa.find((s) => s.id_siswa === d.siswa[0]);
    assert.equal(prefill.kode, 'I');
    const simpan = await budi.put(`/api/sesi/${lampau}/absensi`, { json: { items: [{ id_siswa: d.siswa[0], id_status: prefill.id_status }, { id_siswa: d.siswa[1], id_status: 1 }] } });
    assert.equal(simpan.status, 200);
    const tersimpan = (await env.db.query('SELECT id_status, id_surat FROM absensi WHERE id_sesi=$1 AND id_siswa=$2', [lampau, d.siswa[0]]))[0];
    assert.equal(tersimpan.id_status, 2); assert.equal(tersimpan.id_surat, surat);
    const manual = (await env.db.query('SELECT id_surat FROM absensi WHERE id_sesi=$1 AND id_siswa=$2', [lampau, d.siswa[1]]))[0];
    assert.equal(manual.id_surat, null);
  });

  test('validasi payload dan atomisitas: satu item salah membatalkan semua', async () => {
    const s = await buatSesi('2026-09-12', '10:00:00');
    const put = (items) => budi.put(`/api/sesi/${s}/absensi`, { json: { items } });
    assert.equal((await put([])).status, 400);
    assert.equal((await budi.put(`/api/sesi/${s}/absensi`, { json: {} })).status, 400);
    assert.equal((await put([{ id_siswa: d.siswa[0], id_status: 9 }])).status, 400);
    assert.equal((await put([{ id_siswa: d.siswa[0], id_status: 'H' }])).status, 400);
    assert.equal((await put([{ id_siswa: d.siswa[0], id_status: 1 }, { id_siswa: d.siswa[0], id_status: 4 }])).status, 400, 'duplikat siswa');
    assert.equal((await put([{ id_siswa: d.siswa[0], id_status: 1 }, { id_siswa: 99999, id_status: 1 }])).status, 400, 'siswa tak dikenal');
    assert.equal((await put([{ id_siswa: d.siswa[0], id_status: 1, catatan: 'x'.repeat(201) }])).status, 400);
    assert.equal((await put('bukan array')).status, 400);
    assert.equal(await hitung(s), 0, 'tidak ada data parsial');
    await env.db.query('UPDATE siswa SET aktif=$1 WHERE id_siswa=$2', [false, d.siswa[2]]);
    assert.equal((await put([{ id_siswa: d.siswa[2], id_status: 1 }])).status, 400, 'siswa nonaktif tidak bisa diabsen');
    await env.db.query('UPDATE siswa SET aktif=$1 WHERE id_siswa=$2', [true, d.siswa[2]]);
    assert.equal((await budi.put(`/api/sesi/${s}/absensi`, { rawBody: 'x', tipe: 'text/plain' })).status, 415);
  });

  test('halaman absensi guru/admin dirender dengan label teks status dan tombol Tandai semua hadir', async () => {
    const g = await budi.get(`/guru/sesi/${d.sesi[0]}/absensi`);
    assert.equal(g.status, 200);
    assert.match(g.teks, /Tandai semua hadir/);
    assert.match(g.teks, /<b>H<\/b> Hadir/);
    assert.match(g.teks, /<b>A<\/b> Alpa/);
    assert.match(g.teks, /Adi Pratama/);
    assert.equal((await sari.get(`/guru/sesi/${d.sesi[0]}/absensi`)).status, 403);
    assert.equal((await admin.get(`/guru/sesi/${d.sesi[0]}/absensi`)).status, 403, 'admin memakai /admin/absensi');
    assert.equal((await admin.get(`/admin/absensi/${d.sesi[0]}`)).status, 200);
    assert.equal((await budi.get(`/admin/absensi/${d.sesi[0]}`)).status, 403);
    assert.equal((await siswa.get(`/admin/absensi/${d.sesi[0]}`)).status, 403);
    assert.equal((await budi.get('/guru/sesi/abc/absensi')).status, 400);
    const depan = await buatSesi('2026-09-30');
    assert.match((await budi.get(`/guru/sesi/${depan}/absensi`)).teks, /belum berlangsung/);
  });
});
