import { bad, wajibId } from '../util.js';
import * as Ab from '../services/absensi.js';
import { halamanAbsensi } from '../views/absensi.js';

const GURU_ADMIN = ['guru', 'admin'];
const objek = (c) => { if (c.input._bukanObjek) throw bad('Isi permintaan harus berupa objek JSON'); return c.input; };

export function daftar(r) {
  // 4.1
  r.get('/api/sesi/:id/absensi', GURU_ADMIN, async (c) => c.json(200, { data: await Ab.daftarAbsensiSesi(c.ctx, c.user, wajibId(c.params.id)) }));
  // 4.2 (bulk upsert)
  r.put('/api/sesi/:id/absensi', GURU_ADMIN, async (c) => {
    const h = await Ab.simpanAbsensi(c.ctx, c.user, wajibId(c.params.id), objek(c));
    c.json(200, { pesan: `Absensi disimpan: ${h.dibuat} baru, ${h.diubah} diubah, ${h.tidak_berubah} tanpa perubahan`, ...h });
  });
  // 4.3
  r.patch('/api/absensi/:id', GURU_ADMIN, async (c) => c.json(200, { pesan: 'Absensi dikoreksi', data: await Ab.koreksiAbsensi(c.ctx, c.user, wajibId(c.params.id), objek(c)) }));

  // Halaman
  r.get('/guru/sesi/:id/absensi', ['guru'], async (c) => c.html(200, halamanAbsensi(c, { basis: 'guru', data: await Ab.daftarAbsensiSesi(c.ctx, c.user, wajibId(c.params.id)) })));
  r.get('/admin/absensi/:sesiId', ['admin'], async (c) => c.html(200, halamanAbsensi(c, { basis: 'admin', data: await Ab.daftarAbsensiSesi(c.ctx, c.user, wajibId(c.params.sesiId)) })));
}
