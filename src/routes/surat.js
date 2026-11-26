import { bad, wajibId, hariIni, tambahHari } from '../util.js';
import * as Su from '../services/surat.js';
import { halamanSuratSaya, halamanSuratBaru, halamanDaftarSuratAdmin, halamanTinjauSurat } from '../views/surat.js';

const SISWA = ['siswa'], ADMIN = ['admin'];

export function daftar(r) {
  // ---- 5.x (siswa) ----
  r.get('/api/surat', SISWA, async (c) => c.json(200, { data: await Su.riwayatSaya(c.ctx, c.user) }));
  r.post('/api/surat', SISWA, async (c) => {
    const data = await Su.ajukanSurat(c.ctx, c.user, c.input, c.files.berkas);
    c.json(201, { pesan: 'Pengajuan surat terkirim dan menunggu verifikasi admin', data });
  });
  r.delete('/api/surat/:id', SISWA, async (c) => {
    await Su.hapusSurat(c.ctx, c.user, wajibId(c.params.id));
    c.json(200, { pesan: 'Pengajuan surat dibatalkan' });
  });
  // ---- 5.4 / 6.2 berkas lewat endpoint terlindungi (bukan URL publik) ----
  r.get('/api/surat/:id/berkas', ['siswa', 'admin'], async (c) => {
    const b = await Su.ambilBerkas(c.ctx, c.user, wajibId(c.params.id));
    const ext = b.mime === 'application/pdf' ? 'pdf' : b.mime === 'image/png' ? 'png' : 'jpg';
    const jenis = c.query.unduh === '1' ? 'attachment' : 'inline';
    c.berkas(200, b.mime, b.buffer, {
      'Content-Disposition': `${jenis}; filename="surat-${b.id_surat}.${ext}"; filename*=UTF-8''${encodeURIComponent(b.nama)}`,
      'Cache-Control': 'private, no-store',
      'Content-Length': b.buffer.length,
    });
  });
  // ---- 6.x (admin) ----
  r.get('/api/admin/surat', ADMIN, async (c) => c.json(200, { data: await Su.daftarAdmin(c.ctx, { status: c.query.status || undefined }) }));
  r.post('/api/admin/surat/:id/keputusan', ADMIN, async (c) => {
    if (c.input._bukanObjek) throw bad('Isi permintaan harus berupa objek JSON');
    const h = await Su.putuskanSurat(c.ctx, c.user, wajibId(c.params.id), c.input);
    const s = h.sinkron;
    c.json(200, { pesan: h.surat.status_verifikasi === 'disetujui' ? `Surat disetujui. Absensi disinkronkan: ${s.dibuat} dibuat, ${s.ditimpa} diperbarui, ${s.dilewati_hadir} dilewati (sudah Hadir)` : 'Surat ditolak', data: h.surat, sinkron: s });
  });

  // ---- Halaman ----
  r.get('/siswa/surat', SISWA, async (c) => c.html(200, halamanSuratSaya(c, { daftar: await Su.riwayatSaya(c.ctx, c.user) })));
  r.get('/siswa/surat/baru', SISWA, (c) => {
    const h = hariIni(c.ctx);
    c.html(200, halamanSuratBaru(c, { hariIni: h, minTanggal: tambahHari(h, -Su.BATAS_BERLAKU_SURUT_HARI), maksMB: Math.round(c.ctx.config.maxUploadBytes / 1048576) }));
  });
  r.get('/admin/surat', ADMIN, async (c) => {
    const status = c.query.status === undefined ? 'menunggu' : c.query.status;
    c.html(200, halamanDaftarSuratAdmin(c, { daftar: await Su.daftarAdmin(c.ctx, { status: status || undefined }), status }));
  });
  r.get('/admin/surat/:id', ADMIN, async (c) => {
    const surat = await Su.detailAdmin(c.ctx, wajibId(c.params.id));
    c.html(200, halamanTinjauSurat(c, { surat, pratinjau: surat.status_verifikasi === 'menunggu' ? await Su.pratinjauSinkron(c.ctx, surat) : null }));
  });
}
