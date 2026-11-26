import { html, fmtTanggal, fmtWaktu, namaBulan, bulanSebelumnya, bulanBerikutnya } from '../util.js';
import { layout, halamanJudul, tabel, kosong, lencana, lencanaVerif, pilihBulan, matriksRekap, attrs, pilih } from './ui.js';
import { tautanAbsensi } from './sesi.js';

const pct = (v) => (v == null ? '-' : `${v}%`);

export function kartuRingkasan(r) {
  const item = (judul, nilai, kelas = '') => html`<div class="kartu"><div class="redup kecil">${judul}</div><div class="angka-besar ${kelas}">${nilai}</div></div>`;
  return html`<div class="grid">
    ${item('Persentase hadir', pct(r.persen_hadir))}
    ${item('Hadir (H)', r.hadir)}${item('Izin (I)', r.izin)}${item('Sakit (S)', r.sakit)}${item('Alpa (A)', r.alpa)}${item('Belum dicatat', r.belum_dicatat)}
  </div>`;
}
const navBulan = (aksi, bulan) => html`<p class="aksi"><a class="tombol kecil sekunder" href="${aksi}?bulan=${bulanSebelumnya(bulan)}">← ${namaBulan(bulanSebelumnya(bulan))}</a><a class="tombol kecil sekunder" href="${aksi}?bulan=${bulanBerikutnya(bulan)}">${namaBulan(bulanBerikutnya(bulan))} →</a></p>`;

// ---------------- Siswa ----------------
export function dashboardSiswa(c, { rekap, suratTerakhir, bulan }) {
  return layout(c, { judul: 'Beranda Siswa', aktif: '/siswa', isi: html`
    ${halamanJudul(`Halo, ${c.user.nama}`)}
    <h2>Kehadiran ${namaBulan(bulan)}</h2>
    ${kartuRingkasan(rekap.ringkasan)}
    <p class="redup kecil">Persentase hadir = jumlah Hadir dibagi seluruh sesi pada bulan ini. Izin dan Sakit tidak dihitung hadir. Sesi yang belum berlangsung ikut dihitung sebagai “belum dicatat”.</p>
    <h2>Surat izin terakhir</h2>
    ${suratTerakhir ? html`<div class="kartu"><p>${suratTerakhir.jenis_izin === 'sakit' ? 'Sakit' : 'Izin'}: ${fmtTanggal(suratTerakhir.tanggal_mulai)}${suratTerakhir.tanggal_mulai !== suratTerakhir.tanggal_selesai ? ` s.d. ${fmtTanggal(suratTerakhir.tanggal_selesai)}` : ''} ${lencanaVerif(suratTerakhir.status_verifikasi)}</p>
      ${suratTerakhir.catatan_verifikasi ? html`<p class="redup">Catatan admin: ${suratTerakhir.catatan_verifikasi}</p>` : ''}<a href="/siswa/surat">Lihat semua pengajuan</a></div>` : kosong('Belum ada pengajuan surat izin.')}
    <p class="aksi"><a class="tombol" href="/siswa/surat/baru">Ajukan surat izin</a><a class="tombol sekunder" href="/siswa/rekap">Lihat rekap dan riwayat</a></p>` });
}

