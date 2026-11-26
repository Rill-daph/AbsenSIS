import { html, fmtTanggal } from '../util.js';
import { layout, halamanJudul, tabel, kosong, field, inputTeks, pilih, formulir, pilihBulan, attrs } from './ui.js';

/** basis: 'guru' | 'admin' menentukan tautan ke halaman absensi. */
export const tautanAbsensi = (basis, id) => (basis === 'admin' ? `/admin/absensi/${id}` : `/guru/sesi/${id}/absensi`);

function formSesi(basis, mapel, s, hariIni) {
  const edit = !!s;
  const terkunci = edit && s.jumlah_absensi > 0;
  return formulir(edit ? `/api/sesi/${s.id_sesi}` : '/api/sesi', { metode: edit ? 'PATCH' : 'POST', redirect: `/${basis}/sesi`, kelas: 'kartu form lebar' }, html`
    ${terkunci ? html`<p class="info penuh">Sesi ini sudah memiliki ${s.jumlah_absensi} data absensi, sehingga mata pelajaran dan tanggal tidak dapat diubah.</p>` : ''}
    ${field('Mata pelajaran', html`<select ${attrs({ name: 'id_mapel', required: true, disabled: terkunci })}>${mapel.map((m) => html`<option value="${m.id_mapel}" ${attrs({ selected: m.id_mapel === s?.id_mapel })}>${m.nama_mapel}${basis === 'admin' ? ` (${m.nama_guru})` : ''}</option>`)}</select>`)}
    ${field('Tanggal', html`<input ${attrs({ type: 'date', name: 'tanggal', value: s?.tanggal ?? hariIni, required: true, disabled: terkunci })}>`)}
    ${field('Jam mulai', html`<input ${attrs({ type: 'time', name: 'jam_mulai', value: s?.jam_mulai ?? '07:00', required: true })}>`)}
    ${field('Jam selesai', html`<input ${attrs({ type: 'time', name: 'jam_selesai', value: s?.jam_selesai ?? '08:30', required: true })}>`)}
    ${field('Topik (opsional)', inputTeks('topik', { nilai: s?.topik ?? '', maks: 200 }))}
    <div class="aksi penuh"><button class="tombol" type="submit">${edit ? 'Simpan perubahan' : 'Buat sesi'}</button>${edit ? html`<a class="tombol sekunder" href="/${basis}/sesi">Batal</a>` : ''}</div>`);
}

export function halamanSesi(c, { basis, daftar, mapel, ubah, bulan, idMapel, hariIni }) {
  const filterMapel = html`<label class="field inline"><span class="label">Mapel</span>${pilih('id_mapel', mapel.map((m) => [m.id_mapel, m.nama_mapel]), idMapel, { kosongLabel: 'Semua' })}</label>`;
  return layout(c, { judul: 'Sesi Pertemuan', aktif: `/${basis}/sesi`, isi: html`
    ${halamanJudul('Sesi Pertemuan')}
    ${!mapel.length ? html`<p class="peringatan">${basis === 'guru' ? 'Anda belum ditetapkan sebagai pengampu mata pelajaran apa pun. Hubungi admin.' : 'Belum ada mata pelajaran. Tambahkan di menu Mapel.'}</p>` : ''}
    ${mapel.length ? (ubah ? html`<h2>Ubah sesi</h2>${formSesi(basis, mapel, ubah, hariIni)}` : html`<details class="kartu"><summary><b>+ Buat sesi baru</b></summary>${formSesi(basis, mapel, null, hariIni)}</details>`) : ''}
    ${pilihBulan(`/${basis}/sesi`, bulan, filterMapel)}
    ${daftar.length ? tabel(['Tanggal', 'Jam', 'Mata pelajaran', 'Topik', ...(basis === 'admin' ? ['Guru'] : []), 'Absensi', 'Aksi'], daftar.map((s) => html`<tr>
      <td>${fmtTanggal(s.tanggal)}</td><td>${s.jam_mulai}–${s.jam_selesai}</td><td>${s.nama_mapel}</td><td>${s.topik ?? '-'}</td>${basis === 'admin' ? html`<td>${s.nama_guru}</td>` : ''}
      <td>${s.jumlah_absensi ? `${s.jumlah_absensi} tercatat` : html`<span class="redup">belum</span>`}</td>
      <td class="aksi">${s.bisa_ubah ? html`<a class="tombol kecil" href="${tautanAbsensi(basis, s.id_sesi)}">Absensi</a><a class="tombol kecil sekunder" href="/${basis}/sesi?ubah=${s.id_sesi}&bulan=${bulan}">Ubah</a>
        <button class="tombol kecil bahaya" type="button" data-hapus="/api/sesi/${s.id_sesi}" data-konfirmasi="Hapus sesi ${s.nama_mapel} tanggal ${s.tanggal}?">Hapus</button>` : html`<span class="redup">hanya lihat</span>`}</td></tr>`)) : kosong('Tidak ada sesi pada filter ini.')}` });
}
