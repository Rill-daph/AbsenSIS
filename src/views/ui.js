// Komponen tampilan bersama (server-side rendering, Bahasa Indonesia).
import { html, raw, esc, fmtTanggal, namaBulan, jam as fmtJam } from '../util.js';

export const attrs = (o) => raw(Object.entries(o).filter(([, v]) => v !== undefined && v !== false && v !== null).map(([k, v]) => (v === true ? k : `${k}="${esc(v)}"`)).join(' '));

const NAV = {
  siswa: [['/siswa', 'Beranda'], ['/siswa/rekap', 'Rekap Saya'], ['/siswa/surat', 'Surat Izin'], ['/siswa/surat/baru', 'Ajukan Surat']],
  guru: [['/guru', 'Beranda'], ['/guru/sesi', 'Sesi Pertemuan'], ['/guru/rekap', 'Rekap']],
  admin: [['/admin', 'Beranda'], ['/admin/surat', 'Surat Izin'], ['/admin/sesi', 'Sesi'], ['/admin/laporan', 'Laporan'], ['/admin/siswa', 'Siswa'], ['/admin/guru', 'Guru'], ['/admin/mapel', 'Mapel'], ['/admin/akun', 'Akun']],
};
const NAMA_PERAN = { siswa: 'Siswa', guru: 'Guru', admin: 'Admin' };

export function layout(c, { judul, isi, aktif }) {
  const u = c.user;
  return html`<!doctype html>
<html lang="id">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="csrf-token" content="${c.csrf}">
<title>${judul} · Absensi Kelas</title>
<link rel="stylesheet" href="/static/app.css">
</head>
<body>
<header class="atas">
  <div class="wrap atas-isi">
    <a class="merek" href="${u ? `/${u.peran}` : '/login'}">Absensi Kelas</a>
    ${u ? html`<div class="pengguna"><span class="nama">${u.nama} <small>(${NAMA_PERAN[u.peran]})</small></span>
      <a href="/akun/sandi">Ubah sandi</a>
      <form method="post" action="/api/auth/logout" class="sebaris"><input type="hidden" name="_csrf" value="${c.csrf}"><button class="tombol kecil sekunder" type="submit">Keluar</button></form></div>` : ''}
  </div>
  ${u ? html`<nav class="wrap menu" aria-label="Menu utama">${NAV[u.peran].map(([href, label]) => html`<a href="${href}" ${attrs({ 'aria-current': aktif === href ? 'page' : undefined })}>${label}</a>`)}</nav>` : ''}
</header>
<main class="wrap isi" id="isi">
${isi}
</main>
<div id="toast" role="status" aria-live="polite"></div>
<script src="/static/app.js" defer></script>
</body>
</html>`;
}

export function halamanGalat(c, status, pesan) {
  const judul = { 403: 'Akses ditolak', 404: 'Halaman tidak ditemukan', 405: 'Metode tidak diizinkan' }[status] || 'Terjadi masalah';
  const beranda = c.user ? `/${c.user.peran}` : '/login';
  return layout(c, { judul, isi: html`<section class="kartu galat-halaman"><h1>${status} · ${judul}</h1><p>${pesan}</p><p><a class="tombol" href="${beranda}">Kembali ke beranda</a></p></section>` });
}

const LABEL_STATUS = { H: 'Hadir', I: 'Izin', S: 'Sakit', A: 'Alpa' };
/** Status selalu diberi label teks, bukan hanya warna. */
export const lencana = (kode) => (kode ? html`<span class="lencana s-${kode}"><b>${kode}</b> ${LABEL_STATUS[kode]}</span>` : html`<span class="lencana s-N">Belum dicatat</span>`);
export const lencanaVerif = (st) => html`<span class="lencana v-${st}">${{ menunggu: 'Menunggu', disetujui: 'Disetujui', ditolak: 'Ditolak' }[st]}</span>`;

export const halamanJudul = (judul, aksi = '') => html`<div class="judul-bar"><h1>${judul}</h1>${aksi}</div>`;
export const kosong = (teks) => html`<p class="kosong">${teks}</p>`;

export function tabel(kolom, baris, { kelas = '' } = {}) {
  return html`<div class="tabel-wrap"><table class="${kelas}"><thead><tr>${kolom.map((k) => html`<th scope="col">${k}</th>`)}</tr></thead><tbody>${baris}</tbody></table></div>`;
}

export function field(label, kontrol, bantuan) {
  return html`<label class="field"><span class="label">${label}</span>${kontrol}${bantuan ? html`<small>${bantuan}</small>` : ''}</label>`;
}
export const inputTeks = (nama, o = {}) => html`<input ${attrs({ type: 'text', name: nama, value: o.nilai ?? '', required: o.wajib, maxlength: o.maks, autocomplete: o.auto ?? 'off', placeholder: o.placeholder, pattern: o.pola, inputmode: o.mode, type2: undefined, ...(o.type ? { type: o.type } : {}), min: o.min, max: o.max, minlength: o.minLen })}>`;
export const pilih = (nama, opsi, terpilih, { wajib = false, kosongLabel } = {}) => html`<select ${attrs({ name: nama, required: wajib })}>${kosongLabel ? html`<option value="">${kosongLabel}</option>` : ''}${opsi.map(([v, l]) => html`<option value="${v}" ${attrs({ selected: String(v) === String(terpilih ?? '') })}>${l}</option>`)}</select>`;

export const formulir = (api, { metode = 'POST', redirect, reload, konfirmasi, multipart = false, kelas = 'kartu form' } = {}, isi) =>
  html`<form class="${kelas}" ${attrs({ 'data-api': api, 'data-method': metode, 'data-redirect': redirect, 'data-reload': reload ? '1' : undefined, 'data-konfirmasi': konfirmasi, enctype: multipart ? 'multipart/form-data' : undefined })} novalidate>${isi}<p class="galat" role="alert" hidden></p></form>`;

export function pilihBulan(aksi, bulan, ekstra = '') {
  return html`<form method="get" action="${aksi}" class="baris-filter"><label class="field inline"><span class="label">Bulan</span><input type="month" name="bulan" value="${bulan}" required></label>${ekstra}<button class="tombol kecil" type="submit">Tampilkan</button></form>`;
}

export function matriksRekap(baris, { tautan } = {}) {
  if (!baris.length) return kosong('Belum ada data untuk ditampilkan.');
  return tabel(['NIS', 'Nama', 'Hadir', 'Izin', 'Sakit', 'Alpa', 'Belum dicatat', 'Total sesi', '% Hadir'],
    baris.map((r) => html`<tr class="${r.aktif === false ? 'nonaktif' : ''}"><td>${r.nis}</td><td>${tautan ? html`<a href="${tautan(r)}">${r.nama_siswa}</a>` : r.nama_siswa}${r.aktif === false ? html` <small>(nonaktif)</small>` : ''}</td>
      <td class="angka">${r.hadir}</td><td class="angka">${r.izin}</td><td class="angka">${r.sakit}</td><td class="angka">${r.alpa}</td><td class="angka">${r.belum_dicatat}</td><td class="angka">${r.total_sesi}</td><td class="angka">${r.persen_hadir == null ? '-' : r.persen_hadir + '%'}</td></tr>`), { kelas: 'rekap' });
}

export const infoSesi = (s) => html`${fmtTanggal(s.tanggal)}, ${fmtJam(s.jam_mulai)}–${fmtJam(s.jam_selesai)}`;
export { namaBulan };
