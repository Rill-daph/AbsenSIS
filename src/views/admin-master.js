import { html } from '../util.js';
import { layout, halamanJudul, tabel, kosong, field, inputTeks, pilih, formulir, attrs } from './ui.js';

const JK = [['L', 'Laki-laki'], ['P', 'Perempuan']];

// ---------------- Siswa (2.1) ----------------
function formSiswa(s) {
  const edit = !!s;
  return formulir(edit ? `/api/admin/siswa/${s.id_siswa}` : '/api/admin/siswa', { metode: edit ? 'PATCH' : 'POST', redirect: '/admin/siswa', kelas: 'kartu form lebar' }, html`
    ${field('NIS', inputTeks('nis', { nilai: s?.nis, wajib: true, maks: 20 }))}
    ${field('Nama siswa', inputTeks('nama_siswa', { nilai: s?.nama_siswa, wajib: true, maks: 100 }))}
    ${field('Jenis kelamin', pilih('jenis_kelamin', JK, s?.jenis_kelamin ?? 'L', { wajib: true }))}
    ${edit ? html`<label class="cek"><input type="checkbox" name="aktif" ${attrs({ checked: s.aktif })}> Siswa aktif</label>` : ''}
    <div class="aksi penuh"><button class="tombol" type="submit">${edit ? 'Simpan perubahan' : 'Tambah siswa'}</button>${edit ? html`<a class="tombol sekunder" href="/admin/siswa">Batal</a>` : ''}</div>`);
}
export function halamanSiswa(c, { daftar, ubah }) {
  return layout(c, { judul: 'Data Siswa', aktif: '/admin/siswa', isi: html`
    ${halamanJudul('Data Siswa')}
    <p class="redup kecil">Siswa yang keluar kelas dinonaktifkan, tidak dihapus, agar riwayat absensinya tetap utuh.</p>
    ${ubah ? html`<h2>Ubah siswa</h2>${formSiswa(ubah)}` : html`<details class="kartu"><summary><b>+ Tambah siswa</b></summary>${formSiswa(null)}</details>`}
    ${daftar.length ? tabel(['NIS', 'Nama', 'JK', 'Status', 'Akun', 'Aksi'], daftar.map((s) => html`<tr class="${s.aktif ? '' : 'nonaktif'}">
      <td>${s.nis}</td><td>${s.nama_siswa}</td><td>${s.jenis_kelamin}</td><td>${s.aktif ? 'Aktif' : 'Nonaktif'}</td><td>${s.username ?? html`<span class="redup">belum ada</span>`}</td>
      <td class="aksi"><a class="tombol kecil sekunder" href="/admin/siswa?ubah=${s.id_siswa}">Ubah</a>
      ${formulir(`/api/admin/siswa/${s.id_siswa}`, { metode: 'PATCH', reload: true, kelas: 'sebaris', konfirmasi: s.aktif ? `Nonaktifkan ${s.nama_siswa}? Siswa tidak akan bisa login dan tidak muncul di daftar absensi.` : undefined },
        html`<input type="hidden" name="aktif" value="${s.aktif ? 'false' : 'true'}"><button class="tombol kecil sekunder" type="submit">${s.aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>`)}</td></tr>`)) : kosong('Belum ada siswa.')}` });
}

// ---------------- Guru (2.2) ----------------
function formGuru(g) {
  const edit = !!g;
  return formulir(edit ? `/api/admin/guru/${g.id_guru}` : '/api/admin/guru', { metode: edit ? 'PATCH' : 'POST', redirect: '/admin/guru', kelas: 'kartu form lebar' }, html`
    ${field('NIP (opsional)', inputTeks('nip', { nilai: g?.nip ?? '', maks: 25 }))}
    ${field('Nama guru', inputTeks('nama_guru', { nilai: g?.nama_guru, wajib: true, maks: 100 }))}
    <div class="aksi penuh"><button class="tombol" type="submit">${edit ? 'Simpan perubahan' : 'Tambah guru'}</button>${edit ? html`<a class="tombol sekunder" href="/admin/guru">Batal</a>` : ''}</div>`);
}
export function halamanGuru(c, { daftar, ubah }) {
  return layout(c, { judul: 'Data Guru', aktif: '/admin/guru', isi: html`
    ${halamanJudul('Data Guru')}
    ${ubah ? html`<h2>Ubah guru</h2>${formGuru(ubah)}` : html`<details class="kartu"><summary><b>+ Tambah guru</b></summary>${formGuru(null)}</details>`}
    ${daftar.length ? tabel(['NIP', 'Nama', 'Mengampu', 'Akun', 'Aksi'], daftar.map((g) => html`<tr><td>${g.nip ?? '-'}</td><td>${g.nama_guru}</td><td>${g.mapel.length ? g.mapel.join(', ') : '-'}</td><td>${g.username ?? html`<span class="redup">belum ada</span>`}</td>
      <td><a class="tombol kecil sekunder" href="/admin/guru?ubah=${g.id_guru}">Ubah</a></td></tr>`)) : kosong('Belum ada guru.')}` });
}