export function halamanRekapSaya(c, { rekap }) {
  const { bulan, ringkasan, riwayat, surat } = rekap;
  return layout(c, { judul: 'Rekap Kehadiran Saya', aktif: '/siswa/rekap', isi: html`
    ${halamanJudul(`Rekap ${namaBulan(bulan)}`)}
    ${pilihBulan('/siswa/rekap', bulan)}${navBulan('/siswa/rekap', bulan)}
    ${kartuRingkasan(ringkasan)}
    <h2>Riwayat per sesi</h2>
    ${riwayat.length ? tabel(['Tanggal', 'Jam', 'Mata pelajaran', 'Status', 'Catatan'], riwayat.map((x) => html`<tr><td>${fmtTanggal(x.tanggal)}</td><td>${x.jam_mulai}–${x.jam_selesai}</td><td>${x.nama_mapel}</td><td>${lencana(x.kode)}${x.id_surat ? html` <small>(surat #${x.id_surat})</small>` : ''}</td><td>${x.catatan ?? '-'}</td></tr>`)) : kosong('Tidak ada sesi pertemuan pada bulan ini.')}
    <h2>Surat izin terkait</h2>
    ${surat.length ? tabel(['Jenis', 'Periode', 'Status', 'Catatan'], surat.map((s) => html`<tr><td>${s.jenis_izin === 'sakit' ? 'Sakit' : 'Izin'}</td><td>${fmtTanggal(s.tanggal_mulai)} s.d. ${fmtTanggal(s.tanggal_selesai)}</td><td>${lencanaVerif(s.status_verifikasi)}</td><td>${s.catatan_verifikasi ?? '-'}</td></tr>`)) : kosong('Tidak ada surat izin pada bulan ini.')}` });
}

// ---------------- Guru ----------------
export function dashboardGuru(c, { sesiHariIni, hariIni }) {
  return layout(c, { judul: 'Beranda Guru', aktif: '/guru', isi: html`
    ${halamanJudul(`Halo, ${c.user.nama}`)}
    <h2>Sesi hari ini (${fmtTanggal(hariIni)})</h2>
    ${sesiHariIni.length ? tabel(['Jam', 'Mata pelajaran', 'Topik', 'Absensi', 'Aksi'], sesiHariIni.map((s) => html`<tr><td>${s.jam_mulai}–${s.jam_selesai}</td><td>${s.nama_mapel}</td><td>${s.topik ?? '-'}</td><td>${s.jumlah_absensi ? `${s.jumlah_absensi} tercatat` : html`<span class="redup">belum</span>`}</td><td><a class="tombol kecil" href="${tautanAbsensi('guru', s.id_sesi)}">Catat absensi</a></td></tr>`))
      : kosong('Tidak ada sesi hari ini.')}
    <p class="aksi"><a class="tombol" href="/guru/sesi">Kelola sesi pertemuan</a><a class="tombol sekunder" href="/guru/rekap">Lihat rekap</a></p>` });
}

function tabelPerSesi(daftar, basis) {
  return daftar.length ? tabel(['Tanggal', 'Jam', 'Mata pelajaran', 'H', 'I', 'S', 'A', 'Belum', 'Detail'], daftar.map((s) => html`<tr><td>${fmtTanggal(s.tanggal)}</td><td>${s.jam_mulai}–${s.jam_selesai}</td><td>${s.nama_mapel}</td>
    <td class="angka">${s.hadir}</td><td class="angka">${s.izin}</td><td class="angka">${s.sakit}</td><td class="angka">${s.alpa}</td><td class="angka">${s.belum_dicatat}</td><td><a href="/${basis}/${basis === 'guru' ? 'rekap' : 'laporan'}?sesi=${s.id_sesi}&bulan=${s.tanggal.slice(0, 7)}">Lihat</a></td></tr>`)) : kosong('Tidak ada sesi pada bulan ini.');
}
function detailSesi(d, basis) {
  const { sesi, siswa, ringkasan: r } = d;
  return html`<section class="kartu"><h2>Rekap sesi: ${sesi.nama_mapel}</h2>
    <p class="redup">${fmtTanggal(sesi.tanggal)}, ${sesi.jam_mulai}–${sesi.jam_selesai}${sesi.topik ? ` · ${sesi.topik}` : ''}</p>
    <p>${lencana('H')} ${r.hadir} &nbsp; ${lencana('I')} ${r.izin} &nbsp; ${lencana('S')} ${r.sakit} &nbsp; ${lencana('A')} ${r.alpa} &nbsp; ${lencana(null)} ${r.belum_dicatat}</p>
    ${tabel(['NIS', 'Nama', 'Status', 'Catatan'], siswa.map((s) => html`<tr class="${s.aktif ? '' : 'nonaktif'}"><td>${s.nis}</td><td>${s.nama_siswa}</td><td>${lencana(s.kode)}</td><td>${s.catatan ?? '-'}</td></tr>`))}
    <a class="tombol sekunder kecil" href="${tautanAbsensi(basis, sesi.id_sesi)}">Buka halaman absensi</a></section>`;
}

