import { bad, wajibId, wajibBulan, bulanIni, hariIni } from '../util.js';
import * as R from '../services/rekap.js';
import * as S from '../services/sesi.js';
import * as Su from '../services/surat.js';
import * as V from '../views/rekap.js';

const objekBulan = (c) => (c.query.bulan ? wajibBulan(c.query.bulan) : bulanIni(c.ctx));
const semuaOpsi = (c) => c.query.semua === '1' || c.query.semua === 'true';

export function daftar(r) {
  // ---- API 7.x ----
  r.get('/api/rekap/saya', ['siswa'], async (c) => c.json(200, { data: await R.rekapSaya(c.ctx, c.user, objekBulan(c)) }));
  r.get('/api/rekap/sesi/:id', ['guru', 'admin'], async (c) => c.json(200, { data: await R.rekapSesi(c.ctx, c.user, wajibId(c.params.id)) }));
  r.get('/api/rekap/kelas', ['guru', 'admin'], async (c) => c.json(200, { data: await R.rekapKelas(c.ctx, objekBulan(c), { semua: semuaOpsi(c) }) }));
  r.get('/api/rekap/kelas/export', ['admin'], async (c) => {
    if (!c.query.bulan) throw bad('Parameter bulan (YYYY-MM) wajib diisi');
    const { nama, isi } = await R.ekspor(c.ctx, wajibBulan(c.query.bulan), c.query.format ?? 'csv', { semua: semuaOpsi(c) });
    c.berkas(200, 'text/csv; charset=utf-8', Buffer.from(isi, 'utf8'), { 'Content-Disposition': `attachment; filename="${nama}"`, 'Cache-Control': 'no-store' });
  });

  // ---- Dashboard dan halaman rekap ----
  r.get('/siswa', ['siswa'], async (c) => {
    const bulan = bulanIni(c.ctx);
    const rekap = await R.rekapSaya(c.ctx, c.user, bulan);
    const surat = await Su.riwayatSaya(c.ctx, c.user);
    c.html(200, V.dashboardSiswa(c, { rekap, suratTerakhir: surat[0] ?? null, bulan }));
  });
  r.get('/siswa/rekap', ['siswa'], async (c) => c.html(200, V.halamanRekapSaya(c, { rekap: await R.rekapSaya(c.ctx, c.user, objekBulan(c)) })));

  r.get('/guru', ['guru'], async (c) => {
    const hari = hariIni(c.ctx);
    c.html(200, V.dashboardGuru(c, { sesiHariIni: (await S.daftarSesi(c.ctx, c.user, { tanggal: hari })), hariIni: hari }));
  });
  r.get('/guru/rekap', ['guru'], async (c) => {
    const bulan = objekBulan(c), idMapel = c.query.id_mapel || '';
    c.html(200, V.halamanRekapGuru(c, {
      bulan, idMapel, mapel: await S.mapelUntuk(c.ctx, c.user),
      perSesi: await R.ringkasanPerSesi(c.ctx, c.user, { bulan, idMapel }),
      kelas: await R.rekapKelas(c.ctx, bulan),
      detail: c.query.sesi ? await R.rekapSesi(c.ctx, c.user, wajibId(c.query.sesi)) : null,
    }));
  });

  r.get('/admin', ['admin'], async (c) => {
    const bulan = bulanIni(c.ctx);
    const siswa = (await c.ctx.db.query('SELECT COUNT(*) AS n FROM siswa WHERE aktif'))[0].n;
    c.html(200, V.dashboardAdmin(c, {
      bulan, menunggu: await Su.jumlahMenunggu(c.ctx), siswaAktif: siswa,
      sesiHariIni: (await S.daftarSesi(c.ctx, c.user, { tanggal: hariIni(c.ctx) })).length,
      kelas: await R.rekapKelas(c.ctx, bulan),
    }));
  });
  r.get('/admin/laporan', ['admin'], async (c) => {
    const bulan = objekBulan(c), semua = semuaOpsi(c);
    c.html(200, V.halamanLaporan(c, {
      bulan, semua, kelas: await R.rekapKelas(c.ctx, bulan, { semua }),
      perSesi: await R.ringkasanPerSesi(c.ctx, c.user, { bulan }),
      detail: c.query.sesi ? await R.rekapSesi(c.ctx, c.user, wajibId(c.query.sesi)) : null,
    }));
  });
}
