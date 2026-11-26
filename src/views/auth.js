import { html } from '../util.js';
import { layout, field, inputTeks, formulir, attrs } from './ui.js';

const PESAN_GALAT = {
  salah: 'Username atau kata sandi salah.',
  nonaktif: 'Akun Anda dinonaktifkan. Hubungi admin kelas.',
  laju: 'Terlalu banyak percobaan login. Coba lagi beberapa menit lagi.',
  input: 'Username dan kata sandi wajib diisi.',
};

export function halamanLogin(c, { galat, next }) {
  return layout(c, {
    judul: 'Masuk',
    isi: html`<section class="login kartu">
      <h1>Masuk ke Absensi Kelas</h1>
      ${galat ? html`<p class="galat" role="alert">${PESAN_GALAT[galat] || 'Login gagal.'}</p>` : ''}
      <form method="post" action="/api/auth/login" class="form">
        <input type="hidden" name="_csrf" value="${c.csrf}">
        ${next ? html`<input type="hidden" name="next" value="${next}">` : ''}
        ${field('Username', html`<input ${attrs({ type: 'text', name: 'username', required: true, autocomplete: 'username', maxlength: 50, autofocus: true })}>`, 'Siswa: gunakan NIS. Guru/admin: username dari admin.')}
        ${field('Kata sandi', html`<input ${attrs({ type: 'password', name: 'password', required: true, autocomplete: 'current-password', maxlength: 200 })}>`)}
        <button class="tombol" type="submit">Masuk</button>
      </form>
    </section>`,
  });
}

export function halamanSandi(c) {
  return layout(c, {
    judul: 'Ubah kata sandi',
    aktif: '/akun/sandi',
    isi: html`<h1>Ubah kata sandi</h1>
      ${formulir('/api/akun/sandi', { redirect: `/${c.user.peran}` }, html`
        ${field('Kata sandi lama', html`<input ${attrs({ type: 'password', name: 'sandi_lama', required: true, autocomplete: 'current-password' })}>`)}
        ${field('Kata sandi baru', html`<input ${attrs({ type: 'password', name: 'sandi_baru', required: true, autocomplete: 'new-password', minlength: 8, maxlength: 100 })}>`, 'Minimal 8 karakter.')}
        ${field('Ulangi kata sandi baru', html`<input ${attrs({ type: 'password', name: 'konfirmasi', required: true, autocomplete: 'new-password' })}>`)}
        <button class="tombol" type="submit">Simpan kata sandi</button>`)}`,
  });
}
