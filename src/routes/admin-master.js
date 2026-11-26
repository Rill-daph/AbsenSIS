import { bad, wajibId } from '../util.js';
import * as M from '../services/master.js';
import * as A from '../services/akun.js';
import * as V from '../views/admin-master.js';

const ADMIN = ['admin'];
const objek = (c) => { if (c.input._bukanObjek) throw bad('Isi permintaan harus berupa objek JSON'); return c.input; };
const id = (c) => wajibId(c.params.id);

export function daftar(r) {
  // ---------- API 2.1 Siswa ----------
  r.get('/api/admin/siswa', ADMIN, async (c) => c.json(200, { data: await M.daftarSiswa(c.ctx) }));
  r.post('/api/admin/siswa', ADMIN, async (c) => c.json(201, { pesan: 'Siswa ditambahkan', data: await M.buatSiswa(c.ctx, objek(c)) }));
  r.patch('/api/admin/siswa/:id', ADMIN, async (c) => c.json(200, { pesan: 'Data siswa diperbarui', data: await M.ubahSiswa(c.ctx, id(c), objek(c)) }));
  // ---------- API 2.2 Guru ----------
  r.get('/api/admin/guru', ADMIN, async (c) => c.json(200, { data: await M.daftarGuru(c.ctx) }));
  r.post('/api/admin/guru', ADMIN, async (c) => c.json(201, { pesan: 'Guru ditambahkan', data: await M.buatGuru(c.ctx, objek(c)) }));
  r.patch('/api/admin/guru/:id', ADMIN, async (c) => c.json(200, { pesan: 'Data guru diperbarui', data: await M.ubahGuru(c.ctx, id(c), objek(c)) }));
  // ---------- API 2.3 Mapel ----------
  r.get('/api/admin/mapel', ADMIN, async (c) => c.json(200, { data: await M.daftarMapel(c.ctx) }));
  r.post('/api/admin/mapel', ADMIN, async (c) => c.json(201, { pesan: 'Mata pelajaran ditambahkan', data: await M.buatMapel(c.ctx, objek(c)) }));
  r.patch('/api/admin/mapel/:id', ADMIN, async (c) => c.json(200, { pesan: 'Mata pelajaran diperbarui', data: await M.ubahMapel(c.ctx, id(c), objek(c)) }));
  // ---------- API 1.2 Akun ----------
  r.get('/api/admin/akun', ADMIN, async (c) => c.json(200, { data: await A.daftarAkun(c.ctx) }));
  r.post('/api/admin/akun', ADMIN, async (c) => c.json(201, { pesan: 'Akun dibuat', data: await A.buatAkun(c.ctx, objek(c)) }));
  r.patch('/api/admin/akun/:id', ADMIN, async (c) => c.json(200, { pesan: 'Akun diperbarui', data: await A.ubahAkun(c.ctx, c.user, id(c), objek(c)) }));

  // ---------- Halaman ----------
  const ubahId = (c) => (c.query.ubah ? wajibId(c.query.ubah) : null);
  r.get('/admin/siswa', ADMIN, async (c) => {
    const ubah = ubahId(c);
    c.html(200, V.halamanSiswa(c, { daftar: await M.daftarSiswa(c.ctx), ubah: ubah ? await M.ambilSiswa(c.ctx, ubah) : null }));
  });
  r.get('/admin/guru', ADMIN, async (c) => {
    const ubah = ubahId(c);
    c.html(200, V.halamanGuru(c, { daftar: await M.daftarGuru(c.ctx), ubah: ubah ? await M.ambilGuru(c.ctx, ubah) : null }));
  });
  r.get('/admin/mapel', ADMIN, async (c) => {
    const ubah = ubahId(c);
    c.html(200, V.halamanMapel(c, { daftar: await M.daftarMapel(c.ctx), guru: await M.daftarGuru(c.ctx), ubah: ubah ? await M.ambilMapel(c.ctx, ubah) : null }));
  });
  r.get('/admin/akun', ADMIN, async (c) => {
    const ubah = ubahId(c);
    const akun = ubah ? await A.ambilAkun(c.ctx, ubah) : null;
    // saat mengubah, sertakan siswa/guru yang sedang tertaut agar tetap muncul di pilihan
    const siswa = await A.siswaTanpaAkun(c.ctx), guru = await A.guruTanpaAkun(c.ctx);
    if (akun?.id_siswa) siswa.push({ id_siswa: akun.id_siswa, nis: akun.nis, nama_siswa: akun.nama_siswa });
    if (akun?.id_guru) guru.push({ id_guru: akun.id_guru, nama_guru: akun.nama_guru });
    c.html(200, V.halamanAkun(c, { daftar: await A.daftarAkun(c.ctx), siswa, guru, ubah: akun }));
  });
}
