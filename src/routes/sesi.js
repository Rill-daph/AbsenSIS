import { bad, forbidden, wajibId, wajibBulan, bulanIni, hariIni } from '../util.js';
import * as S from '../services/sesi.js';
import { halamanSesi } from '../views/sesi.js';

const GURU_ADMIN = ['guru', 'admin'];
const objek = (c) => { if (c.input._bukanObjek) throw bad('Isi permintaan harus berupa objek JSON'); return c.input; };

export function daftar(r) {
  // ---- API 3.1 - 3.3 ----
  r.get('/api/sesi', GURU_ADMIN, async (c) => c.json(200, { data: await S.daftarSesi(c.ctx, c.user, c.query) }));
  r.post('/api/sesi', GURU_ADMIN, async (c) => c.json(201, { pesan: 'Sesi pertemuan dibuat', data: await S.buatSesi(c.ctx, c.user, objek(c)) }));
  r.patch('/api/sesi/:id', GURU_ADMIN, async (c) => c.json(200, { pesan: 'Sesi pertemuan diperbarui', data: await S.ubahSesi(c.ctx, c.user, wajibId(c.params.id), objek(c)) }));
  r.delete('/api/sesi/:id', GURU_ADMIN, async (c) => {
    const hasil = await S.hapusSesi(c.ctx, c.user, wajibId(c.params.id), { konfirmasi: c.query.konfirmasi === '1' });
    c.json(200, { pesan: hasil.jumlah_absensi_terhapus ? `Sesi dan ${hasil.jumlah_absensi_terhapus} data absensinya dihapus` : 'Sesi dihapus', ...hasil });
  });

  // ---- Halaman /guru/sesi dan /admin/sesi ----
  for (const basis of ['guru', 'admin']) {
    r.get(`/${basis}/sesi`, [basis], async (c) => {
      const bulan = c.query.bulan ? wajibBulan(c.query.bulan) : bulanIni(c.ctx);
      const idMapel = c.query.id_mapel || '';
      const daftarSesi = await S.daftarSesi(c.ctx, c.user, { bulan, id_mapel: idMapel });
      const mapel = await S.mapelUntuk(c.ctx, c.user);
      const ubah = c.query.ubah ? await S.ambilSesi(c.ctx, wajibId(c.query.ubah), c.user) : null;
      if (ubah && !ubah.bisa_ubah) throw forbidden('Anda hanya dapat mengubah sesi pada mata pelajaran yang Anda ampu');
      c.html(200, halamanSesi(c, { basis, daftar: daftarSesi, mapel, ubah, bulan, idMapel, hariIni: hariIni(c.ctx) }));
    });
  }
}