export function halamanRekapGuru(c, { bulan, perSesi, kelas, detail, mapel, idMapel }) {
  const filter = html`<label class="field inline"><span class="label">Mapel</span>${pilih('id_mapel', mapel.map((m) => [m.id_mapel, m.nama_mapel]), idMapel, { kosongLabel: 'Semua' })}</label>`;
  return layout(c, { judul: 'Rekap', aktif: '/guru/rekap', isi: html`
    ${halamanJudul('Rekap Kehadiran')}
    ${pilihBulan('/guru/rekap', bulan, filter)}${navBulan('/guru/rekap', bulan)}
    ${detail ? detailSesi(detail, 'guru') : ''}
    <h2>Rekap per sesi (mapel yang Anda ampu)</h2>${tabelPerSesi(perSesi, 'guru')}
    <h2>Rekap kelas ${namaBulan(bulan)}</h2>
    <p class="redup kecil">Seluruh mata pelajaran, siswa aktif. Ekspor laporan dilakukan oleh admin.</p>
    ${matriksRekap(kelas.baris)}` });
}

// ---------------- Admin ----------------
export function dashboardAdmin(c, { menunggu, siswaAktif, sesiHariIni, kelas, bulan }) {
  const kartu = (judul, nilai, tautan) => html`<div class="kartu"><div class="redup kecil">${judul}</div><div class="angka-besar">${nilai}</div>${tautan ? html`<a href="${tautan[0]}">${tautan[1]}</a>` : ''}</div>`;
  return layout(c, { judul: 'Beranda Admin', aktif: '/admin', isi: html`
    ${halamanJudul('Beranda Admin')}
    ${menunggu ? html`<p class="peringatan"><b>${menunggu}</b> surat izin menunggu verifikasi. <a href="/admin/surat?status=menunggu">Tinjau sekarang</a></p>` : ''}
    <div class="grid">${kartu('Surat menunggu verifikasi', menunggu, ['/admin/surat?status=menunggu', 'Buka daftar'])}${kartu('Siswa aktif', siswaAktif, ['/admin/siswa', 'Kelola siswa'])}${kartu('Sesi hari ini', sesiHariIni, ['/admin/sesi', 'Lihat sesi'])}</div>
    <h2>Ringkasan kehadiran ${namaBulan(bulan)}</h2>
    ${kartuRingkasan(kelas.total)}
    <p><a class="tombol" href="/admin/laporan?bulan=${bulan}">Buka laporan lengkap</a></p>` });
}

export function halamanLaporan(c, { bulan, semua, kelas, perSesi, detail }) {
  const cek = html`<label class="cek"><input ${attrs({ type: 'checkbox', name: 'semua', value: '1', checked: semua })}> Tampilkan semua (termasuk siswa nonaktif)</label>`;
  return layout(c, { judul: 'Laporan Kelas', aktif: '/admin/laporan', isi: html`
    ${halamanJudul(`Laporan Kelas ${namaBulan(bulan)}`, html`<a class="tombol" href="/api/rekap/kelas/export?bulan=${bulan}&format=csv${semua ? '&semua=1' : ''}">Ekspor CSV</a>`)}
    ${pilihBulan('/admin/laporan', bulan, cek)}${navBulan('/admin/laporan', bulan)}
    ${kartuRingkasan(kelas.total)}
    ${matriksRekap(kelas.baris)}
    ${detail ? detailSesi(detail, 'admin') : ''}
    <h2>Rekap per sesi</h2>${tabelPerSesi(perSesi, 'admin')}` });
}