// ---------------- Mata pelajaran (2.3) ----------------
function formMapel(m, guru) {
  const edit = !!m;
  return formulir(edit ? `/api/admin/mapel/${m.id_mapel}` : '/api/admin/mapel', { metode: edit ? 'PATCH' : 'POST', redirect: '/admin/mapel', kelas: 'kartu form lebar' }, html`
    ${field('Nama mata pelajaran', inputTeks('nama_mapel', { nilai: m?.nama_mapel, wajib: true, maks: 100 }))}
    ${field('Guru pengampu', pilih('id_guru', guru.map((g) => [g.id_guru, g.nama_guru]), m?.id_guru, { wajib: true, kosongLabel: '— pilih guru —' }))}
    <div class="aksi penuh"><button class="tombol" type="submit">${edit ? 'Simpan perubahan' : 'Tambah mata pelajaran'}</button>${edit ? html`<a class="tombol sekunder" href="/admin/mapel">Batal</a>` : ''}</div>`);
}
export function halamanMapel(c, { daftar, guru, ubah }) {
  return layout(c, { judul: 'Mata Pelajaran', aktif: '/admin/mapel', isi: html`
    ${halamanJudul('Mata Pelajaran')}
    ${!guru.length ? html`<p class="peringatan">Tambahkan data guru terlebih dahulu sebelum membuat mata pelajaran.</p>` : ''}
    ${ubah ? html`<h2>Ubah mata pelajaran</h2>${formMapel(ubah, guru)}` : html`<details class="kartu"><summary><b>+ Tambah mata pelajaran</b></summary>${formMapel(null, guru)}</details>`}
    ${daftar.length ? tabel(['Mata pelajaran', 'Guru pengampu', 'Aksi'], daftar.map((m) => html`<tr><td>${m.nama_mapel}</td><td>${m.nama_guru}</td><td><a class="tombol kecil sekunder" href="/admin/mapel?ubah=${m.id_mapel}">Ubah</a></td></tr>`)) : kosong('Belum ada mata pelajaran.')}` });
}

// ---------------- Akun (1.2) ----------------
export function halamanAkun(c, { daftar, siswa, guru, ubah }) {
  const edit = !!ubah;
  const form = formulir(edit ? `/api/admin/akun/${ubah.id_pengguna}` : '/api/admin/akun', { metode: edit ? 'PATCH' : 'POST', redirect: '/admin/akun', kelas: 'kartu form lebar' }, html`
    ${field('Username', inputTeks('username', { nilai: ubah?.username, wajib: true, maks: 50, minLen: 3 }), 'Huruf, angka, titik, garis bawah, strip. Untuk siswa disarankan memakai NIS.')}
    ${field(edit ? 'Reset kata sandi (kosongkan bila tidak diubah)' : 'Kata sandi awal', html`<input ${attrs({ type: 'password', name: 'password', required: !edit, autocomplete: 'new-password', minlength: 8, maxlength: 100 })}>`, 'Minimal 8 karakter.')}
    ${field('Peran', pilih('peran', [['siswa', 'Siswa'], ['guru', 'Guru'], ['admin', 'Admin']], ubah?.peran ?? 'siswa', { wajib: true }))}
    ${field('Siswa (bila peran siswa)', pilih('id_siswa', siswa.map((s) => [s.id_siswa, `${s.nis} · ${s.nama_siswa}`]), ubah?.id_siswa, { kosongLabel: '—' }))}
    ${field('Guru (bila peran guru)', pilih('id_guru', guru.map((g) => [g.id_guru, g.nama_guru]), ubah?.id_guru, { kosongLabel: '—' }))}
    <div class="aksi penuh"><button class="tombol" type="submit">${edit ? 'Simpan perubahan' : 'Buat akun'}</button>${edit ? html`<a class="tombol sekunder" href="/admin/akun">Batal</a>` : ''}</div>`);
  return layout(c, { judul: 'Akun Pengguna', aktif: '/admin/akun', isi: html`
    ${halamanJudul('Akun Pengguna')}
    <p class="redup kecil">Akun siswa hanya bisa dibuat untuk siswa yang belum punya akun; demikian juga guru. Akun siswa yang dinonaktifkan tidak bisa login.</p>
    ${edit ? html`<h2>Ubah akun</h2>${form}` : html`<details class="kartu"><summary><b>+ Buat akun</b></summary>${form}</details>`}
    ${daftar.length ? tabel(['Username', 'Peran', 'Tertaut ke', 'Aksi'], daftar.map((a) => html`<tr><td>${a.username}</td><td>${a.peran}</td><td>${a.nama_siswa ? `${a.nama_siswa} (${a.nis})` : a.nama_guru ?? '-'}</td>
      <td><a class="tombol kecil sekunder" href="/admin/akun?ubah=${a.id_pengguna}">Ubah / reset sandi</a></td></tr>`)) : kosong('Belum ada akun.')}` });
}
